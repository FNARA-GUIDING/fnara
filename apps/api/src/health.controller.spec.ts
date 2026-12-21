import { HealthController } from './health.controller.js';
import { loadEnv } from './env.js';

describe('HealthController', () => {
  it('reports ok', () => {
    expect(new HealthController().check()).toEqual({ status: 'ok' });
  });
});

describe('loadEnv', () => {
  it('applies defaults', () => {
    expect(loadEnv({}).API_PORT).toBe(3000);
  });

  it('rejects a bad port', () => {
    expect(() => loadEnv({ API_PORT: 'abc' })).toThrow(/Invalid environment/);
  });
});
