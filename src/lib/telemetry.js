import { trace, SpanStatusCode } from '@opentelemetry/api';
import { BasicTracerProvider, SimpleSpanProcessor, InMemorySpanExporter } from '@opentelemetry/sdk-trace-base';

const exporter = new InMemorySpanExporter();
const provider = new BasicTracerProvider({
  spanProcessors: [new SimpleSpanProcessor(exporter)],
});
provider.register();

export const tracer = trace.getTracer('live-music-moment-web', '1.0.0');

export async function withSpan(name, attributes, fn) {
  return tracer.startActiveSpan(name, { attributes }, async (span) => {
    try {
      const result = await fn(span);
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (err) {
      span.recordException(err);
      span.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
      throw err;
    } finally {
      span.end();
    }
  });
}

export function getRecentSpans(limit = 20) {
  return exporter
    .getFinishedSpans()
    .slice(-limit)
    .reverse()
    .map((s) => ({
      name: s.name,
      traceId: s.spanContext().traceId,
      spanId: s.spanContext().spanId,
      durationMs: Number(((s.duration[0] * 1e9 + s.duration[1]) / 1e6).toFixed(2)),
      attributes: s.attributes,
      status: s.status.code === SpanStatusCode.ERROR ? 'ERROR' : 'OK',
    }));
}
