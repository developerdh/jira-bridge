import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HOST,
  DEFAULT_MAX_SESSIONS,
  DEFAULT_SESSION_TTL_MS,
  SessionCapacityError,
  createInMemorySessionStore,
  createMcpConfigStore,
  validateAndNormalizeServerOptions,
} from '../src/index.js';

describe('MCP config, ConfigStore & SessionStore (Tasks 7.1, 7.3, 7.5)', () => {
  it('applies loopback defaults (127.0.0.1, ttlMs=1800000, maxSessions=100)', () => {
    const cfg = validateAndNormalizeServerOptions({
      connections: [{ name: 'primary', url: 'https://jira.example.com/', pat: 'local-pat' }],
    });

    expect(cfg.host).toBe(DEFAULT_HOST);
    expect(cfg.isLoopback).toBe(true);
    expect(cfg.session.ttlMs).toBe(DEFAULT_SESSION_TTL_MS);
    expect(cfg.session.maxSessions).toBe(DEFAULT_MAX_SESSIONS);
    expect(cfg.connections[0].baseUrl).toBe('https://jira.example.com');
    expect(cfg.loopbackPats.get('primary')).toBe('local-pat');
  });

  it('rejects non-integer or out-of-range session.ttlMs and session.maxSessions', () => {
    const base = {
      connections: [{ name: 'c1', baseUrl: 'https://jira.example.com' }],
    };

    expect(() =>
      validateAndNormalizeServerOptions({ ...base, session: { ttlMs: 59_999 } }),
    ).toThrow(/ttlMs/);
    expect(() =>
      validateAndNormalizeServerOptions({ ...base, session: { ttlMs: 86_400_001 } }),
    ).toThrow(/ttlMs/);
    expect(() =>
      validateAndNormalizeServerOptions({ ...base, session: { ttlMs: 100_000.5 } }),
    ).toThrow(/ttlMs/);

    expect(() =>
      validateAndNormalizeServerOptions({ ...base, session: { maxSessions: 0 } }),
    ).toThrow(/maxSessions/);
    expect(() =>
      validateAndNormalizeServerOptions({ ...base, session: { maxSessions: 10_001 } }),
    ).toThrow(/maxSessions/);
    expect(() =>
      validateAndNormalizeServerOptions({ ...base, session: { maxSessions: 1.5 } }),
    ).toThrow(/maxSessions/);
  });

  it('rejects non-loopback startup without bearer auth tokens and strips PAT/authRef in server mode', () => {
    expect(() =>
      validateAndNormalizeServerOptions({
        host: '0.0.0.0',
        connections: [{ name: 'c1', baseUrl: 'https://jira.example.com' }],
      }),
    ).toThrow(/auth/i);

    const cfg = validateAndNormalizeServerOptions({
      host: '0.0.0.0',
      auth: { type: 'bearer', tokens: [{ token: 'mcp-tok-1', label: 'cli' }] },
      connections: [
        {
          name: 'c1',
          baseUrl: 'https://jira.example.com/',
          pat: 'should-be-ignored',
          authRef: 'cred-1',
        },
      ],
    });

    expect(cfg.isLoopback).toBe(false);
    expect(cfg.loopbackPats.size).toBe(0);
    expect(cfg.connections[0].authRef).toBeUndefined();
  });

  it('manages session sliding TTL, expiry cleanup, capacity limit, and never stores PAT', async () => {
    let nowMs = 1_000_000;
    const store = createInMemorySessionStore({
      ttlMs: 60_000,
      maxSessions: 2,
      now: () => nowMs,
    });

    const s1 = await store.create({
      protocolVersion: '2025-06-18',
      connectionName: 'c1',
      baseUrl: 'https://jira-a.example.com/',
    });
    expect(s1.baseUrl).toBe('https://jira-a.example.com');
    expect('pat' in s1).toBe(false);
    expect('token' in s1).toBe(false);

    const s2 = await store.create({
      protocolVersion: '2025-06-18',
      connectionName: 'c2',
      baseUrl: 'https://jira-b.example.com',
    });

    // Full -> throws SessionCapacityError
    await expect(
      store.create({
        protocolVersion: '2025-06-18',
        connectionName: 'c1',
        baseUrl: 'https://jira-a.example.com',
      }),
    ).rejects.toBeInstanceOf(SessionCapacityError);

    // Slide s1 at +40s, leave s2 idle
    nowMs += 40_000;
    const touched1 = await store.get(s1.id);
    expect(touched1?.lastActiveAt).toBe(1_040_000);

    // At +65s total, s2 is expired (>60s idle) while s1 is still active (25s idle)
    nowMs += 25_000;
    expect(await store.get(s2.id)).toBeUndefined();
    expect(await store.get(s1.id)).toBeDefined();

    // Now creating s3 succeeds because expired s2 was cleaned up
    const s3 = await store.create({
      protocolVersion: '2025-06-18',
      connectionName: 'c1',
      baseUrl: 'https://jira-a.example.com',
    });
    expect(s3.id).toBeTruthy();
  });

  it('ConfigStore returns connections[0] as default and resolves connections case-insensitively', async () => {
    const cfg = validateAndNormalizeServerOptions({
      connections: [
        { name: 'Primary', baseUrl: 'https://jira-1.example.com' },
        { name: 'Secondary', baseUrl: 'https://jira-2.example.com' },
      ],
    });
    const store = createMcpConfigStore(cfg.connections);

    expect(await store.getDefaultConnectionName()).toBe('Primary');
    expect((await store.getConnection('primary'))?.baseUrl).toBe('https://jira-1.example.com');
    expect((await store.listConnections()).map((c) => c.name)).toEqual(['Primary', 'Secondary']);
  });
});
