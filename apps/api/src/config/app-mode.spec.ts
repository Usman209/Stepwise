import { modeFromArgv, shouldRunWorkers } from './app-mode';

describe('app mode', () => {
  it('reads --mode from the command line', () => {
    expect(modeFromArgv(['--mode=worker'])).toBe('worker');
    expect(modeFromArgv(['--foo', '--mode', 'api'])).toBe('api');
    expect(modeFromArgv([])).toBeUndefined();
    expect(() => modeFromArgv(['--mode=both'])).toThrow('Unknown --mode');
  });

  it('never runs workers in api mode, always in worker mode', () => {
    expect(shouldRunWorkers('api', 'true')).toBe(false);
    expect(shouldRunWorkers('api', 'false')).toBe(false);
    expect(shouldRunWorkers('worker', 'false')).toBe(true);
    expect(shouldRunWorkers('worker', 'true')).toBe(true);
    expect(shouldRunWorkers('all', 'true')).toBe(true);
    expect(shouldRunWorkers('all', 'false')).toBe(false);
  });
});
