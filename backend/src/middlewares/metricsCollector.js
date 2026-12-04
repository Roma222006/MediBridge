/**
 * Lightweight rolling-window API metrics collector (no PII stored).
 * Keeps the most recent 500 completed HTTP requests to report real
 * average response latency and 5xx error rate for Platform Health.
 */

const MAX_SAMPLES = 500;
const samples = [];

function metricsCollector(req, res, next) {
  const startHr = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startHr) / 1e6;
    samples.push({
      durationMs: Math.round(durationMs * 10) / 10,
      statusCode: res.statusCode,
      ts: Date.now()
    });
    if (samples.length > MAX_SAMPLES) {
      samples.shift();
    }
  });
  next();
}

function getRollingMetrics() {
  if (samples.length === 0) {
    return {
      sampleCount: 0,
      averageLatencyMs: 0,
      errorRatePercent: 0,
      errorCount5xx: 0,
      uptimeSeconds: Math.floor(process.uptime())
    };
  }
  const totalLatency = samples.reduce((acc, s) => acc + s.durationMs, 0);
  const errorCount5xx = samples.filter((s) => s.statusCode >= 500).length;
  return {
    sampleCount: samples.length,
    averageLatencyMs: Math.round(totalLatency / samples.length),
    errorRatePercent: Number(((errorCount5xx / samples.length) * 100).toFixed(2)),
    errorCount5xx,
    uptimeSeconds: Math.floor(process.uptime())
  };
}

module.exports = {
  metricsCollector,
  getRollingMetrics
};
