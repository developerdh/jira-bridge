import { describe, expect, it, vi } from 'vitest';
import {
  LIST_BASE_FIELDS,
  createJiraCore,
  escapeJqlLiteral,
  normalizeScope,
  type CoreContext,
  type FetchLike,
} from '../src/index.js';

const DIRECT_CTX: CoreContext = {
  connection: {
    name: 'dc',
    baseUrl: 'https://jira.example.com',
    timeoutMs: 45000,
  },
  credential: { type: 'pat', token: 'pat-123' },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('query scope, JQL safety & dynamic fields cache (Tasks 4.1 ~ 4.3)', () => {
  it('enforces scope mutual exclusion and rejects invalid projectKey without escaping', () => {
    expect(normalizeScope({ projectKey: 'PROJ_1' })).toEqual({
      projectKey: 'PROJ_1',
      jql: 'project = "PROJ_1"',
    });
    expect(escapeJqlLiteral('a"b\\c')).toBe('a\\"b\\\\c');

    for (const bad of [
      {},
      { projectKey: 'PROJ', jql: 'status = Open' },
      { projectKey: 'PROJ" OR 1=1' },
      { projectKey: 'PROJ\\X' },
      { projectKey: 'PROJ 1' },
      { projectKey: '1PROJ' },
      { jql: '' },
      { jql: '   ' },
      { jql: 'a'.repeat(4097) },
      { jql: 'project = PROJ\nAND status = Open' },
    ]) {
      expect(() => normalizeScope(bad as never)).toThrowError();
    }
  });

  it('sends JQL only in POST body, uses 9 lightweight default fields, and computes hasMore', async () => {
    const fetchMock = vi.fn<FetchLike>(async (url, init) => {
      expect(String(url)).toBe('https://jira.example.com/rest/api/2/search');
      expect(String(url)).not.toContain('status');
      const body = JSON.parse(String(init?.body));
      expect(body.jql).toBe('status = "In Progress" AND summary ~ "foo (bar)"');
      expect(body.startAt).toBe(0);
      expect(body.maxResults).toBe(30);
      expect(body.fields).toEqual([...LIST_BASE_FIELDS]);
      expect(body.fields).not.toContain('description');
      expect(body.fields).not.toContain('attachment');

      return jsonResponse({
        startAt: 0,
        maxResults: 30,
        total: 50,
        issues: [
          {
            id: '1',
            key: 'PROJ-1',
            fields: {
              summary: 'One',
              description: 'should not be included by default',
              status: { id: '1', name: 'Open', statusCategory: { key: 'new' } },
              issuetype: { id: '2', name: 'Task' },
              created: '2026-01-01T00:00:00Z',
              updated: '2026-01-02T00:00:00Z',
              labels: [],
            },
          },
        ],
      });
    });

    const core = createJiraCore({ fetch: fetchMock });
    const page = await core.searchIssues(
      { scope: { jql: 'status = "In Progress" AND summary ~ "foo (bar)"' } },
      DIRECT_CTX,
    );
    expect(page.hasMore).toBe(true);
    expect(page.items[0].description).toBeUndefined();
    expect(page.items[0].attachments).toBeUndefined();
    expect(page.items[0].fields).toEqual({});
  });

  it('validates dynamic fields whitelist with 15m TTL cache, single-flight dedup, no invalid-field cache bust, and listFields refresh', async () => {
    let nowMs = 1_000_000;
    let fieldCallCount = 0;
    let searchCallCount = 0;

    const fetchMock = vi.fn<FetchLike>(async (url, init) => {
      const u = String(url);
      if (u.endsWith('/field')) {
        fieldCallCount++;
        await new Promise((r) => setTimeout(r, 15));
        return jsonResponse([
          {
            id: 'customfield_10020',
            name: 'Team',
            custom: true,
            schema: { type: 'string' },
          },
        ]);
      }
      if (u.endsWith('/search')) {
        searchCallCount++;
        const body = JSON.parse(String(init?.body));
        expect(body.fields).toContain('summary');
        expect(body.fields).toContain('customfield_10020');
        return jsonResponse({
          startAt: 0,
          maxResults: 30,
          total: 1,
          issues: [
            {
              id: '1',
              key: 'PROJ-2',
              fields: {
                summary: 'With custom',
                status: { id: '1', name: 'Open', statusCategory: { key: 'new' } },
                issuetype: { id: '2', name: 'Task' },
                created: '2026-01-01T00:00:00Z',
                updated: '2026-01-02T00:00:00Z',
                labels: [],
                customfield_10020: 'Platform',
              },
            },
          ],
        });
      }
      throw new Error(`Unexpected URL: ${u}`);
    });

    const core = createJiraCore({
      fetch: fetchMock,
      fieldCacheTtlMs: 15 * 60 * 1000,
      now: () => nowMs,
    });

    // Concurrent single-flight on cold cache -> only 1 GET /field
    const [p1, p2] = await Promise.all([
      core.searchIssues(
        { scope: { projectKey: 'PROJ' }, fields: ['customfield_10020'] },
        DIRECT_CTX,
      ),
      core.searchIssues(
        { scope: { projectKey: 'PROJ' }, fields: ['customfield_10020'] },
        DIRECT_CTX,
      ),
    ]);
    expect(fieldCallCount).toBe(1);
    expect(searchCallCount).toBe(2);
    expect(p1.items[0].fields.customfield_10020).toEqual({
      id: 'customfield_10020',
      name: 'Team',
      custom: true,
      schemaType: 'string',
      value: 'Platform',
    });
    expect(p2.items[0].fields.customfield_10020.value).toBe('Platform');

    // Invalid field on warm cache MUST NOT re-fetch GET /field or POST /search
    await expect(
      core.searchIssues(
        { scope: { projectKey: 'PROJ' }, fields: ['nonexistent_field'] },
        DIRECT_CTX,
      ),
    ).rejects.toMatchObject({ code: 'validation' });
    expect(fieldCallCount).toBe(1);
    expect(searchCallCount).toBe(2);

    // Explicit listFields refreshes cache
    await core.listFields(DIRECT_CTX);
    expect(fieldCallCount).toBe(2);

    // Advance past 15m TTL -> triggers re-fetch
    nowMs += 15 * 60 * 1000 + 1;
    await core.searchIssues(
      { scope: { projectKey: 'PROJ' }, fields: ['customfield_10020'] },
      DIRECT_CTX,
    );
    expect(fieldCallCount).toBe(3);
  });

  it('caps search timeout at min(30000, connection.timeoutMs)', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn<FetchLike>(async (_url, init) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      });

      const core = createJiraCore({ fetch: fetchMock });
      const promise = core.searchIssues(
        { scope: { projectKey: 'PROJ' } },
        {
          connection: { name: 'slow', baseUrl: 'https://jira.example.com', timeoutMs: 60000 },
          credential: { type: 'pat', token: 'pat' },
        },
      );
      const assertion = expect(promise).rejects.toMatchObject({ code: 'network' });
      await vi.advanceTimersByTimeAsync(30001);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});
