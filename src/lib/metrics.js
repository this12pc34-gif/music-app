const MAX_SAMPLES = 1000;
const samples = [];
const routeSamples = new Map();
let totalRequests = 0;
let totalErrors = 0;

export function recordLatency(routeKey, durationMs, statusCode) {
  totalRequests += 1;
  if (statusCode >= 500) totalErrors += 1;

  samples.push(durationMs);
  if (samples.length > MAX_SAMPLES) samples.shift();

  if (!routeSamples.has(routeKey)) {
    routeSamples.set(routeKey, []);
  }
  const arr = routeSamples.get(routeKey);
  arr.push(durationMs);
  if (arr.length > 200) arr.shift();
}

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

export function getLatencySummary() {
  const routes = {};
  for (const [key, vals] of routeSamples.entries()) {
    routes[key] = {
      count: vals.length,
      p50Ms: percentile(vals, 50),
      p95Ms: percentile(vals, 95),
      p99Ms: percentile(vals, 99),
    };
  }
  return {
    totalRequests,
    totalErrors,
    p50Ms: percentile(samples, 50),
    p95Ms: percentile(samples, 95),
    p99Ms: percentile(samples, 99),
    routes,
  };
}

export function toPrometheusText() {
  const summary = getLatencySummary();
  return [
    '# HELP http_requests_total Total HTTP requests processed',
    '# TYPE http_requests_total counter',
    `http_requests_total ${summary.totalRequests}`,
    '# HELP http_server_errors_total Total 5xx HTTP responses',
    '# TYPE http_server_errors_total counter',
    `http_server_errors_total ${summary.totalErrors}`,
    '# HELP http_request_duration_p95_ms 95th percentile HTTP latency in ms',
    '# TYPE http_request_duration_p95_ms gauge',
    `http_request_duration_p95_ms ${summary.p95Ms}`,
    '# HELP http_request_duration_p99_ms 99th percentile HTTP latency in ms',
    '# TYPE http_request_duration_p99_ms gauge',
    `http_request_duration_p99_ms ${summary.p99Ms}`,
  ].join('\n');
}
