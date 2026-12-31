import { describe, expect, it, vi } from 'vitest';
import {
  createJiraCore,
  type ConfigStore,
  type CredentialsProvider,
  type FetchLike,
  type JiraConnectionConfig,
} from '../src/index.js';

const CONN_A: JiraConnectionConfig = {
  name: 'conn-a',
  baseUrl: 'https://jira-a.example.com/',
  timeoutMs: 10000,
};

const CONN_B: JiraConnectionConfig = {
  name: 'conn-b',
  baseUrl: 'https://jira-b.example.com',
  timeoutMs: 10000,
};

function makeConfigStore(defaultName?: string): ConfigStore {
  const map = new Map([
    ['conn-a', CONN_A],
    ['conn-b', CONN_B],
  ]);
  return {
    getConnection: async (name) => map.get(name),
    listConnections: async () => [CONN_A, CONN_B],
    getDefaultConnectionName: async () => defaultName,
  };
}

describe('ports, context priority, degradation & boundBaseUrl (Tasks 3.1 ~ 3.4)', () => {
  it('constructs with empty ports without throwing and still registers all 17 tools', async () => {
    const core = createJiraCore();
    expect(core.tools.list()).toHaveLength(20);

    const res = await core.tools.get('jira_get_myself')!.execute({});
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'capability_unavailable' }),
    });
  });

  it('returns capability_unavailable when credentials port is missing while tools/list stays 17', async () => {
    const core = createJiraCore({ config: makeConfigStore('conn-a') });
    expect(core.tools.list()).toHaveLength(20);

    const res = await core.tools.get('jira_list_projects')!.execute({});
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('capability_unavailable');
    }
  });

  it('silently skips logging when logger port is omitted and passes requestScope opaquely', async () => {
    const resolveMock = vi.fn<CredentialsProvider['resolve']>(async (_name, scope) => {
      expect(scope).toEqual({ opaqueKey: 'abc-123' });
      return { type: 'pat', token: 'pat-from-provider' };
    });

    const fetchMock = vi.fn<FetchLike>(async () =>
      new Response(JSON.stringify({ key: 'u1', name: 'alice', displayName: 'Alice' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const core = createJiraCore({
      config: makeConfigStore('conn-a'),
      credentials: { resolve: resolveMock },
      fetch: fetchMock,
    });

    const me = await core.getMyself({ requestScope: { opaqueKey: 'abc-123' } });
    expect(me.name).toBe('alice');
    expect(resolveMock).toHaveBeenCalledWith('conn-a', { opaqueKey: 'abc-123' });
  });

  it('prefers direct CoreContext.credential over CredentialsProvider', async () => {
    const resolveMock = vi.fn<CredentialsProvider['resolve']>();
    const fetchMock = vi.fn<FetchLike>(async (_url, init) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe('Bearer direct-pat');
      return new Response(JSON.stringify({ key: 'u1', name: 'direct', displayName: 'Direct' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const core = createJiraCore({
      credentials: { resolve: resolveMock },
      fetch: fetchMock,
    });

    const me = await core.getMyself({
      connection: CONN_A,
      credential: { type: 'pat', token: 'direct-pat' },
    });
    expect(me.name).toBe('direct');
    expect(resolveMock).not.toHaveBeenCalled();
  });

  it('resolves connection priority: tool param > CoreContext.connectionName > defaultConnection', async () => {
    const seenUrls: string[] = [];
    const fetchMock = vi.fn<FetchLike>(async (url) => {
      seenUrls.push(String(url));
      return new Response(JSON.stringify({ key: 'u1', name: 'alice', displayName: 'Alice' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const core = createJiraCore({
      config: makeConfigStore('conn-a'),
      credentials: { resolve: async () => ({ type: 'pat', token: 'pat' }) },
      fetch: fetchMock,
    });

    const tool = core.tools.get('jira_get_myself')!;
    // 1. defaultConnection -> conn-a
    await tool.execute({});
    // 2. CoreContext.connectionName -> conn-b
    await tool.execute({}, { connectionName: 'conn-b' });
    // 3. tool param connection -> conn-a overrides CoreContext.connectionName conn-b
    await tool.execute({ connection: 'conn-a' }, { connectionName: 'conn-b' });

    expect(seenUrls).toEqual([
      'https://jira-a.example.com/rest/api/2/myself',
      'https://jira-b.example.com/rest/api/2/myself',
      'https://jira-a.example.com/rest/api/2/myself',
    ]);
  });

  it('rejects mismatched credential.boundBaseUrl with validation and sends 0 HTTP requests', async () => {
    const fetchMock = vi.fn<FetchLike>();
    const core = createJiraCore({
      config: makeConfigStore('conn-a'),
      fetch: fetchMock,
    });

    const res = await core.tools.get('jira_get_myself')!.execute(
      { connection: 'conn-b' },
      {
        connectionName: 'conn-a',
        credential: {
          type: 'pat',
          token: 'session-pat',
          boundBaseUrl: 'https://jira-a.example.com/',
        },
      },
    );

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('validation');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
