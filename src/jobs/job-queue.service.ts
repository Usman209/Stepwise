import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { AppConfig } from '../config/app-config.service';

/** Queues group jobs with similar cost/concurrency; each job has a name within its queue. */
export const QUEUES = {
  ai: { name: 'ai', concurrency: 2 },
  checks: { name: 'checks', concurrency: 5 },
  notifications: { name: 'notifications', concurrency: 5 },
} as const;
export type QueueKey = keyof typeof QUEUES;

export type JobHandler<T> = (data: T) => Promise<void>;

/**
 * Background jobs.
 * - With REDIS_URL: BullMQ (persistent, retried with backoff, works across processes).
 * - Without: in-process runner for local development and tests (not durable; single instance only).
 * Handlers must be idempotent: a job can run more than once after a crash or retry.
 */
@Injectable()
export class JobQueueService implements OnApplicationShutdown {
  private readonly logger = new Logger(JobQueueService.name);
  private readonly handlers = new Map<string, JobHandler<unknown>>();
  private readonly queues = new Map<QueueKey, Queue>();
  private readonly workers: Worker[] = [];
  private readonly inflight = new Set<Promise<void>>();
  private readonly connection?: IORedis;

  constructor(private readonly config: AppConfig) {
    if (config.redisUrl) {
      // BullMQ workers require maxRetriesPerRequest: null.
      this.connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });
    }
  }

  get mode(): 'bullmq' | 'inline' {
    return this.connection ? 'bullmq' : 'inline';
  }

  /** Register a handler. Call from a module's onModuleInit. Starts a worker for the queue if enabled. */
  register<T>(queue: QueueKey, jobName: string, handler: JobHandler<T>) {
    this.handlers.set(`${queue}:${jobName}`, handler as JobHandler<unknown>);
    if (
      this.connection &&
      this.config.runWorkers &&
      !this.workers.some((w) => w.name === QUEUES[queue].name)
    ) {
      const worker = new Worker(
        QUEUES[queue].name,
        async (job) => {
          const h = this.handlers.get(`${queue}:${job.name}`);
          if (!h) throw new Error(`No handler for ${queue}:${job.name}`);
          await h(job.data);
        },
        { connection: this.connection, concurrency: QUEUES[queue].concurrency },
      );
      worker.on('failed', (job, err) =>
        this.logger.warn({ queue, job: job?.name, id: job?.id, err: err.message }, 'Job failed'),
      );
      this.workers.push(worker);
    }
  }

  async enqueue<T extends object>(
    queue: QueueKey,
    jobName: string,
    data: T,
    opts: { jobId?: string; attempts?: number } = {},
  ) {
    if (this.connection) {
      await this.queue(queue).add(jobName, data, {
        jobId: opts.jobId,
        attempts: opts.attempts ?? 3,
        backoff: { type: 'exponential', delay: 5_000 },
        removeOnComplete: 1000,
        removeOnFail: 5000,
      });
      return;
    }
    const handler = this.handlers.get(`${queue}:${jobName}`);
    if (!handler) throw new Error(`No handler for ${queue}:${jobName}`);
    // Run after the current request finishes, like a real queue would.
    const run = new Promise<void>((resolve) => setImmediate(resolve))
      .then(() => handler(data))
      .catch((err: unknown) =>
        this.logger.warn({ queue, jobName, err: (err as Error).message }, 'Inline job failed'),
      );
    this.inflight.add(run);
    void run.finally(() => this.inflight.delete(run));
  }

  /** Waits for in-process jobs to finish (tests, graceful shutdown). */
  async drain(): Promise<void> {
    while (this.inflight.size) await Promise.all([...this.inflight]);
  }

  private queue(key: QueueKey): Queue {
    let q = this.queues.get(key);
    if (!q) {
      q = new Queue(QUEUES[key].name, { connection: this.connection! });
      this.queues.set(key, q);
    }
    return q;
  }

  async onApplicationShutdown() {
    await this.drain();
    await Promise.all(this.workers.map((w) => w.close()));
    await Promise.all([...this.queues.values()].map((q) => q.close()));
    await this.connection?.quit();
  }
}
