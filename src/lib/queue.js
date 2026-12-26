import crypto from 'node:crypto';
import { logger } from './logger.js';

class JobQueue {
  constructor() {
    this.jobs = new Map();
    this.handlers = new Map();
  }

  register(type, handler) {
    this.handlers.set(type, handler);
  }

  enqueue(type, payload) {
    const id = crypto.randomUUID();
    const job = {
      id,
      type,
      payload,
      status: 'queued',
      progress: 0,
      result: null,
      error: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.jobs.set(id, job);

    // Process asynchronously outside the HTTP request lifecycle
    setImmediate(() => this.processJob(id));
    return job;
  }

  async processJob(id) {
    const job = this.jobs.get(id);
    if (!job) return;
    const handler = this.handlers.get(job.type);
    if (!handler) {
      job.status = 'failed';
      job.error = `No handler registered for job type: ${job.type}`;
      job.updatedAt = new Date().toISOString();
      return;
    }

    job.status = 'processing';
    job.progress = 25;
    job.updatedAt = new Date().toISOString();

    try {
      const result = await handler(job.payload, (progress) => {
        job.progress = progress;
        job.updatedAt = new Date().toISOString();
      });
      job.status = 'completed';
      job.progress = 100;
      job.result = result;
      job.updatedAt = new Date().toISOString();
      logger.info({ jobId: id, type: job.type }, 'Background job completed');
    } catch (err) {
      job.status = 'failed';
      job.error = err.message;
      job.updatedAt = new Date().toISOString();
      logger.error({ jobId: id, type: job.type, err: err.message }, 'Background job failed');
    }
  }

  getJob(id) {
    return this.jobs.get(id) || null;
  }

  getStats() {
    let queued = 0;
    let processing = 0;
    let completed = 0;
    let failed = 0;
    for (const job of this.jobs.values()) {
      if (job.status === 'queued') queued += 1;
      else if (job.status === 'processing') processing += 1;
      else if (job.status === 'completed') completed += 1;
      else if (job.status === 'failed') failed += 1;
    }
    return { total: this.jobs.size, queued, processing, completed, failed };
  }
}

export const jobQueue = new JobQueue();
