import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOOL_INPUT_SCHEMAS, type FetchLike } from '@jira-bridge/core';
import {
  createStreamableHttpServer,
  type StreamableHttpServer,
} from '../src/index.js';

const ACCEPT_BOTH = 'application/json, text/event-stream';

describe('MCP tool exposure, schema alignment & serialization (Tasks 8.1 ~ 8.2)', () => {
  const servers: StreamableHttpServer[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      await servers.pop()!.stop();
    }
  });

  async function setup(
    fetchMock: FetchLike,
    toolPolicy?: Parameters<typeof createStreamableHttpServer>[0]['toolPolicy'],
  ) {
    const server = createStreamableHttpServer({
      host: '0.0.0.0',
      port: 0,
      auth: { type: 'bearer', tokens: [{ token: 'tok' }] },
      connections: [
        { name: 'dc-a', baseUrl: 'https://jira-a.example.com' },
        { name: 'dc-b', baseUrl: 'https://jira-b.example.com' },
      ],
      toolPolicy,
      fetch: fetchMock,
    });
    await server.start();
    servers.push(server);
    const url = `http://127.0.0.1:${server.getAddress()!.port}/mcp`;

    const init = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        Authorization: 'Bearer tok',
        'X-Jira-PAT': 'pat-a',
        'X-Jira-Connection': 'dc-b',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    const sessionId = init.headers.get('mcp-session-id')!;
    return { url, sessionId };
  }

  it('derives tools/list matching core-contract TOOL_INPUT_SCHEMAS and respects allowlist', async () => {
    const { url, sessionId } = await setup(vi.fn<FetchLike>());

    const listRes = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        Authorization: 'Bearer tok',
        'Mcp-Session-Id': sessionId,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    const tools = (await listRes.json()).result.tools as Array<{
      name: string;
      inputSchema: unknown;
    }>;
    expect(tools).toHaveLength(20);
    expect(Object.keys(TOOL_INPUT_SCHEMAS)).toHaveLength(20);
    for (const t of tools) {
      expect(t.inputSchema).toEqual(TOOL_INPUT_SCHEMAS[t.name]);
    }

    // Allowlist mode
    const restricted = await setup(vi.fn<FetchLike>(), {
      mode: 'allowlist',
      enabledTools: ['jira_get_myself', 'jira_assign_issue'],
    });
    const rList = await fetch(restricted.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        Authorization: 'Bearer tok',
        'Mcp-Session-Id': restricted.sessionId,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    const rTools = (await rList.json()).result.tools as Array<{ name: string }>;
    expect(rTools.map((t) => t.name)).toEqual(['jira_assign_issue', 'jira_get_myself']);
  });

  it('routes to session connection, blocks cross-instance connection param, validates schema, and serializes void results', async () => {
    const seenUrls: string[] = [];
    const fetchMock = vi.fn<FetchLike>(async (u) => {
      seenUrls.push(String(u));
      if (String(u).endsWith('/assignee')) {
        return new Response(null, { status: 204 });
      }
      return new Response(JSON.stringify({ key: 'u1', name: 'alice', displayName: 'Alice' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const { url, sessionId } = await setup(fetchMock);
    const callTool = (id: number, name: string, args: unknown) =>
      fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: ACCEPT_BOTH,
          Authorization: 'Bearer tok',
          'Mcp-Session-Id': sessionId,
          'X-Jira-PAT': 'pat-live',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id,
          method: 'tools/call',
          params: { name, arguments: args },
        }),
      }).then((r) => r.json());

    // 1. No connection arg -> routes to session's dc-b
    const okRes = await callTool(10, 'jira_get_myself', {});
    expect(okRes.result.isError).toBeUndefined();
    expect(JSON.parse(okRes.result.content[0].text).name).toBe('alice');
    expect(seenUrls).toEqual(['https://jira-b.example.com/rest/api/2/myself']);

    // 2. Explicit connection pointing to different baseUrl (dc-a) -> isError: true validation, 0 Jira calls
    const crossRes = await callTool(11, 'jira_get_myself', { connection: 'dc-a' });
    expect(crossRes.result.isError).toBe(true);
    expect(JSON.parse(crossRes.result.content[0].text).code).toBe('validation');
    expect(seenUrls).toHaveLength(1);

    // 3. Special-char projectKey -> isError: true validation, 0 Jira calls
    const badScopeRes = await callTool(12, 'jira_search_issues', {
      scope: { projectKey: 'PROJ" OR 1=1' },
    });
    expect(badScopeRes.result.isError).toBe(true);
    expect(JSON.parse(badScopeRes.result.content[0].text).code).toBe('validation');
    expect(seenUrls).toHaveLength(1);

    // 4. Void tool (jira_assign_issue) -> empty text content block, no isError
    const voidRes = await callTool(13, 'jira_assign_issue', {
      key: 'PROJ-1',
      user: 'alice',
    });
    expect(voidRes.error).toBeUndefined();
    expect(voidRes.result).toEqual({
      content: [{ type: 'text', text: '' }],
    });
    expect(seenUrls).toHaveLength(2);
    expect(seenUrls[1]).toBe('https://jira-b.example.com/rest/api/2/issue/PROJ-1/assignee');
  });

  it('calls the three new version/activity tools and serializes ToolResult per contract', async () => {
    const fetchMock = vi.fn<FetchLike>(async (u, init) => {
      const url = String(u);
      if (url.includes('/project/PROJ/version?')) {
        return new Response(
          JSON.stringify({
            startAt: 0,
            maxResults: 50,
            total: 1,
            isLast: true,
            values: [
              { id: '100', name: 'v1.0', released: false, archived: false, overdue: false },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/relatedIssueCounts')) {
        return new Response(JSON.stringify({ issuesFixedCount: 10, issuesAffectedCount: 12 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/unresolvedIssueCount')) {
        return new Response(JSON.stringify({ count: 3 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/search') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        expect(body.expand).toEqual(['changelog']);
        expect(body.jql).toBe('project = "PROJ" ORDER BY updated DESC');
        return new Response(
          JSON.stringify({
            startAt: 0,
            maxResults: 15,
            total: 1,
            issues: [
              {
                key: 'PROJ-1',
                fields: {
                  summary: 'Demo',
                  created: '2026-01-01T00:00:00.000+0000',
                  updated: '2026-01-02T00:00:00.000+0000',
                  comment: { comments: [] },
                },
                changelog: { histories: [] },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected Jira URL: ${url}`);
    });

    const { url, sessionId } = await setup(fetchMock);
    const callTool = (id: number, name: string, args: unknown) =>
      fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: ACCEPT_BOTH,
          Authorization: 'Bearer tok',
          'Mcp-Session-Id': sessionId,
          'X-Jira-PAT': 'pat-live',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id,
          method: 'tools/call',
          params: { name, arguments: args },
        }),
      }).then((r) => r.json());

    const listRes = await callTool(20, 'jira_list_versions', {
      projectKey: 'PROJ',
      status: 'unreleased',
    });
    expect(listRes.result.isError).toBeUndefined();
    expect(JSON.parse(listRes.result.content[0].text)).toEqual({
      items: [
        { id: '100', name: 'v1.0', released: false, archived: false, overdue: false },
      ],
      total: 1,
      startAt: 0,
      maxResults: 20,
      hasMore: false,
    });

    const countsRes = await callTool(21, 'jira_get_version_counts', { versionId: '100' });
    expect(JSON.parse(countsRes.result.content[0].text)).toEqual({
      issuesFixedCount: 10,
      issuesUnresolvedCount: 3,
      issuesResolvedCount: 7,
      issuesAffectedCount: 12,
    });

    const actRes = await callTool(22, 'jira_get_activity', {
      scope: { projectKey: 'PROJ' },
      maxIssues: 15,
      types: ['created'],
    });
    const act = JSON.parse(actRes.result.content[0].text);
    expect(act.items.map((e: { id: string }) => e.id)).toEqual(['created:PROJ-1']);
    expect(act.nextStartAt).toBe(1);
    expect(act.hasMore).toBe(false);

    const badRes = await callTool(23, 'jira_get_activity', {
      scope: { projectKey: 'PROJ' },
      maxIssues: 31,
    });
    expect(badRes.result.isError).toBe(true);
    expect(JSON.parse(badRes.result.content[0].text).code).toBe('validation');
  });

  it('blocks local filePath attachment uploads in non-loopback server mode while allowing contentBase64', async () => {
    const fetchMock = vi.fn<FetchLike>(async (u) => {
      if (String(u).endsWith('/attachments')) {
        return new Response(
          JSON.stringify([
            {
              id: '501',
              filename: 'remote.txt',
              size: 4,
              mimeType: 'text/plain',
              created: '2026-12-31T10:00:00.000+0800',
              content: '/secure/attachment/501/remote.txt',
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected Jira URL: ${String(u)}`);
    });

    const { url, sessionId } = await setup(fetchMock);
    const callTool = (id: number, name: string, args: unknown) =>
      fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: ACCEPT_BOTH,
          Authorization: 'Bearer tok',
          'Mcp-Session-Id': sessionId,
          'X-Jira-PAT': 'pat-live',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id,
          method: 'tools/call',
          params: { name, arguments: args },
        }),
      }).then((r) => r.json());

    // Non-loopback server mode MUST reject local filePath
    const blocked = await callTool(30, 'jira_issue_attachment', {
      action: 'add',
      key: 'PROJ-1',
      attachments: [{ filePath: '/etc/passwd' }],
    });
    expect(blocked.result.isError).toBe(true);
    expect(JSON.parse(blocked.result.content[0].text).code).toBe('validation');
    expect(fetchMock).not.toHaveBeenCalled();

    // Base64 upload succeeds
    const ok = await callTool(31, 'jira_issue_attachment', {
      action: 'add',
      key: 'PROJ-1',
      attachments: [
        { contentBase64: Buffer.from('test').toString('base64'), filename: 'remote.txt' },
      ],
    });
    expect(ok.result.isError).toBeUndefined();
    expect(JSON.parse(ok.result.content[0].text)).toEqual([
      expect.objectContaining({
        id: '501',
        filename: 'remote.txt',
        content: 'https://jira-b.example.com/secure/attachment/501/remote.txt',
      }),
    ]);
  });
});
