import { NestFactory } from '@nestjs/core';
import { start } from './start';

const modeWhenAppModuleLoaded: (string | undefined)[] = [];
jest.mock('./app.module', () => {
  modeWhenAppModuleLoaded.push(process.env.APP_MODE);
  return { AppModule: class AppModule {} };
});
jest.mock('./bootstrap', () => ({ configureApp: jest.fn() }));
jest.mock('./config/app-config.service', () => ({ AppConfig: class AppConfig {} }));
jest.mock('@nestjs/core', () => ({
  NestFactory: { create: jest.fn(), createApplicationContext: jest.fn() },
}));

const logger = { log: jest.fn() };
const ctx = {
  get: jest.fn(() => logger),
  useLogger: jest.fn(),
  enableShutdownHooks: jest.fn(),
  init: jest.fn(),
};
const app = { get: jest.fn(() => ({ port: 3000 })), listen: jest.fn() };

describe('start()', () => {
  const saved = process.env.APP_MODE;
  afterEach(() => {
    if (saved === undefined) delete process.env.APP_MODE;
    else process.env.APP_MODE = saved;
  });
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.APP_MODE;
    jest.mocked(NestFactory.createApplicationContext).mockResolvedValue(ctx as never);
    jest.mocked(NestFactory.create).mockResolvedValue(app as never);
  });

  // Runs first, so this is the first (and only) load of app.module in this file.
  it('worker mode: sets APP_MODE before the app (and its config) loads, opens no HTTP server', async () => {
    const started = await start(['--mode=worker']);
    expect(started.mode).toBe('worker');
    expect(modeWhenAppModuleLoaded).toEqual(['worker']);
    expect(NestFactory.createApplicationContext).toHaveBeenCalledTimes(1);
    expect(NestFactory.create).not.toHaveBeenCalled();
    expect(app.listen).not.toHaveBeenCalled();
  });

  it('api mode listens over HTTP and builds no worker-only context', async () => {
    process.env.APP_MODE = 'api';
    const started = await start([]);
    expect(started.mode).toBe('api');
    expect(NestFactory.create).toHaveBeenCalledTimes(1);
    expect(app.listen).toHaveBeenCalledWith(3000, '0.0.0.0');
    expect(NestFactory.createApplicationContext).not.toHaveBeenCalled();
  });

  it('defaults to all (HTTP) when no mode is given', async () => {
    expect((await start([])).mode).toBe('all');
    expect(app.listen).toHaveBeenCalled();
  });
});
