// Shared config and the user journey for every k6 scenario.
//
// Env vars (pass with `k6 run -e NAME=value`):
//   BASE_URL           site root, e.g. https://linktrace.org (no trailing slash)
//   LOADTEST_PASSWORD  password the seed Job gave every loadtest account
//   ACCOUNTS           how many seeded accounts to log in (default 50)
//   ACCOUNT_DOMAIN     default linktrace.org; must match the seed Job
//   CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET
//                      Cloudflare Access service token. demo.linktrace.org
//                      (the replica) is behind Access; this is the CI token
//                      from SSM /linktrace/prod/cloudflare/demo_access_*.
import http from 'k6/http';
import { check, group, sleep, fail } from 'k6';
import { Counter } from 'k6/metrics';
import exec from 'k6/execution';

export const BASE_URL = (__ENV.BASE_URL || 'http://localhost:5173').replace(/\/$/, '');
const API = `${BASE_URL}/api`;
const ACCOUNTS = parseInt(__ENV.ACCOUNTS || '50', 10);
const DOMAIN = __ENV.ACCOUNT_DOMAIN || 'linktrace.org';
const ACCESS = __ENV.CF_ACCESS_CLIENT_ID
  ? { 'CF-Access-Client-Id': __ENV.CF_ACCESS_CLIENT_ID, 'CF-Access-Client-Secret': __ENV.CF_ACCESS_CLIENT_SECRET }
  : {};

// 429s are the app protecting itself, 5xx/timeouts are it failing. Count
// them apart so a run that only hit rate limits isn't read as an outage.
export const rateLimited = new Counter('rate_limited');
export const serverErrors = new Counter('server_errors');

// Thresholds shared by every scenario. abortOnFail stops the run as soon as
// the site is clearly failing, so a test never keeps hammering a broken prod.
export function thresholds({ p95 = 800, errorRate = 0.02, abort = true } = {}) {
  return {
    http_req_failed: [{ threshold: `rate<${errorRate}`, abortOnFail: abort, delayAbortEval: '30s' }],
    // Setup's logins (kind:login, slow by design: bcrypt) are left out.
    'http_req_duration{kind:api}': [{ threshold: `p(95)<${p95}`, abortOnFail: abort, delayAbortEval: '30s' }],
    'http_req_duration{kind:static}': ['p(95)<500'],
    checks: ['rate>0.98'],
  };
}

// 401/404/409/422 are bugs in the script, not load effects; treat only 5xx,
// timeouts and connection errors as failures (k6's default treats >=400).
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }, 429));

function track(res) {
  if (res.status === 429) rateLimited.add(1);
  if (res.status === 0 || res.status >= 500) serverErrors.add(1);
  return res;
}

// Logs in every seeded account once, before the load starts. Login is limited
// to 30 a minute per IP, so this paces itself at ~25 a minute: 50 accounts
// take about two minutes. Tokens last 7 days, so the run never logs in again.
export function loginAll() {
  const tokens = [];
  let retries = 0;
  for (let i = 1; i <= ACCOUNTS; i++) {
    const res = http.post(
      `${API}/auth/login`,
      JSON.stringify({ email: `loadtest+${i}@${DOMAIN}`, password: __ENV.LOADTEST_PASSWORD }),
      { headers: { ...ACCESS, 'Content-Type': 'application/json' }, tags: { kind: 'login', name: 'login' } },
    );
    if (res.status === 429) {
      sleep(parseInt(res.headers['Retry-After'] || '60', 10));
      i--;
      continue;
    }
    // A timeout or 5xx can be a blip: retry a few times before giving up.
    if ((res.status === 0 || res.status >= 500) && retries < 3) {
      retries++;
      sleep(15);
      i--;
      continue;
    }
    if (res.status !== 200) fail(`login loadtest+${i} -> ${res.status} ${res.body}`);
    retries = 0;
    tokens.push(res.json('access_token'));
    if (i < ACCOUNTS) sleep(2.4);
  }
  return { tokens };
}

function authHeaders(token) {
  return { headers: { ...ACCESS, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } };
}

function get(url, token, name) {
  return track(http.get(url, { ...authHeaders(token), tags: { kind: 'api', name } }));
}

// One visit, modelled on how the SPA is used: open the app (static shell),
// load the dashboard, open a connection, and now and then add a contact,
// log an interaction, then remove the contact again so data stays bounded.
// think() between steps is a person reading the page.
export function visit(data, { think = true } = {}) {
  const token = data.tokens[exec.vu.idInTest % data.tokens.length];
  const pause = (s) => think && sleep(s * (0.5 + Math.random()));

  group('open app', () => {
    const res = track(http.get(`${BASE_URL}/`, { headers: ACCESS, tags: { kind: 'static', name: 'index' } }));
    check(res, { 'index 200': (r) => r.status === 200 });
  });

  let connections = [];
  group('dashboard', () => {
    const me = get(`${API}/auth/me`, token, 'me');
    check(me, { 'me 200': (r) => r.status === 200 });
    const list = get(`${API}/connections`, token, 'list connections');
    check(list, { 'list 200': (r) => r.status === 200 });
    // Only seeded contacts: ones k6 adds are deleted moments later by the
    // same account's other VUs, and opening them would 404.
    if (list.status === 200) connections = list.json().filter((c) => c.company !== 'k6');
    get(`${API}/reminders/upcoming`, token, 'upcoming reminders');
  });
  pause(3);

  if (connections.length) {
    group('open connection', () => {
      const c = connections[Math.floor(Math.random() * connections.length)];
      const one = get(`${API}/connections/${c.id}`, token, 'get connection');
      check(one, { 'get 200': (r) => r.status === 200 });
      get(`${API}/connections/${c.id}/interactions`, token, 'list interactions');
    });
    pause(5);
  }

  // About one visit in five writes something.
  if (Math.random() < 0.2) {
    group('add contact', () => {
      const n = `${exec.vu.idInTest}-${exec.vu.iterationInScenario}-${Date.now()}`;
      const created = track(
        http.post(
          `${API}/connections`,
          JSON.stringify({
            first_name: 'Load',
            last_name: `Test ${n}`,
            company: 'k6',
            status: 'connected',
            connected_on: new Date().toISOString().slice(0, 10),
            next_followup_at: null,
            linkedin_not_applicable: true,
          }),
          { ...authHeaders(token), tags: { kind: 'api', name: 'create connection' } },
        ),
      );
      if (!check(created, { 'create 201': (r) => r.status === 201 })) return;
      const id = created.json('id');
      pause(2);
      track(
        http.post(
          `${API}/connections/${id}/interactions`,
          JSON.stringify({ interaction_type: 'message', message: 'k6 load test', set_connection_followup: false }),
          { ...authHeaders(token), tags: { kind: 'api', name: 'log interaction' } },
        ),
      );
      track(http.del(`${API}/connections/${id}`, null, { ...authHeaders(token), tags: { kind: 'api', name: 'delete connection' } }));
    });
  }
  pause(4);
}
