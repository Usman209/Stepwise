import { Worker } from 'bullmq';
import { JobQueueService } from './job-queue.service';
import { shouldRunWorkers, type AppMode } from '../config/app-mode';
import type { AppConfig } from '../config/app-config.service';

jest.mock('bullmq', () => ({
  Worker: jest
    .fn()
    .mockImplementation((name: string) => ({ name, on: jest.fn(), close: jest.fn() })),
  Queue: jest.fn(),
}));
jest.mock('ioredis', () => jest.fn().mockImplementation(() => ({ quit: jest.fn() })));

function service(mode: AppMode) {
  const config = {
    redisUrl: 'redis://localhost:6379',
    runWorkers: shouldRunWorkers(mode, 'true'),
  } as unknown as AppConfig;
  return new JobQueueService(config);
}

describe('JobQueueService worker start by process mode', () => {
  beforeEach(() => jest.mocked(Worker).mockClear());

  it('starts no BullMQ worker in api mode, even with RUN_WORKERS=true', () => {
    const jobs = service('api');
    jobs.register('checks', 'run', async () => {});
    jobs.register('ai', 'draft', async () => {});
    expect(Worker).not.toHaveBeenCalled();
  });

  it('starts one BullMQ worker per queue in worker mode', () => {
    const jobs = service('worker');
    jobs.register('checks', 'run', async () => {});
    jobs.register('checks', 'other', async () => {});
    jobs.register('ai', 'draft', async () => {});
    expect(jest.mocked(Worker).mock.calls.map((c) => c[0])).toEqual(['checks', 'ai']);
  });
});
