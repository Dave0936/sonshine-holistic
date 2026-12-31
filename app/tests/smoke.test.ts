import { describe, expect, it } from 'vitest';
import { browser, testEnv } from './helpers/app';

describe('smoke', () => {
  it('seeds the demo and serves a guest snapshot', async () => {
    const env = testEnv();
    const b = browser(env);
    const s = await b.snap();
    expect(s.me).toBeNull();
    expect(s.db.classes.length).toBeGreaterThan(5);
    expect(s.db.sessions.length).toBeGreaterThan(50);
    expect(s.db.bookings).toEqual([]);
    expect(s.db.profiles).toEqual([]);
    expect(typeof s.db.classes[0].pass).toBe('boolean');
  });
});
