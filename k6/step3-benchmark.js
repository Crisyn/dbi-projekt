import http from 'k6/http';
import { check, group } from 'k6';
import { Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:4000';
const TARGETS = (__ENV.K6_TARGETS || 'mongo-embedded,mongo-referencing,mongo-validated')
  .split(',')
  .map((t) => t.trim())
  .filter(Boolean);
const SCALES = (__ENV.K6_SCALES || '100,1000,100000')
  .split(',')
  .map((n) => Number(n.trim()))
  .filter((n) => Number.isFinite(n) && n > 0);
const INDEX_MODES = (__ENV.K6_INDEX_MODES || 'false,true')
  .split(',')
  .map((v) => v.trim() === 'true');

const findAllDuration = new Trend('db_find_all_ms');
const findFilterDuration = new Trend('db_find_filter_ms');
const findProjDuration = new Trend('db_find_filter_proj_ms');
const findSortDuration = new Trend('db_find_filter_proj_sort_ms');
const aggregationDuration = new Trend('db_aggregation_ms');

export const options = {
  vus: Number(__ENV.K6_VUS || 5),
  iterations: Number(__ENV.K6_ITERATIONS || 20),
  setupTimeout: '10m',
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<2000']
  }
};

export function setup() {
  const step3Runs = [];
  for (const indexEnabled of INDEX_MODES) {
    const res = http.post(
      `${BASE_URL}/api/benchmarks/step3`,
      JSON.stringify({ targets: TARGETS, scales: SCALES, indexEnabled }),
      { headers: { 'Content-Type': 'application/json' }, timeout: '600s' }
    );
    check(res, {
      [`step3 suite (index=${indexEnabled}) status 200`]: (r) => r.status === 200
    });
    step3Runs.push(res.json());
  }
  return { step3Runs };
}

export default function () {
  for (const target of TARGETS) {
    group(`CRUD & Query Load :: ${target}`, () => {
      const r1 = http.get(`${BASE_URL}/api/targets/${target}/orders?mode=all&limit=50`);
      if (check(r1, { 'find all 200': (r) => r.status === 200 })) {
        findAllDuration.add(r1.json('durationMs'), { target });
      }

      const r2 = http.get(
        `${BASE_URL}/api/targets/${target}/orders?mode=filter&status=PAID&country=AT&minTotalCents=10000&limit=50`
      );
      if (check(r2, { 'find filter 200': (r) => r.status === 200 })) {
        findFilterDuration.add(r2.json('durationMs'), { target });
      }

      const r3 = http.get(
        `${BASE_URL}/api/targets/${target}/orders?mode=filter-projection&status=PAID&country=AT&minTotalCents=10000&limit=50`
      );
      if (check(r3, { 'find filter+proj 200': (r) => r.status === 200 })) {
        findProjDuration.add(r3.json('durationMs'), { target });
      }

      const r4 = http.get(
        `${BASE_URL}/api/targets/${target}/orders?mode=filter-projection-sort&status=PAID&country=AT&minTotalCents=10000&limit=50`
      );
      if (check(r4, { 'find filter+proj+sort 200': (r) => r.status === 200 })) {
        findSortDuration.add(r4.json('durationMs'), { target });
      }

      const agg = http.get(`${BASE_URL}/api/targets/${target}/aggregation`);
      if (check(agg, { 'aggregation 200': (r) => r.status === 200 })) {
        aggregationDuration.add(agg.json('durationMs'), { target });
      }
    });
  }
}

export function handleSummary(data) {
  const summaryPath = __ENV.K6_SUMMARY_OUT || '/scripts/results/step3-summary.json';
  return {
    [summaryPath]: JSON.stringify(data, null, 2),
    stdout: `\n=== DBI Step 3 K6 Benchmark Complete ===\nTargets: ${TARGETS.join(', ')}\nScales: ${SCALES.join(', ')}\nHTTP reqs: ${data.metrics.http_reqs.values.count}\nFailed rate: ${(data.metrics.http_req_failed.values.rate * 100).toFixed(2)}%\n`
  };
}
