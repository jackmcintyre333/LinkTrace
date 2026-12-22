// One script, several load shapes. Pick one with -e PROFILE=<name>:
//
//   smoke   1 user for 1 minute. Checks the script and the site work.
//   load    Ramp to VUS concurrent users (default 10), hold 5 min.
//   stress  Visits/s climb from 0.5 to MAX_RATE (default 30) over 20 min and
//           the run aborts when the site fails: the rate it reached is the
//           breaking point.
//   spike   Quiet, then SPIKE_RATE visits/s (default 20) within 10 s, held
//           3 min, then quiet again to watch recovery.
//   soak    RATE visits/s (default 2) for DURATION (default 2h). Finds memory
//           leaks and what happens when the t4g CPU credits run out.
//   steady  RATE visits/s (default 1) for DURATION (default 15m) with no
//           abort: the background load while a chaos experiment runs.
//
// A "visit" is one person opening the app and clicking around for ~12 s
// (see visit() in lib.js; ~12 s measured), so concurrent users ~= visits/s x 12.
import { loginAll, visit, thresholds } from './lib.js';

const PROFILE = __ENV.PROFILE || 'smoke';
const num = (name, dflt) => parseFloat(__ENV[name] || dflt);

// Rates are given in visits/s; k6 wants whole numbers, so count per minute.
const perMin = (s) => Math.round(s * 60);
const arrival = (stages) => ({
  executor: 'ramping-arrival-rate',
  startRate: perMin(stages[0].target),
  timeUnit: '1m',
  preAllocatedVUs: 50,
  maxVUs: num('MAX_VUS', 2000),
  stages: stages.map((s) => ({ duration: s.duration, target: perMin(s.target) })),
});

const profiles = {
  smoke: {
    scenarios: { smoke: { executor: 'constant-vus', vus: 1, duration: '1m' } },
    thresholds: thresholds({ p95: 800, errorRate: 0.01 }),
  },
  load: {
    scenarios: {
      load: {
        executor: 'ramping-vus',
        stages: [
          { duration: '2m', target: num('VUS', 10) },
          { duration: __ENV.HOLD || '5m', target: num('VUS', 10) },
          { duration: '1m', target: 0 },
        ],
      },
    },
    thresholds: thresholds({ p95: 800, errorRate: 0.02 }),
  },
  stress: {
    scenarios: {
      stress: arrival([
        { duration: '1m', target: 0.5 },
        { duration: __ENV.RAMP || '20m', target: num('MAX_RATE', 30) },
      ]),
    },
    // Looser than prod: the point is to find where it breaks, then stop.
    thresholds: thresholds({ p95: 2000, errorRate: 0.05 }),
  },
  spike: {
    scenarios: {
      spike: arrival([
        { duration: '2m', target: 0.5 },
        { duration: '10s', target: num('SPIKE_RATE', 20) },
        { duration: '3m', target: num('SPIKE_RATE', 20) },
        { duration: '10s', target: 0.5 },
        { duration: '5m', target: 0.5 },
      ]),
    },
    // No abort: the recovery after the spike is half of what we're measuring.
    thresholds: thresholds({ p95: 2000, errorRate: 0.05, abort: false }),
  },
  soak: {
    scenarios: {
      soak: arrival([{ duration: __ENV.DURATION || '2h', target: num('RATE', 2) }]),
    },
    thresholds: thresholds({ p95: 1000, errorRate: 0.01 }),
  },
  steady: {
    scenarios: {
      steady: arrival([{ duration: __ENV.DURATION || '15m', target: num('RATE', 1) }]),
    },
    thresholds: thresholds({ p95: 1000, errorRate: 0.01, abort: false }),
  },
};

if (!profiles[PROFILE]) throw new Error(`unknown PROFILE ${PROFILE}; one of ${Object.keys(profiles)}`);
if (!__ENV.LOADTEST_PASSWORD) throw new Error('set -e LOADTEST_PASSWORD=... (the seed Job prints where to find it)');

export const options = {
  ...profiles[PROFILE],
  setupTimeout: '10m',
  // Keep per-URL metrics readable: requests are grouped by their name tag.
  systemTags: ['status', 'method', 'name', 'group', 'check', 'error', 'scenario', 'expected_response'],
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  return loginAll();
}

export default function (data) {
  visit(data);
}
