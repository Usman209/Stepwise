import { JwtService } from '@nestjs/jwt';
import { clientIp, userOrIpTracker } from './throttle-tracker';

const SECRET = 'a'.repeat(32);
const BFF = 'b'.repeat(40);

describe('clientIp', () => {
  it('trusts x-client-ip only with the shared BFF secret', () => {
    const headers = { 'x-client-ip': '203.0.113.7', 'x-bff-secret': BFF };
    expect(clientIp({ ip: '10.0.0.2', headers }, BFF)).toBe('203.0.113.7');
    expect(
      clientIp({ ip: '10.0.0.2', headers: { ...headers, 'x-bff-secret': 'x'.repeat(40) } }, BFF),
    ).toBe('10.0.0.2');
    expect(clientIp({ ip: '10.0.0.2', headers: { 'x-client-ip': '203.0.113.7' } }, BFF)).toBe(
      '10.0.0.2',
    );
    expect(clientIp({ ip: '10.0.0.2', headers }, undefined)).toBe('10.0.0.2');
    expect(
      clientIp({ ip: '10.0.0.2', headers: { ...headers, 'x-client-ip': 'not-an-ip' } }, BFF),
    ).toBe('10.0.0.2');
  });
});

describe('userOrIpTracker', () => {
  const track = userOrIpTracker(SECRET, BFF);
  const ctx = {} as never;

  it('uses the user id for a valid token, and ignores forged ones', async () => {
    const good = new JwtService({ secret: SECRET }).sign({ sub: 'u1' });
    const forged = new JwtService({ secret: 'z'.repeat(32) }).sign({ sub: 'u2' });
    expect(await track({ ip: '1.1.1.1', headers: { authorization: `Bearer ${good}` } }, ctx)).toBe(
      'u:u1',
    );
    expect(
      await track({ ip: '1.1.1.1', headers: { authorization: `Bearer ${forged}` } }, ctx),
    ).toBe('ip:1.1.1.1');
  });

  it('keys sign-in by IP + hashed email, never the raw address', async () => {
    const a = await track({ ip: '1.1.1.1', headers: {}, body: { email: 'Ali@Example.com ' } }, ctx);
    const b = await track({ ip: '1.1.1.1', headers: {}, body: { email: 'ali@example.com' } }, ctx);
    expect(a).toBe(b);
    expect(a).not.toContain('ali');
  });
});
