"""Turn one test run into a report, and keep the history of every run.

    python report.py results/<run>/<profile>     # writes report.html there
    python report.py --index results             # rebuilds results/index.html

Reads, from the run directory:
  k6.csv.gz     every request k6 made (k6 --out csv)
  summary.json  k6's end-of-run summary (thresholds passed or not)
  server.csv    sampler.sh: CPU, memory, replicas, DB connections (optional)
  meta.json     written by suite.sh: profile, times, app version, credit mode,
                tunnel request counts, CloudWatch CPU credits (optional)
  chaos.log     fault start/end times from chaos/run.sh (optional)
and appends one row per run to results/history.csv.

Standard library only.
"""

import csv
import gzip
import json
import math
import sys
from datetime import UTC, datetime
from pathlib import Path

BUCKET = 10  # seconds per chart point
WINDOW = 6  # buckets per rolling window (60 s) for capacity and breaches
# The service-level objective a window must meet to count as "working".
SLO_P95_MS = 800
SLO_ERROR = 0.01
SUSTAINED = 3  # consecutive failing windows before it counts as broken

HISTORY_FIELDS = [
    "run", "profile", "date", "version", "cpu_credits", "peak_users", "peak_rpm",
    "capacity_rpm", "capacity_users", "p95_ms", "availability_pct", "thresholds", "replica_traffic_pct",
]


def pct(values, q):
    if not values:
        return None
    values = sorted(values)
    return values[min(len(values) - 1, max(0, math.ceil(q / 100 * len(values)) - 1))]


def load_k6(path):
    """Requests and VU samples from k6's CSV, minus setup() (the paced logins)."""
    reqs, vus, setup = [], [], 0
    with gzip.open(path, "rt", newline="") as f:
        for row in csv.DictReader(f):
            if row["group"] == "::setup":
                setup += row["metric_name"] == "http_reqs"
                continue
            m, ts = row["metric_name"], int(float(row["timestamp"]))
            if m == "vus":
                vus.append((ts, float(row["metric_value"])))
            elif m == "http_req_duration":
                reqs.append({"ts": ts, "ms": float(row["metric_value"]), "status": row["status"],
                             "api": "kind=api" in row["extra_tags"]})
            elif m == "http_req_failed":
                reqs[-1]["failed"] = row["metric_value"].startswith("1")
    return reqs, vus, setup


def load_server(path):
    if not path.exists():
        return []
    with open(path, newline="") as f:
        return [{k: (float(v) if v not in ("", None) else None) for k, v in r.items()} for r in csv.DictReader(f)]


def load_chaos(path):
    """Fault windows: [{name, start, end}] in unix seconds."""
    faults = {}
    if not path.exists():
        return []
    for line in path.read_text().splitlines():
        parts = line.split(" ", 2)
        if len(parts) < 3:
            continue
        try:  # skip lines that aren't run.sh stamps (e.g. Chaos Mesh event dumps)
            ts = int(datetime.strptime(parts[0], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC).timestamp())
        except ValueError:
            continue
        if parts[2] == "start" or parts[2] == "reboot":
            faults[parts[1]] = {"name": parts[1], "start": ts, "end": ts + 60}
        elif parts[2].startswith("end") and parts[1] in faults:
            faults[parts[1]]["end"] = ts
        elif parts[2].startswith("NOT INJECTED") and parts[1] in faults:
            faults[parts[1]]["invalid"] = True
        elif parts[2].startswith("recovered") and parts[1] in faults:
            faults[parts[1]]["recovered_s"] = int(parts[2].split("ready ")[1].split("s")[0])
    return list(faults.values())


