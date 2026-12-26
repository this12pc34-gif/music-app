export class CircuitBreaker {
  constructor(name, { failureThreshold = 3, resetTimeoutMs = 15000 } = {}) {
    this.name = name;
    this.failureThreshold = failureThreshold;
    this.resetTimeoutMs = resetTimeoutMs;
    this.state = 'CLOSED';
    this.failures = 0;
    this.nextAttemptAt = 0;
    this.lastError = null;
  }

  async execute(fn, fallback) {
    if (this.state === 'OPEN') {
      if (Date.now() >= this.nextAttemptAt) {
        this.state = 'HALF_OPEN';
      } else {
        return fallback(new Error(`CircuitBreaker[${this.name}] is OPEN`));
      }
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (err) {
      this.onFailure(err);
      if (fallback) {
        return fallback(err);
      }
      throw err;
    }
  }

  onSuccess() {
    this.failures = 0;
    this.state = 'CLOSED';
    this.lastError = null;
  }

  onFailure(err) {
    this.failures += 1;
    this.lastError = err.message;
    if (this.failures >= this.failureThreshold || this.state === 'HALF_OPEN') {
      this.state = 'OPEN';
      this.nextAttemptAt = Date.now() + this.resetTimeoutMs;
    }
  }

  getStatus() {
    return {
      name: this.name,
      state: this.state,
      failures: this.failures,
      failureThreshold: this.failureThreshold,
      nextAttemptAt: this.state === 'OPEN' ? new Date(this.nextAttemptAt).toISOString() : null,
      lastError: this.lastError,
    };
  }
}

export const lyricsBreaker = new CircuitBreaker('external-lyrics-service', {
  failureThreshold: 3,
  resetTimeoutMs: 15000,
});
