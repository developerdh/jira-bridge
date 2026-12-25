import { describe, expect, it, vi } from 'vitest';
import {
  createJiraCore,
  type CoreContext,
  type FetchLike,
  type Logger,
} from '../src/index.js';

const DIRECT_CTX: CoreContext = {
  connection: {
    name: 'dc',
    baseUrl: 'https://jira.example.com',
    timeoutMs: 15000,
  },
  credential: { type: 'pat', token: 'pat-secret' },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('services, transitions local validation, assign & createIssue (Tasks 5.1 ~ 5.4)', () => {
  it('paginates getComments up to 200 hard limit and logs warn when truncated', async () => {
    const warnMock = vi.fn();
    const logger: Logger = { debug() {}, info() {}, warn: warnMock, error() {} };

    const fetchMock = vi.fn<FetchLike>(async (url) => {
      const u = new URL(String(url));
      const startAt = Number(u.searchParams.get('startAt') ?? '0');
      const maxResults = Number(u.searchParams.get('maxResults') ?? '100');
      const batch = Array.from({ length: maxResults }, (_, i) => ({
        id: String(startAt + i + 1),
        body: `comment ${startAt + i + 1}`,
        created: '2026-01-01T00:00:00Z',
        updated: '2026-01-01T00:00:00Z',
      }));
      return jsonResponse({ startAt, maxResults, total: 250, comments: batch });
    });

    const core = createJiraCore({ fetch: fetchMock, logger });
    const comments = await core.getComments('PROJ-1', DIRECT_CTX);
    expect(comments).toHaveLength(200);
    expect(comments[0].id).toBe('1');
    expect(comments[199].id).toBe('200');
    expect(warnMock).toHaveBeenCalledTimes(1);
  });

  it('validates addComment body (1..32767, non-whitespace) without pre-querying', async () => {
    const fetchMock = vi.fn<FetchLike>(async (url, init) => {
      expect(String(url)).toBe('https://jira.example.com/rest/api/2/issue/PROJ-1/comment');
      expect(init?.method).toBe('POST');
      return jsonResponse({
        id: 'c-99',
        body: 'Hello Jira',
        created: '2026-01-01T00:00:00Z',
        updated: '2026-01-01T00:00:00Z',
      });
    });

    const core = createJiraCore({ fetch: fetchMock });

    await expect(core.addComment('PROJ-1', '   \t\n ', DIRECT_CTX)).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(core.addComment('PROJ-1', 'x'.repeat(32768), DIRECT_CTX)).rejects.toMatchObject({
      code: 'validation',
    });
    expect(fetchMock).not.toHaveBeenCalled();

    const created = await core.addComment('PROJ-1', 'Hello Jira', DIRECT_CTX);
    expect(created.id).toBe('c-99');
    expect(created.bodyFormat).toBe('wiki');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('validates transitions locally before POST /transitions and handles all edge cases', async () => {
    let postCount = 0;
    const postedBodies: Array<Record<string, unknown>> = [];
    const transitionsPayload = {
      transitions: [
        {
          id: '31',
          name: 'Resolve',
          hasScreen: true,
          to: { id: '5', name: 'Resolved', statusCategory: { key: 'done' } },
          fields: {
            resolution: {
              name: 'Resolution',
              required: true,
              hasDefaultValue: false,
              schema: { type: 'resolution', system: 'resolution' },
              allowedValues: [
                { id: '1', name: 'Fixed' },
                { id: '2', name: 'WontFix' },
              ],
            },
            priority: {
              name: 'Priority',
              required: true,
              hasDefaultValue: true,
              schema: { type: 'priority', system: 'priority' },
              allowedValues: [{ id: '10', name: 'High' }],
            },
            fixVersions: {
              name: 'Fix Version/s',
              required: false,
              schema: { type: 'array', items: 'version', system: 'fixVersions' },
              allowedValues: [{ id: '100', name: 'v1.0' }],
            },
            customfield_bad: {
              name: 'Unsupported Widget',
              required: false,
              schema: { type: 'timetracking' },
            },
          },
        },
      ],
    };

    const fetchMock = vi.fn<FetchLike>(async (url, init) => {
      if (init?.method === 'GET' && String(url).includes('/transitions?expand=transitions.fields')) {
        return jsonResponse(transitionsPayload);
      }
      if (init?.method === 'POST' && String(url).endsWith('/transitions')) {
        postCount++;
        postedBodies.push(JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>);
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected call: ${init?.method} ${url}`);
    });

    const core = createJiraCore({ fetch: fetchMock });

    // 1. Invalid transitionId -> validation, no POST
    await expect(core.transitionIssue('PROJ-1', '999', undefined, DIRECT_CTX)).rejects.toMatchObject({
      code: 'validation',
    });
    expect(postCount).toBe(0);

    // 2. Unknown field not in screenFields -> validation, no POST
    await expect(
      core.transitionIssue(
        'PROJ-1',
        '31',
        { resolution: { name: 'Fixed' }, unknown_field: 'x' },
        DIRECT_CTX,
      ),
    ).rejects.toMatchObject({ code: 'validation' });
    expect(postCount).toBe(0);

    // 3. Missing required field without default -> self-describing validation, no POST
    await expect(core.transitionIssue('PROJ-1', '31', {}, DIRECT_CTX)).rejects.toMatchObject({
      code: 'validation',
      detail: expect.objectContaining({
        missingRequiredFields: ['resolution'],
      }),
    });
    expect(postCount).toBe(0);

    // 4. Unsupported field type -> validation, no POST
    await expect(
      core.transitionIssue(
        'PROJ-1',
        '31',
        { resolution: { name: 'Fixed' }, customfield_bad: '1h' },
        DIRECT_CTX,
      ),
    ).rejects.toMatchObject({ code: 'validation' });
    expect(postCount).toBe(0);

    // 5. hasDefaultValue: true explicitly passed with invalid allowedValue -> validation, no POST
    await expect(
      core.transitionIssue(
        'PROJ-1',
        '31',
        { resolution: { name: 'Fixed' }, priority: { name: 'Low' } },
        DIRECT_CTX,
      ),
    ).rejects.toMatchObject({ code: 'validation' });
    expect(postCount).toBe(0);

    // 6. Valid transition: hasDefaultValue omitted (exempt), resolution matched by bare string, array version matched by object
    await core.transitionIssue(
      'PROJ-1',
      '31',
      { resolution: 'Fixed', fixVersions: [{ id: '100' }] },
      DIRECT_CTX,
    );
    expect(postCount).toBe(1);
    expect(postedBodies[0]).toEqual({
      transition: { id: '31' },
      fields: { resolution: 'Fixed', fixVersions: [{ id: '100' }] },
    });

    // 7. Invalid transition comment (whitespace or >32767) -> validation before any Jira request
    const callsBeforeBadComment = fetchMock.mock.calls.length;
    await expect(
      core.transitionIssue('PROJ-1', '31', { resolution: 'Fixed' }, DIRECT_CTX, '   \n\t '),
    ).rejects.toMatchObject({ code: 'validation' });
    await expect(
      core.transitionIssue('PROJ-1', '31', { resolution: 'Fixed' }, DIRECT_CTX, 'x'.repeat(32768)),
    ).rejects.toMatchObject({ code: 'validation' });
    expect(fetchMock.mock.calls.length).toBe(callsBeforeBadComment);

    // 8. Valid transition with atomic comment via tool execute -> sends update.comment
    const toolRes = await core.tools.get('jira_transition_issue')!.execute(
      {
        key: 'PROJ-1',
        transitionId: '31',
        fields: { resolution: { name: 'Fixed' } },
        comment: '已完成验证，准予关闭',
      },
      DIRECT_CTX,
    );
    expect(toolRes).toEqual({ ok: true, value: undefined });
    expect(postCount).toBe(2);
    expect(postedBodies[1]).toEqual({
      transition: { id: '31' },
      fields: { resolution: { name: 'Fixed' } },
      update: {
        comment: [{ add: { body: '已完成验证，准予关闭' } }],
      },
    });
  });

  it('falls back to POST /comment when transitioning with comment on a screenless transition (hasScreen: false)', async () => {
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    const fetchMock = vi.fn<FetchLike>(async (url, init) => {
      const u = new URL(String(url));
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, path: u.pathname, body });

      if (method === 'GET' && u.pathname.endsWith('/transitions')) {
        return jsonResponse({
          transitions: [
            {
              id: '21',
              name: 'Start Progress',
              hasScreen: false,
              to: { id: '3', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
              fields: {},
            },
          ],
        });
      }
      if (method === 'POST' && u.pathname.endsWith('/transitions')) {
        return new Response(null, { status: 204 });
      }
      if (method === 'POST' && u.pathname.endsWith('/comment')) {
        return jsonResponse({
          id: 'c-200',
          body: '无弹窗流转备注',
          created: '2026-01-01T00:00:00Z',
          updated: '2026-01-01T00:00:00Z',
        });
      }
      throw new Error(`Unexpected call: ${method} ${u.pathname}`);
    });

    const core = createJiraCore({ fetch: fetchMock });
    const res = await core.tools.get('jira_transition_issue')!.execute(
      { key: 'PROJ-1', transitionId: '21', comment: '无弹窗流转备注' },
      DIRECT_CTX,
    );
    expect(res).toEqual({ ok: true, value: undefined });
    expect(calls).toEqual([
      { method: 'GET', path: '/rest/api/2/issue/PROJ-1/transitions', body: undefined },
      {
        method: 'POST',
        path: '/rest/api/2/issue/PROJ-1/transitions',
        body: { transition: { id: '21' } },
      },
      {
        method: 'POST',
        path: '/rest/api/2/issue/PROJ-1/comment',
        body: { body: '无弹窗流转备注' },
      },
    ]);
  });

  it('normalizes Jira workflow validator 400 with raw error details', async () => {
    const fetchMock = vi.fn<FetchLike>(async (url, init) => {
      if (init?.method === 'GET') {
        return jsonResponse({
          transitions: [
            {
              id: '11',
              name: 'Start',
              hasScreen: false,
              to: { id: '3', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
              fields: {},
            },
          ],
        });
      }
      return jsonResponse(
        { errorMessages: ['Validator failed: missing approval'], errors: {} },
        400,
      );
    });

    const core = createJiraCore({ fetch: fetchMock });
    await expect(core.transitionIssue('PROJ-1', '11', undefined, DIRECT_CTX)).rejects.toMatchObject({
      code: 'validation',
      detail: expect.objectContaining({
        status: 400,
        jiraErrors: { errorMessages: ['Validator failed: missing approval'], errors: {} },
      }),
    });
  });

  it('handles assignIssue mutual exclusion, whitespace rejection, toCurrentUser, and searchUsers bounds', async () => {
    const assignedNames: string[] = [];
    const fetchMock = vi.fn<FetchLike>(async (url, init) => {
      const u = String(url);
      if (u.endsWith('/myself')) {
        return jsonResponse({ key: 'u-me', name: 'current_dev', displayName: 'Current Dev' });
      }
      if (u.endsWith('/assignee')) {
        const body = JSON.parse(String(init?.body));
        assignedNames.push(body.name);
        return new Response(null, { status: 204 });
      }
      if (u.includes('/user/search?')) {
        expect(u).toContain('username=al');
        expect(u).toContain('maxResults=20');
        return jsonResponse([{ key: 'u-1', name: 'alice', displayName: 'Alice' }]);
      }
      throw new Error(`Unexpected URL: ${u}`);
    });

    const core = createJiraCore({ fetch: fetchMock });

    await expect(core.assignIssue('PROJ-1', {}, DIRECT_CTX)).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(
      core.assignIssue('PROJ-1', { user: 'alice', toCurrentUser: true }, DIRECT_CTX),
    ).rejects.toMatchObject({ code: 'validation' });
    await expect(core.assignIssue('PROJ-1', { user: '   ' }, DIRECT_CTX)).rejects.toMatchObject({
      code: 'validation',
    });

    await core.assignIssue('PROJ-1', { user: 'alice' }, DIRECT_CTX);
    await core.assignIssue('PROJ-1', { toCurrentUser: true }, DIRECT_CTX);
    expect(assignedNames).toEqual(['alice', 'current_dev']);

    await expect(core.searchUsers('a', undefined, DIRECT_CTX)).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(core.searchUsers('al', 51, DIRECT_CTX)).rejects.toMatchObject({
      code: 'validation',
    });
    const users = await core.searchUsers('al', undefined, DIRECT_CTX);
    expect(users[0].name).toBe('alice');
  });

  it('declares createIssue only on service layer and throws capability_unavailable', async () => {
    const fetchMock = vi.fn<FetchLike>();
    const core = createJiraCore({ fetch: fetchMock });

    expect(core.tools.get('jira_create_issue')).toBeUndefined();
    await expect(
      core.createIssue(
        { projectKey: 'PROJ', issueTypeId: '10', summary: 'Not supported' },
        DIRECT_CTX,
      ),
    ).rejects.toMatchObject({ code: 'capability_unavailable' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