def analyse(reqs, vus, server):
    t0 = min(r["ts"] for r in reqs)
    t1 = max(r["ts"] for r in reqs)
    n = (t1 - t0) // BUCKET + 1
    buckets = [{"reqs": [], "vus": 0} for _ in range(n)]
    for r in reqs:
        buckets[(r["ts"] - t0) // BUCKET]["reqs"].append(r)
    for ts, v in vus:
        i = (ts - t0) // BUCKET
        if 0 <= i < n:
            buckets[i]["vus"] = max(buckets[i]["vus"], v)

    def stats(rs):
        api = [r["ms"] for r in rs if r["api"]]
        failed = sum(1 for r in rs if r.get("failed"))
        return {"p50": pct(api, 50), "p95": pct(api, 95), "err": failed / len(rs) if rs else 0}

    series = {"t": [], "users": [], "rps": [], "p50": [], "p95": [], "err_pct": []}
    for i, b in enumerate(buckets):
        s = stats(b["reqs"])
        series["t"].append(t0 + i * BUCKET + BUCKET // 2)  # plot at the bucket's middle
        series["users"].append(b["vus"])
        series["rps"].append(round(len(b["reqs"]) / BUCKET, 2))
        series["p50"].append(s["p50"] and round(s["p50"], 1))
        series["p95"].append(s["p95"] and round(s["p95"], 1))
        series["err_pct"].append(round(s["err"] * 100, 2))

    # Rolling 60 s windows: the most traffic the site carried while still
    # meeting the SLO, and when it first stopped meeting it.
    capacity, breaking, breaches, current = None, None, [], None
    for i in range(0, max(1, n - WINDOW + 1)):
        rs = [r for b in buckets[i:i + WINDOW] for r in b["reqs"]]
        if len(rs) < 20:
            continue
        api = [r["ms"] for r in rs if r["api"]]
        p95 = pct(api, 95) or 0
        err = sum(1 for r in rs if r.get("failed")) / len(rs)
        rpm = len(rs) * 60 / (WINDOW * BUCKET)
        users = max(b["vus"] for b in buckets[i:i + WINDOW])
        ok = p95 <= SLO_P95_MS and err <= SLO_ERROR
        start = t0 + i * BUCKET
        if ok and (capacity is None or rpm > capacity["rpm"]):
            capacity = {"rpm": rpm, "users": users, "p95": p95, "t": start}
        if not ok:
            if current is None:
                current = {"start": start, "end": start + WINDOW * BUCKET, "first": {
                    "rpm": rpm, "users": users, "p95": p95, "err": err, "t": start}, "windows": 0}
                breaches.append(current)
            current["end"] = start + WINDOW * BUCKET
            current["windows"] += 1
            # A blip is not a breaking point: it must stay broken for 3+ windows.
            if breaking is None and current["windows"] >= SUSTAINED:
                breaking = current["first"]
        else:
            current = None

    peak_rpm = max((sum(len(b["reqs"]) for b in buckets[i:i + WINDOW]) * 60 / (WINDOW * BUCKET)
                    for i in range(max(1, n - WINDOW + 1))), default=0)
    api = [r["ms"] for r in reqs if r["api"]]
    failed = sum(1 for r in reqs if r.get("failed"))

    srv = {}
    if server:
        cols = [c for c in server[0] if c != "ts"]
        srv = {c: [] for c in cols}
        for t in series["t"]:
            near = min(server, key=lambda r: abs(r["ts"] - t))
            for c in cols:
                srv[c].append(near[c] if abs(near["ts"] - t) <= 30 else None)

    return {
        "t0": t0,
        "duration_s": t1 - t0,
        "series": series,
        "server": srv,
        "total_requests": len(reqs),
        "avg_rps": len(reqs) / max(1, t1 - t0),
        "peak_rps": max(series["rps"]),
        "peak_rpm": peak_rpm,
        "peak_users": max(series["users"]),
        "p50": pct(api, 50), "p95": pct(api, 95), "p99": pct(api, 99), "max": max(api) if api else None,
        "error_rate": failed / len(reqs),
        "rate_limited": sum(1 for r in reqs if r["status"] == "429"),
        "capacity": capacity,
        "breaking": breaking,
        "breaches": breaches,
        "server_peaks": {c: max((v for v in vals if v is not None), default=None) for c, vals in srv.items()},
    }


def fmt(v, digits=0, unit=""):
    if v is None:
        return "–"
    return f"{v:,.{digits}f}{unit}"


def build_report(run_dir):
    run_dir = Path(run_dir)
    meta = json.loads((run_dir / "meta.json").read_text()) if (run_dir / "meta.json").exists() else {}
    summary = json.loads((run_dir / "summary.json").read_text()) if (run_dir / "summary.json").exists() else {}
    reqs, vus, setup_requests = load_k6(run_dir / "k6.csv.gz")
    if not reqs:
        sys.exit(f"{run_dir}: no requests recorded")
    a = analyse(reqs, vus, load_server(run_dir / "server.csv"))
    faults = load_chaos(run_dir / "chaos.log")
    for f in faults:
        # What users saw from the fault until a minute after it was removed.
        rs = [r for r in reqs if f["start"] <= r["ts"] <= f["end"] + 60]
        bad = [r for r in rs if r.get("failed")]
        f["requests"], f["errors"] = len(rs), len(bad)
        f["error_pct"] = 100 * len(bad) / len(rs) if rs else 0
        f["worst_ms"] = max((r["ms"] for r in rs if r["api"]), default=None)
        f["disruption_s"] = (max(r["ts"] for r in bad) - min(r["ts"] for r in bad) + 1) if bad else 0

    # summary-export marks a failed threshold as true ("this threshold was crossed").
    thresholds_ok = not any(
        crossed for m in summary.get("metrics", {}).values() for crossed in (m.get("thresholds") or {}).values()
    ) if summary else None

    tunnel = meta.get("tunnel_requests")
    replica_pct = None
    if tunnel and a["total_requests"]:
        # setup() logins also went through the tunnel; count them in.
        sent = a["total_requests"] + setup_requests
        replica_pct = min(100.0, 100 * tunnel / sent)

    run_name = f"{run_dir.parent.name}/{run_dir.name}"
    row = {
        "run": run_name,
        "profile": meta.get("profile", run_dir.name),
        "date": datetime.fromtimestamp(a["t0"], UTC).strftime("%Y-%m-%d %H:%M"),
        "version": meta.get("version", ""),
        "cpu_credits": meta.get("cpu_credits", ""),
        "peak_users": int(a["peak_users"]),
        "peak_rpm": round(a["peak_rpm"]),
        "capacity_rpm": round(a["capacity"]["rpm"]) if a["capacity"] else "",
        "capacity_users": int(a["capacity"]["users"]) if a["capacity"] else "",
        "p95_ms": round(a["p95"] or 0),
        "availability_pct": round(100 * (1 - a["error_rate"]), 3),
        "thresholds": {True: "pass", False: "fail", None: ""}[thresholds_ok],
        "replica_traffic_pct": round(replica_pct, 1) if replica_pct is not None else "",
    }
    history = run_dir.parent.parent / "history.csv"
    rows = []
    if history.exists():
        with open(history, newline="") as f:
            rows = [r for r in csv.DictReader(f) if r["run"] != run_name]
    rows.append({k: str(v) for k, v in row.items()})
    with open(history, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=HISTORY_FIELDS)
        w.writeheader()
        w.writerows(rows)

    same_profile = [r for r in rows if r["profile"] == row["profile"]]
    data = {
        "series": a["series"], "server": a["server"], "faults": faults, "breaches": [{"start": b["start"], "end": b["end"]} for b in a["breaches"]],
        "slo_p95": SLO_P95_MS, "breaking_t": a["breaking"]["t"] if a["breaking"] and not faults else None,
    }
    html = render(run_name, meta, a, row, thresholds_ok, replica_pct, faults, same_profile, data)
    (run_dir / "report.html").write_text(html, encoding="utf-8")
    print(f"{run_dir / 'report.html'}")
    return row


STATUS = {True: ("✓", "Pass", "good"), False: ("✕", "Fail", "critical"), None: ("–", "No data", "muted")}


def badge(ok):
    icon, label, cls = STATUS[ok]
    return f'<span class="status {cls}"><span aria-hidden="true">{icon}</span> {label}</span>'


def render(run_name, meta, a, row, thresholds_ok, replica_pct, faults, history, data):
    cap, brk, sp = a["capacity"], a["breaking"], a["server_peaks"]
    users_at = lambda d: f"{int(d['users'])} concurrent users" if d else ""  # noqa: E731
    tiles = [
        ("Peak concurrent users", fmt(a["peak_users"]), "virtual users active at once"),
        ("Peak throughput", fmt(a["peak_rpm"]) + " req/min", f"{fmt(a['peak_rps'], 1)} req/s in the busiest 10 s"),
        ("Capacity within SLO", (fmt(cap["rpm"]) + " req/min") if cap else "–",
         (users_at(cap) + f", p95 ≤ {SLO_P95_MS} ms, errors ≤ {SLO_ERROR:.0%}") if cap else "never met the SLO"),
        ("Latency p95 (API)", fmt(a["p95"], 0, " ms"), f"p50 {fmt(a['p50'], 0, ' ms')} · p99 {fmt(a['p99'], 0, ' ms')}"),
        ("Availability", fmt(100 * (1 - a["error_rate"]), 2, "%"), f"{fmt(a['total_requests'])} requests, {fmt(a['rate_limited'])} rate-limited (429)"),
    ]
    tile_html = "".join(f'<div class="tile"><div class="tile-label">{t}</div><div class="tile-value">{v}</div>'
                        f'<div class="tile-note">{n}</div></div>' for t, v, n in tiles)

    def nfr(name, target, measured, ok):
        return f"<tr><td>{name}</td><td>{target}</td><td>{measured}</td><td>{badge(ok)}</td></tr>"

    err_ok = a["error_rate"] <= SLO_ERROR
    nfr_rows = "".join([
        nfr("Latency, p95 of API calls", f"≤ {SLO_P95_MS} ms", fmt(a["p95"], 0, " ms"), (a["p95"] or 0) <= SLO_P95_MS),
        nfr("Error rate (5xx, timeouts)", f"≤ {SLO_ERROR:.0%}", fmt(100 * a["error_rate"], 2, "%"), err_ok),
        nfr("k6 thresholds for this profile", "all pass", row["thresholds"] or "–", thresholds_ok),
        nfr("Time outside the SLO", "0 s", f"{sum(b['end'] - b['start'] for b in a['breaches'])} s in {len(a['breaches'])} period(s)",
            not a["breaches"]),
        nfr("Requests served by the replica", "≥ 95% of those sent",
            fmt(replica_pct, 1, "%") if replica_pct is not None else "not measured",
            None if replica_pct is None else replica_pct >= 95),
    ])
    # In a chaos run the faults cause the SLO misses on purpose: no breaking point.
    breaking = "" if faults else (f"<p><strong>Breaking point:</strong> the SLO was first missed {brk['t'] - a['t0']} s in, "
                f"at {fmt(brk['rpm'])} req/min with {int(brk['users'])} concurrent users "
                f"(p95 {fmt(brk['p95'], 0)} ms, errors {brk['err']:.1%}).</p>") if brk else \
        "<p><strong>Breaking point:</strong> not reached. Any time outside the SLO was a blip shorter than 80 s, not a sustained failure.</p>"
    server_rows = "".join(
        f"<tr><td>{label}</td><td>{fmt(sp.get(col), 0, unit)}</td><td>{note}</td></tr>"
        for label, col, unit, note in [
            ("api CPU (all replicas)", "api_cpu_m", " m", "1000 m = one vCPU; the node has 2000 m"),
            ("Postgres CPU", "postgres_cpu_m", " m", ""),
            ("Node CPU", "node_cpu_pct", "%", "of 2 vCPU"),
            ("Node memory", "node_mem_pct", "%", "CloudWatch alarm on prod at 90%"),
            ("api replicas", "api_replicas", "", "HPA maximum is 3"),
            ("Postgres connections", "db_connections", "", "max_connections is 40"),
            ("Container restarts (total at end)", "restarts", "", "OOM kills and crashes show up here"),
        ] if sp)
    cw = meta.get("cloudwatch") or {}
    credits = (f"<p>CPU credit balance (CloudWatch, 5-min points): {cw.get('credit_start', '–')} at the start, "
               f"{cw.get('credit_end', '–')} at the end; mode <code>{meta.get('cpu_credits', '?')}</code>.</p>") if cw else ""
    def fault_row(f):
        if f.get("invalid"):
            verdict = '<span class="status critical">✕ not injected: ignore this row</span>'
        else:
            verdict = badge(f["errors"] == 0)
        return (f"<tr><td>{f['name']}</td><td>{f['start'] - a['t0']} s</td><td>{f['end'] - f['start']} s</td>"
                f"<td>{f['errors']} of {f['requests']} ({f['error_pct']:.1f}%)</td><td>{f['disruption_s']} s</td>"
                f"<td>{fmt(f['worst_ms'], 0, ' ms')}</td><td>{fmt(f.get('recovered_s'), 0, ' s')}</td><td>{verdict}</td></tr>")

    fault_rows = "".join(fault_row(f) for f in faults)
    fault_html = (
        '<h2>Resilience: what each fault did to users</h2><p class="note">Counted from the fault until 60 s after it was '
        "removed. Disruption is the span from the first failed request to the last. Recovery is when every pod was ready "
        "again after the fault ended. Pass means users saw no errors at all.</p><table><tr><th>Fault</th><th>At</th>"
        "<th>Lasted</th><th>Failed requests</th><th>Disruption</th><th>Worst latency</th><th>Recovery</th>"
        f"<th>Users unaffected</th></tr>{fault_rows}</table>"
    ) if faults else ""
    hist_rows = "".join(
        "<tr>" + "".join(f"<td>{r.get(k, '')}</td>" for k in
                         ["date", "version", "cpu_credits", "peak_users", "peak_rpm", "capacity_rpm", "capacity_users",
                          "p95_ms", "availability_pct", "thresholds", "replica_traffic_pct"]) + "</tr>"
        for r in sorted(history, key=lambda r: r["date"], reverse=True))

    return TEMPLATE.replace("__TITLE__", f"LinkTrace {row['profile']} test · {row['date']} UTC") \
        .replace("__META__", f"Profile <strong>{row['profile']}</strong> · app <code>{row['version'] or '?'}</code> · "
                             f"CPU credits <code>{row['cpu_credits'] or '?'}</code> · {a['duration_s'] // 60} min "
                             f"{a['duration_s'] % 60} s · target {meta.get('base_url', '')}") \
        .replace("__TILES__", tile_html).replace("__NFR__", nfr_rows).replace("__BREAKING__", breaking) \
        .replace("__SERVER__", server_rows or '<tr><td colspan="3">No server samples (sampler not run).</td></tr>') \
        .replace("__CREDITS__", credits) \
        .replace("__FAULTS__", fault_html) \
        .replace("__HISTORY__", hist_rows).replace("__DATA__", json.dumps(data))


def build_index(results):
    results = Path(results)
    history = results / "history.csv"
    rows = list(csv.DictReader(open(history, newline=""))) if history.exists() else []
    body = "".join(
        f'<tr><td><a href="{r["run"]}/report.html">{r["date"]}</a></td>' +
        "".join(f"<td>{r.get(k, '')}</td>" for k in HISTORY_FIELDS[1:2] + HISTORY_FIELDS[3:]) + "</tr>"
        for r in sorted(rows, key=lambda r: r["date"], reverse=True))
    head = "".join(f"<th>{h}</th>" for h in ["Date (UTC)", "Profile", "App version", "CPU credits", "Peak users",
                                             "Peak req/min", "Capacity req/min", "Users at capacity", "p95 ms",
                                             "Availability %", "Thresholds", "Replica traffic %"])
    page = INDEX.replace("__HEAD__", head).replace("__ROWS__", body)
    (results / "index.html").write_text(page, encoding="utf-8")
    print(results / "index.html")


STYLE = """
<style>
.viz-root { color-scheme: light; --surface-1:#ffffff; --surface-2:#f6f6f6; --text-primary:#191919; --text-secondary:#666666;
  --grid:#e6e6e6; --band:#efefef; --series-1:#257de0; --series-2:#f47230; --series-3:#00b894; --series-4:#f2a600;
  --good:#006c10; --critical:#dc3c3d; }
@media (prefers-color-scheme: dark) { :root:where(:not([data-theme="light"])) .viz-root { color-scheme: dark;
  --surface-1:#191919; --surface-2:#222222; --text-primary:#efefef; --text-secondary:#9c9c9c; --grid:#333333; --band:#2c2c2c;
  --series-1:#338ced; --series-2:#e76624; --series-3:#00a888; --series-4:#d28e05; --good:#0aac23; --critical:#eb6263; } }
:root[data-theme="dark"] .viz-root { color-scheme: dark; --surface-1:#191919; --surface-2:#222222; --text-primary:#efefef;
  --text-secondary:#9c9c9c; --grid:#333333; --band:#2c2c2c; --series-1:#338ced; --series-2:#e76624; --series-3:#00a888;
  --series-4:#d28e05; --good:#0aac23; --critical:#eb6263; }
body { margin:0; }
.viz-root { background:var(--surface-1); color:var(--text-primary); font:14px/1.45 system-ui, sans-serif; padding:24px; min-height:100vh; }
main { max-width:1100px; margin:0 auto; }
h1 { font-size:22px; margin:0 0 4px; } h2 { font-size:16px; margin:28px 0 10px; }
.meta, .tile-note, .note, th { color:var(--text-secondary); }
.tiles { display:grid; grid-template-columns:repeat(auto-fit,minmax(190px,1fr)); gap:12px; margin-top:18px; }
.tile { background:var(--surface-2); border-radius:8px; padding:14px; }
.tile-label { color:var(--text-secondary); font-size:12px; } .tile-value { font-size:24px; font-weight:600; margin:4px 0; }
.tile-note { font-size:12px; }
table { border-collapse:collapse; width:100%; font-variant-numeric:tabular-nums; }
th, td { text-align:left; padding:6px 10px; border-bottom:1px solid var(--grid); font-size:13px; }
th { font-weight:500; }
.status { font-weight:600; white-space:nowrap; } .status.good { color:var(--good); } .status.critical { color:var(--critical); }
.status.muted { color:var(--text-secondary); }
code { font-size:12px; }
a { color:var(--series-1); }
</style>"""

TEMPLATE = """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>__TITLE__</title>""" + STYLE + """
<style>
.charts { display:grid; grid-template-columns:repeat(auto-fit,minmax(480px,1fr)); gap:18px 24px; }
.chart h3 { font-size:13px; font-weight:600; margin:0 0 2px; } .chart .sub { font-size:12px; color:var(--text-secondary); margin-bottom:4px; }
.chart svg { width:100%; height:180px; display:block; overflow:visible; }
.legend { display:flex; gap:14px; font-size:12px; color:var(--text-secondary); margin:2px 0 4px; }
.legend i { display:inline-block; width:12px; height:2px; vertical-align:middle; margin-right:5px; }
.axis text { fill:var(--text-secondary); font-size:11px; } .axis line, .gridline { stroke:var(--grid); }
.band rect { fill:var(--band); } .band text { fill:var(--text-secondary); font-size:10px; }
.tip { position:fixed; pointer-events:none; background:var(--surface-1); color:var(--text-primary); border:1px solid var(--grid);
  border-radius:6px; padding:6px 8px; font-size:12px; box-shadow:0 2px 8px rgba(0,0,0,.15); display:none; z-index:5;
  font-variant-numeric:tabular-nums; }
.tip i { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:5px; }
</style></head>
<body><div class="viz-root"><main>
<h1>__TITLE__</h1>
<div class="meta">__META__</div>
<div class="tiles">__TILES__</div>

<h2>Non-functional requirements</h2>
<table><tr><th>Requirement</th><th>Target</th><th>Measured</th><th>Result</th></tr>__NFR__</table>
__BREAKING__

<h2>Over time</h2>
<p class="note">Hover any chart to read every chart at that moment. Shaded bands mark injected faults. The dashed vertical line marks the breaking point.</p>
<div class="charts" id="charts"></div>

<h2>Inside the cluster (peaks)</h2>
<table><tr><th>Resource</th><th>Peak</th><th></th></tr>__SERVER__</table>
__CREDITS__
__FAULTS__

<h2>Earlier runs of this profile</h2>
<table><tr><th>Date (UTC)</th><th>App</th><th>Credits</th><th>Peak users</th><th>Peak req/min</th><th>Capacity req/min</th>
<th>Users at capacity</th><th>p95 ms</th><th>Availability %</th><th>Thresholds</th><th>Replica traffic %</th></tr>__HISTORY__</table>

<h2>Raw data</h2>
<p class="note"><a href="dashboard.html">k6 dashboard</a> (k6's own charts) · <a href="k6.csv.gz">every request (CSV)</a> ·
<a href="server.csv">server samples (CSV)</a> · <a href="summary.json">k6 summary</a> · <a href="../../index.html">all runs</a></p>
<div class="tip" id="tip"></div>
</main></div>
<script>
const D = __DATA__;
const S = D.series, V = D.server || {};
const t0 = S.t[0], X = S.t.map(t => t - t0);
const charts = [
  {title: 'Concurrent users', sub: 'virtual users active', lines: [['users', S.users, 1]]},
  {title: 'Throughput', sub: 'requests per second', lines: [['req/s', S.rps, 1]]},
  {title: 'API latency', sub: 'milliseconds; dashed line is the SLO', lines: [['p50', S.p50, 1], ['p95', S.p95, 2]], ref: D.slo_p95},
  {title: 'Errors', sub: '% of requests failing (5xx, timeouts)', lines: [['errors %', S.err_pct, 1]]},
];
if (V.api_cpu_m) charts.push(
  {title: 'CPU by component', sub: 'millicores (1000 = one vCPU; node has 2000)', lines: [['api', V.api_cpu_m, 1], ['postgres', V.postgres_cpu_m, 2], ['frontend', V.frontend_cpu_m, 3], ['redis', V.redis_cpu_m, 4]]},
  {title: 'Node memory', sub: '% of 2 GB used', lines: [['memory %', V.node_mem_pct, 1]], max: 100},
  {title: 'API replicas', sub: 'pods the autoscaler is running (max 3)', lines: [['replicas', V.api_replicas, 1]], step: true},
  {title: 'Postgres connections', sub: 'open connections; dashed line is max_connections', lines: [['connections', V.db_connections, 1]], ref: 40},
);
const W = 520, H = 180, M = {l: 44, r: 70, t: 8, b: 22};
const xmax = X[X.length - 1] || 1;
const sx = x => M.l + x / xmax * (W - M.l - M.r);
const fmtT = s => s >= 60 ? `${Math.floor(s / 60)}m${s % 60 ? String(s % 60).padStart(2, '0') + 's' : ''}` : `${s}s`;
const niceMax = v => { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); return Math.ceil(v / p * 1.1) * p; };
const el = (tag, attrs, parent) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]); parent && parent.appendChild(e); return e; };
const root = document.getElementById('charts'), tip = document.getElementById('tip'), cursors = [];
charts.forEach(c => {
  const vals = c.lines.flatMap(l => l[1].filter(v => v != null));
  const dmax = Math.max(...vals, 0.001);
  // Show the reference line only if it's near the data; otherwise it would
  // flatten the lines into the floor, so say where it is instead.
  const showRef = c.ref != null && c.ref <= dmax * 2;
  const ymax = c.max || niceMax(showRef ? Math.max(dmax, c.ref) : dmax);
  const sy = y => H - M.b - y / ymax * (H - M.t - M.b);
  const box = document.createElement('div'); box.className = 'chart';
  const sub = c.ref != null && !showRef ? c.sub.replace(/; dashed line is .*/, `; all values far below ${c.ref}`) : c.sub;
  box.innerHTML = `<h3>${c.title}</h3><div class="sub">${sub}</div>` + (c.lines.length > 1 ?
    `<div class="legend">${c.lines.map(l => `<span><i style="background:var(--series-${l[2]})"></i>${l[0]}</span>`).join('')}</div>` : '');
  const svg = el('svg', {viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': c.title}); box.appendChild(svg); root.appendChild(box);
  const g = el('g', {class: 'band'}, svg);
  D.faults.forEach(f => { const a = sx(Math.max(0, f.start - t0)), b = sx(Math.min(xmax, f.end - t0));
    el('rect', {x: a, y: M.t, width: Math.max(2, b - a), height: H - M.t - M.b}, g);
    const t = el('text', {x: a + 3, y: M.t + 10}, g); t.textContent = f.name; });
  if (!vals.length) { const t = el('text', {x: (M.l + W - M.r) / 2, y: H / 2, 'text-anchor': 'middle', fill: 'var(--text-secondary)', 'font-size': 12}, svg);
    t.textContent = 'no data recorded'; return; }
  const ax = el('g', {class: 'axis'}, svg);
  [0, 0.5, 1].forEach(f => { const y = sy(ymax * f); el('line', {x1: M.l, x2: W - M.r, y1: y, y2: y, class: 'gridline'}, ax);
    const t = el('text', {x: M.l - 6, y: y + 4, 'text-anchor': 'end'}, ax); t.textContent = +(ymax * f).toFixed(ymax * f < 10 ? 1 : 0); });
  [0, 0.25, 0.5, 0.75, 1].forEach(f => { const t = el('text', {x: sx(xmax * f), y: H - 6, 'text-anchor': f === 1 ? 'end' : f === 0 ? 'start' : 'middle'}, ax);
    t.textContent = fmtT(Math.round(xmax * f)); });
  if (showRef) el('line', {x1: M.l, x2: W - M.r, y1: sy(c.ref), y2: sy(c.ref),
    stroke: 'var(--text-secondary)', 'stroke-dasharray': '4 4', 'stroke-width': 1}, svg);
  if (D.breaking_t) el('line', {x1: sx(D.breaking_t - t0), x2: sx(D.breaking_t - t0), y1: M.t, y2: H - M.b,
    stroke: 'var(--text-secondary)', 'stroke-dasharray': '2 3', 'stroke-width': 1}, svg);
  const ends = [];
  c.lines.forEach(([name, ys, slot]) => {
    let d = '', pen = false, last = null;
    ys.forEach((y, i) => { if (y == null) { pen = false; return; }
      const px = sx(X[i]), py = sy(y);
      if (c.step && pen) d += `H${px}V${py}`; else d += (pen ? 'L' : 'M') + px + ',' + py;
      pen = true; last = [px, py, y]; });
    el('path', {d, fill: 'none', stroke: `var(--series-${slot})`, 'stroke-width': 2, 'stroke-linejoin': 'round'}, svg);
    if (last && c.lines.length > 1) ends.push({name, y: last[1] + 4, x: last[0] + 6});
  });
  // Direct labels at line ends, nudged apart so they never overlap.
  ends.sort((a, b) => a.y - b.y);
  ends.forEach((e, i) => { if (i && e.y - ends[i - 1].y < 12) e.y = ends[i - 1].y + 12; });
  ends.forEach(e => { const t = el('text', {x: e.x, y: e.y, 'font-size': 11, fill: 'var(--text-primary)'}, svg); t.textContent = e.name; });
  const cur = el('line', {y1: M.t, y2: H - M.b, stroke: 'var(--text-secondary)', 'stroke-width': 1, visibility: 'hidden'}, svg);
  const dots = c.lines.map(l => el('circle', {r: 4, fill: `var(--series-${l[2]})`, stroke: 'var(--surface-1)', 'stroke-width': 2, visibility: 'hidden'}, svg));
  cursors.push({cur, dots, c, sy});
  const hit = el('rect', {x: M.l, y: 0, width: W - M.l - M.r, height: H, fill: 'transparent'}, svg);
  hit.addEventListener('mousemove', e => {
    const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W;
    const s = (x - M.l) / (W - M.l - M.r) * xmax;
    let i = 0; for (let k = 0; k < X.length; k++) if (Math.abs(X[k] - s) < Math.abs(X[i] - s)) i = k;
    show(i, e, c);
  });
  hit.addEventListener('mouseleave', () => { tip.style.display = 'none';
    cursors.forEach(k => { k.cur.setAttribute('visibility', 'hidden'); k.dots.forEach(d => d.setAttribute('visibility', 'hidden')); }); });
});
function show(i, e, active) {
  cursors.forEach(k => { const px = sx(X[i]); k.cur.setAttribute('x1', px); k.cur.setAttribute('x2', px); k.cur.setAttribute('visibility', 'visible');
    k.c.lines.forEach((l, j) => { const y = l[1][i]; const d = k.dots[j];
      if (y == null) { d.setAttribute('visibility', 'hidden'); return; }
      d.setAttribute('cx', px); d.setAttribute('cy', k.sy(y)); d.setAttribute('visibility', 'visible'); }); });
  const fault = D.faults.find(f => S.t[i] >= f.start && S.t[i] <= f.end);
  tip.innerHTML = `<div><strong>${fmtT(X[i])}</strong>${fault ? ' · fault: ' + fault.name : ''}</div>` + charts.map(c =>
    c.lines.map(l => `<div><i style="background:var(--series-${l[2]})"></i>${c.lines.length > 1 ? c.title + ' ' + l[0] : c.title}: <strong>${l[1][i] ?? '–'}</strong></div>`).join('')).join('');
  tip.style.display = 'block';
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  tip.style.left = Math.min(window.innerWidth - tw - 8, e.clientX + 14) + 'px';
  tip.style.top = Math.min(window.innerHeight - th - 8, e.clientY + 14) + 'px';
}
</script></body></html>"""

INDEX = """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>LinkTrace load test history</title>""" + STYLE + """</head>
<body><div class="viz-root"><main>
<h1>LinkTrace load test history</h1>
<p class="meta">Every run, newest first. Capacity is the most traffic carried in any minute while p95 stayed ≤ 800 ms and
errors ≤ 1%. Compare runs with the same profile and CPU credit mode; a drop after a new app version is a regression.</p>
<table><tr>__HEAD__</tr>__ROWS__</table>
</main></div></body></html>"""


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--index":
        build_index(sys.argv[2])
    elif len(sys.argv) == 2:
        build_report(sys.argv[1])
        build_index(Path(sys.argv[1]).parent.parent)
    else:
        sys.exit(__doc__)
