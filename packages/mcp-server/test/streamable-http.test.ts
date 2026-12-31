import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FetchLike } from '@jira-bridge/core';
import {
  createStreamableHttpServer,
  type StreamableHttpServer,
} from '../src/index.js';

const ACCEPT_BOTH = 'application/json, text/event-stream';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Streamable HTTP transport, sessions & two-layer auth (Tasks 7.2 ~ 7.4)', () => {
  const servers: StreamableHttpServer[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop()!;
      await s.stop();
    }
  });

  async function startServer(
    opts: Parameters<typeof createStreamableHttpServer>[0],
  ): Promise<{ server: StreamableHttpServer; url: string }> {
    const server = createStreamableHttpServer(opts);
    await server.start();
    servers.push(server);
    const addr = server.getAddress()!;
    return { server, url: `http://127.0.0.1:${addr.port}/mcp` };
  }

  it('enforces GET 405, 415, 413, invalid JSON -32700, Batch -32600, protocol version, 202, 404 & DELETE', async () => {
    const { url } = await startServer({
      host: '127.0.0.1',
      port: 0,
      maxBodyBytes: 2048,
      connections: [{ name: 'dc', baseUrl: 'https://jira.example.com', pat: 'local-pat' }],
    });

    // GET -> fixed 405
    const getRes = await fetch(url, { method: 'GET' });
    expect(getRes.status).toBe(405);

    // Non-JSON content-type -> 415
    const ctRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', Accept: ACCEPT_BOTH },
      body: '{}',
    });
    expect(ctRes.status).toBe(415);

    // Oversized body -> 413
    const bigRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: ACCEPT_BOTH },
      body: 'x'.repeat(3000),
    });
    expect(bigRes.status).toBe(413);

    // Invalid JSON -> 400 + -32700
    const badJsonRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: ACCEPT_BOTH },
      body: '{bad json',
    });
    expect(badJsonRes.status).toBe(400);
    expect((await badJsonRes.json()).error.code).toBe(-32700);

    // Batch array -> 400 + -32600
    const batchRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: ACCEPT_BOTH },
      body: JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'ping' }]),
    });
    expect(batchRes.status).toBe(400);
    expect((await batchRes.json()).error.code).toBe(-32600);

    // Unsupported MCP-Protocol-Version -> 400
    const badProtoRes = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        'MCP-Protocol-Version': '1999-01-01',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    expect(badProtoRes.status).toBe(400);

    // Valid initialize -> 200 + Mcp-Session-Id
    const initRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: ACCEPT_BOTH },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18' },
      }),
    });
    expect(initRes.status).toBe(200);
    const sessionId = initRes.headers.get('mcp-session-id');
    expect(sessionId).toBeTruthy();

    // Missing MCP-Protocol-Version header defaults to 2025-03-26; notification -> 202
    const notifRes = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        'Mcp-Session-Id': sessionId!,
      },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    });
    expect(notifRes.status).toBe(202);

    // Invalid session -> 404
    const staleRes = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        'Mcp-Session-Id': 'non-existent-session',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' }),
    });
    expect(staleRes.status).toBe(404);

    // DELETE terminates session -> 204, subsequent call -> 404
    const delRes = await fetch(url, {
      method: 'DELETE',
      headers: { 'Mcp-Session-Id': sessionId! },
    });
    expect(delRes.status).toBe(204);

    const afterDelRes = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        'Mcp-Session-Id': sessionId!,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'ping' }),
    });
    expect(afterDelRes.status).toBe(404);
  });

  it('returns 503 + -32000 when maxSessions is reached without disturbing existing sessions', async () => {
    let nowMs = 1_000_000;
    const { url } = await startServer({
      host: '127.0.0.1',
      port: 0,
      session: { ttlMs: 60_000, maxSessions: 2 },
      now: () => nowMs,
      connections: [{ name: 'dc', baseUrl: 'https://jira.example.com', pat: 'local-pat' }],
    });

    const init = () =>
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: ACCEPT_BOTH },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
      });

    const r1 = await init();
    const s1 = r1.headers.get('mcp-session-id')!;
    const r2 = await init();
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);

    // 3rd session rejected with 503 + -32000 and no Mcp-Session-Id
    const r3 = await init();
    expect(r3.status).toBe(503);
    expect(r3.headers.get('mcp-session-id')).toBeNull();
    expect((await r3.json()).error.code).toBe(-32000);

    // Existing session s1 still works
    const ping1 = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: ACCEPT_BOTH, 'Mcp-Session-Id': s1 },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' }),
    });
    expect(ping1.status).toBe(200);

    // Advance past TTL so both expire -> new init succeeds
    nowMs += 65_000;
    const r4 = await init();
    expect(r4.status).toBe(200);
    expect(r4.headers.get('mcp-session-id')).toBeTruthy();
  });

  it('enforces loopback Authorization rule and ignores client X-Jira-PAT in loopback mode', async () => {
    const seenAuths: string[] = [];
    const fetchMock = vi.fn<FetchLike>(async (_u, init) => {
      seenAuths.push((init?.headers as Record<string, string>).Authorization);
      return jsonResponse({ key: 'u1', name: 'localuser', displayName: 'Local User' });
    });

    const { url } = await startServer({
      host: '127.0.0.1',
      port: 0,
      connections: [{ name: 'dc', baseUrl: 'https://jira.example.com', pat: 'server-loopback-pat' }],
      fetch: fetchMock,
    });

    // Loopback with invalid Authorization (even when auth.tokens is empty) -> 401
    const badAuth = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        Authorization: 'Bearer wrong-token',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    expect(badAuth.status).toBe(401);

    // Loopback without Authorization -> allowed; client X-Jira-PAT is ignored
    const initRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: ACCEPT_BOTH },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    const sid = initRes.headers.get('mcp-session-id')!;

    const callRes = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        'Mcp-Session-Id': sid,
        'X-Jira-PAT': 'client-pat-must-be-ignored',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'jira_get_myself', arguments: {} },
      }),
    });
    expect(callRes.status).toBe(200);
    expect(seenAuths).toEqual(['Bearer server-loopback-pat']);
  });

  it('enforces server-mode two-layer auth, CORS/Origin, X-Jira-PAT exemptions, per-request PAT rotation, and X-Jira-Connection lock', async () => {
    const jiraCalls: Array<{ url: string; auth: string }> = [];
    const fetchMock = vi.fn<FetchLike>(async (u, init) => {
      jiraCalls.push({
        url: String(u),
        auth: (init?.headers as Record<string, string>).Authorization,
      });
      return jsonResponse({ key: 'u1', name: 'alice', displayName: 'Alice' });
    });

    const { url } = await startServer({
      host: '0.0.0.0',
      port: 0,
      auth: {
        type: 'bearer',
        tokens: [{ token: 'mcp-secret-token', label: 'prod-client' }],
        allowedOrigins: ['https://app.example.com'],
      },
      connections: [
        { name: 'dc-a', baseUrl: 'https://jira-a.example.com', pat: 'ignored-in-server-mode' },
        { name: 'dc-b', baseUrl: 'https://jira-b.example.com' },
      ],
      fetch: fetchMock,
    });

    // 1. Unauthorized Origin -> 403
    const badOrigin = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        Origin: 'https://evil.example.com',
        Authorization: 'Bearer mcp-secret-token',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    expect(badOrigin.status).toBe(403);

    // 2. Allowed Origin OPTIONS preflight -> 204 + Access-Control-Expose-Headers: Mcp-Session-Id
    const preflight = await fetch(url, {
      method: 'OPTIONS',
      headers: { Origin: 'https://app.example.com' },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('https://app.example.com');
    expect(preflight.headers.get('access-control-expose-headers')).toBe('Mcp-Session-Id');

    // 3. Missing Authorization -> 401
    const noAuth = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: ACCEPT_BOTH },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    expect(noAuth.status).toBe(401);

    // 4. Server-mode initialize missing X-Jira-PAT -> 400 + -32602
    const noPatInit = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        Authorization: 'Bearer mcp-secret-token',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    expect(noPatInit.status).toBe(400);
    expect((await noPatInit.json()).error.code).toBe(-32602);
    expect(noPatInit.headers.get('mcp-session-id')).toBeNull();

    // 5. Server-mode initialize with invalid X-Jira-Connection -> 400 + -32602
    const badConnInit = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        Authorization: 'Bearer mcp-secret-token',
        'X-Jira-PAT': 'pat-1',
        'X-Jira-Connection': 'does-not-exist',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    expect(badConnInit.status).toBe(400);
    expect((await badConnInit.json()).error.code).toBe(-32602);

    // 6. Native client (no Origin) initialize without X-Jira-Connection -> defaults to connections[0] (dc-a)
    const initA = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        Authorization: 'Bearer mcp-secret-token',
        'X-Jira-PAT': 'pat-init-only',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    expect(initA.status).toBe(200);
    const sidA = initA.headers.get('mcp-session-id')!;

    // 7. Second client initialized against dc-b -> multi-client isolation
    const initB = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        Authorization: 'Bearer mcp-secret-token',
        'X-Jira-PAT': 'pat-b',
        'X-Jira-Connection': 'dc-b',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    expect(initB.status).toBe(200);
    const sidB = initB.headers.get('mcp-session-id')!;

    // 8. tools/list, ping, notifications/initialized exempt from X-Jira-PAT
    const listRes = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        Authorization: 'Bearer mcp-secret-token',
        'Mcp-Session-Id': sidA,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    expect(listRes.status).toBe(200);
    expect((await listRes.json()).result.tools).toHaveLength(20);

    // 9. tools/call missing X-Jira-PAT -> 400 + -32602, no Jira call
    const callNoPat = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        Authorization: 'Bearer mcp-secret-token',
        'Mcp-Session-Id': sidA,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'jira_get_myself', arguments: {} },
      }),
    });
    expect(callNoPat.status).toBe(400);
    expect((await callNoPat.json()).error.code).toBe(-32602);
    expect(jiraCalls).toHaveLength(0);

    // 10. Per-request PAT rotation + post-init X-Jira-Connection ignored (stays dc-a)
    const callA1 = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        Authorization: 'Bearer mcp-secret-token',
        'Mcp-Session-Id': sidA,
        'X-Jira-PAT': 'pat-rotated-1',
        'X-Jira-Connection': 'dc-b', // must be ignored post-init
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'jira_get_myself', arguments: {} },
      }),
    });
    expect(callA1.status).toBe(200);

    const callA2 = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        Authorization: 'Bearer mcp-secret-token',
        'Mcp-Session-Id': sidA,
        'X-Jira-PAT': 'pat-rotated-2',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'jira_get_myself', arguments: {} },
      }),
    });
    expect(callA2.status).toBe(200);

    const callB = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: ACCEPT_BOTH,
        Authorization: 'Bearer mcp-secret-token',
        'Mcp-Session-Id': sidB,
        'X-Jira-PAT': 'pat-user-b',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'jira_get_myself', arguments: {} },
      }),
    });
    expect(callB.status).toBe(200);

    expect(jiraCalls).toEqual([
      { url: 'https://jira-a.example.com/rest/api/2/myself', auth: 'Bearer pat-rotated-1' },
      { url: 'https://jira-a.example.com/rest/api/2/myself', auth: 'Bearer pat-rotated-2' },
      { url: 'https://jira-b.example.com/rest/api/2/myself', auth: 'Bearer pat-user-b' },
    ]);

    // 11. DELETE exempt from X-Jira-PAT
    const delA = await fetch(url, {
      method: 'DELETE',
      headers: {
        Authorization: 'Bearer mcp-secret-token',
        'Mcp-Session-Id': sidA,
      },
    });
    expect(delA.status).toBe(204);
  });
});
