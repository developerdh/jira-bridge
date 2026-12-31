import { describe, expect, it, vi } from 'vitest';
import {
  ACTIVITY_MIN_FIELDS,
  TOOL_INPUT_SCHEMAS,
  createJiraCore,
  type CoreContext,
  type FetchLike,
  type JiraConnectionConfig,
} from '../src/index.js';

const CONN: JiraConnectionConfig = {
  name: 'dc',
  baseUrl: 'https://jira.example.com/',
  timeoutMs: 15000,
};
const PAT = 'pat-secret-versions-activity';
const CTX: CoreContext = {
  connection: CONN,
  credential: { type: 'pat', token: PAT },
};

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function makeFetch(handler: (url: string, init?: RequestInit) => Response): FetchLike {
  return vi.fn<FetchLike>(async (url, init) => handler(String(url), init));
}

const USER_A = { name: 'alice', displayName: 'Alice', key: 'u1' };

function rawIssue(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const { fields: overrideFields = {}, ...rest } = overrides;
  return {
    id: '10001',
    key: 'PROJ-1',
    changelog: { histories: [] },
    ...rest,
    fields: {
      summary: 'Implement release view',
      status: { id: '1', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      issuetype: { id: '10', name: 'Task' },
      created: '2026-01-01T10:00:00.000+0000',
      updated: '2026-01-05T10:00:00.000+0000',
      creator: USER_A,
      comment: { comments: [], total: 0 },
      ...(overrideFields as Record<string, unknown>),
    },
  };
}

describe('versions & activity profile, services and tools (Tasks 2.1 ~ 4.2)', () => {
  it('normalizes paginated project version list including missing optional dates/description', async () => {
    const seenUrls: string[] = [];
    const fetchMock = makeFetch((url) => {
      seenUrls.push(url);
      return jsonResponse({
        startAt: 0,
        maxResults: 20,
        total: 2,
        isLast: true,
        values: [
          {
            id: '100',
            name: 'v1.0',
            released: true,
            archived: false,
            overdue: false,
            description: 'First release',
            startDate: '2026-01-01',
            releaseDate: '2026-01-10',
          },
          { id: '101', name: 'v1.1', released: false, archived: false, overdue: true },
        ],
      });
    });

    const core = createJiraCore({ fetch: fetchMock });
    const page = await core.listVersions('PROJ', undefined, CTX);
    expect(seenUrls).toEqual([
      `${CONN.baseUrl}rest/api/2/project/PROJ/version?startAt=0&maxResults=20&orderBy=-releaseDate`,
    ]);
    expect(page).toEqual({
      startAt: 0,
      maxResults: 20,
      total: 2,
      hasMore: false,
      items: [
        {
          id: '100',
          name: 'v1.0',
          released: true,
          archived: false,
          overdue: false,
          description: 'First release',
          startDate: '2026-01-01',
          releaseDate: '2026-01-10',
        },
        {
          id: '101',
          name: 'v1.1',
          released: false,
          archived: false,
          overdue: true,
        },
      ],
    });
    expect('releaseDate' in page.items[1]).toBe(false);
    expect('description' in page.items[1]).toBe(false);
  });

  it('aggregates version counts concurrently and clamps resolved count to non-negative', async () => {
    const seenUrls: string[] = [];
    const fetchMock = makeFetch((url) => {
      seenUrls.push(url);
      if (url.endsWith('/relatedIssueCounts')) {
        return jsonResponse({ issuesFixedCount: 12, issuesAffectedCount: 20 });
      }
      // Jira DC REST v2 returns a plain integer; tolerate { count } wrappers too.
      return jsonResponse(url.includes('/version/100/') ? 15 : { count: 5 });
    });

    const core = createJiraCore({ fetch: fetchMock });
    const counts = await core.getVersionCounts('100', CTX);
    expect(seenUrls.sort()).toEqual([
      'https://jira.example.com/rest/api/2/version/100/relatedIssueCounts',
      'https://jira.example.com/rest/api/2/version/100/unresolvedIssueCount',
    ]);
    expect(counts).toEqual({
      issuesFixedCount: 12,
      issuesUnresolvedCount: 15,
      issuesResolvedCount: 0,
      issuesAffectedCount: 20,
    });

    const normal = await core.getVersionCounts('101', CTX);
    expect(normal.issuesResolvedCount).toBe(7);
  });

  it('paginates, filters and stably sorts versions, validates inputs and propagates not-found', async () => {
    const versions = [
      { id: '1', name: 'v2.0', released: false, archived: false, overdue: false, releaseDate: '2026-06-01' },
      { id: '2', name: 'v1.0', released: true, archived: false, overdue: false, releaseDate: '2026-01-01' },
      { id: '3', name: 'v0.9', released: true, archived: true, overdue: false, releaseDate: '2025-12-01' },
      { id: '4', name: 'v3.0', released: false, archived: false, overdue: true },
    ];
    const fetchMock = makeFetch((url) => {
      if (url.includes('/project/PROJ/version?')) {
        const parsed = new URL(url);
        const startAt = Number(parsed.searchParams.get('startAt') ?? '0');
        const maxResults = Number(parsed.searchParams.get('maxResults') ?? '50');
        const slice = versions.slice(startAt, startAt + maxResults);
        return jsonResponse({
          startAt,
          maxResults,
          total: versions.length,
          isLast: startAt + slice.length >= versions.length,
          values: slice,
        });
      }
      return jsonResponse({ message: 'Not Found' }, 404);
    });

    const core = createJiraCore({ fetch: fetchMock });
    const unreleasedPage1 = await core.listVersions(
      'PROJ',
      { status: 'unreleased', startAt: 0, maxResults: 1 },
      CTX,
    );
    expect(unreleasedPage1).toMatchObject({
      startAt: 0,
      maxResults: 1,
      total: 2,
      hasMore: true,
    });
    expect(unreleasedPage1.items.map((v) => v.id)).toEqual(['1']);

    const unreleasedPage2 = await core.listVersions(
      'PROJ',
      { status: 'unreleased', startAt: 1, maxResults: 1 },
      CTX,
    );
    expect(unreleasedPage2).toMatchObject({
      startAt: 1,
      maxResults: 1,
      total: 2,
      hasMore: false,
    });
    expect(unreleasedPage2.items.map((v) => v.id)).toEqual(['4']);

    expect((await core.listVersions('PROJ', { status: 'released' }, CTX)).items.map((v) => v.id)).toEqual(['2']);
    expect((await core.listVersions('PROJ', { status: 'archived' }, CTX)).items.map((v) => v.id)).toEqual(['3']);

    const allPage = await core.listVersions('PROJ', { status: 'all', startAt: 1, maxResults: 2 }, CTX);
    expect(allPage).toMatchObject({ startAt: 1, maxResults: 2, total: 4, hasMore: true });
    expect(allPage.items.map((v) => v.id)).toEqual(['2', '3']);

    await expect(core.listVersions('', undefined, CTX)).rejects.toMatchObject({ code: 'validation' });
    await expect(core.listVersions('PROJ" OR 1=1', undefined, CTX)).rejects.toMatchObject({ code: 'validation' });
    await expect(core.listVersions('PROJ', { status: 'invalid' as never }, CTX)).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(core.listVersions('PROJ', { startAt: -1 }, CTX)).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(core.listVersions('PROJ', { startAt: 1.5 }, CTX)).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(core.listVersions('PROJ', { maxResults: 0 }, CTX)).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(core.listVersions('PROJ', { maxResults: 101 }, CTX)).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(core.getVersionCounts('   ', CTX)).rejects.toMatchObject({ code: 'validation' });
    await expect(core.getVersionCounts('999', CTX)).rejects.toMatchObject({ code: 'not-found' });

    // Invalid inputs made zero HTTP requests; 5 listVersions + 2 concurrent count calls = 7
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it('scans multiple pages from /project/{key}/version when filtering by status across batches', async () => {
    const batch1 = [
      { id: '1', name: 'v1.0', released: true, archived: false, overdue: false, releaseDate: '2026-01-01' },
      { id: '2', name: 'v2.0', released: false, archived: false, overdue: false, releaseDate: '2026-02-01' },
    ];
    const batch2 = [
      { id: '3', name: 'v3.0', released: false, archived: false, overdue: false, releaseDate: '2026-03-01' },
      { id: '4', name: 'v4.0', released: true, archived: false, overdue: false, releaseDate: '2026-04-01' },
    ];
    const seenStartAts: number[] = [];
    const fetchMock = makeFetch((url) => {
      const parsed = new URL(url);
      const startAt = Number(parsed.searchParams.get('startAt') ?? '0');
      seenStartAts.push(startAt);
      if (startAt === 0) {
        return jsonResponse({ startAt: 0, maxResults: 50, total: 4, isLast: false, values: batch1 });
      }
      return jsonResponse({ startAt: 2, maxResults: 50, total: 4, isLast: true, values: batch2 });
    });

    const core = createJiraCore({ fetch: fetchMock });
    const page = await core.listVersions('PROJ', { status: 'unreleased', startAt: 0, maxResults: 1 }, CTX);
    expect(seenStartAts).toEqual([0, 2]);
    expect(page).toMatchObject({ total: 2, startAt: 0, maxResults: 1, hasMore: true });
    expect(page.items.map((v) => v.id)).toEqual(['3']);
  });

  it('requests activity with expand changelog, minimal fields and updated DESC; normalizes error codes', async () => {
    const errorCases: Array<[number | string, string]> = [
      [401, 'unauthorized'],
      [403, 'forbidden'],
      [404, 'not-found'],
    ];
    for (const [status, code] of errorCases) {
      const fetchMock = makeFetch(() => jsonResponse({ message: 'err' }, status as number));
      const core = createJiraCore({ fetch: fetchMock });
      await expect(core.getActivity({ projectKey: 'PROJ' }, undefined, CTX)).rejects.toMatchObject({
        code,
      });
    }

    const redirectFetch = makeFetch(() =>
      new Response(null, { status: 302, headers: { location: 'https://sso.example.com/login' } }),
    );
    await expect(
      createJiraCore({ fetch: redirectFetch }).getActivity({ projectKey: 'PROJ' }, undefined, CTX),
    ).rejects.toMatchObject({ code: 'unauthorized' });

    let capturedBody: Record<string, unknown> = {};
    const okFetch = makeFetch((_url, init) => {
      capturedBody = JSON.parse(String(init?.body));
      return jsonResponse({
        startAt: 5,
        maxResults: 15,
        total: 30,
        issues: [
          rawIssue({
            fields: {
              comment: {
                comments: [
                  {
                    id: 'c-1',
                    body: 'Looks good',
                    created: '2026-01-04T08:00:00.000+0000',
                    author: USER_A,
                  },
                ],
              },
            },
            changelog: {
              histories: [
                {
                  id: 'h-1',
                  created: '2026-01-03T08:00:00.000+0000',
                  author: USER_A,
                  items: [
                    { field: 'status', fieldId: 'status', fromString: 'Open', toString: 'Done' },
                    { field: 'Rank', fieldId: 'rank', fromString: '1', toString: '2' },
                  ],
                },
              ],
            },
          }),
        ],
      });
    });

    const core = createJiraCore({ fetch: okFetch });
    const page = await core.getActivity(
      { jql: 'project = "PROJ" AND status = "Open" ORDER BY created ASC' },
      { startAt: 5, maxIssues: 15 },
      CTX,
    );

    expect(capturedBody).toEqual({
      jql: 'project = "PROJ" AND status = "Open" ORDER BY updated DESC',
      startAt: 5,
      maxResults: 15,
      fields: [...ACTIVITY_MIN_FIELDS],
      expand: ['changelog'],
    });
    expect(page.nextStartAt).toBe(6);
    expect(page.watermark).toBe('2026-01-05T10:00:00.000+0000');
    expect(page.hasMore).toBe(true);
    expect(page.items.map((e) => e.id)).toEqual([
      'comment:PROJ-1:c-1',
      'history:PROJ-1:h-1',
      'created:PROJ-1',
    ]);
    expect(page.items[1].changes).toEqual([{ field: 'status', from: 'Open', to: 'Done' }]);
    expect(page.items[0]).toMatchObject({
      type: 'comment',
      body: 'Looks good',
      author: { name: 'alice' },
    });
  });

  it('aggregates same-history multi-field changes, dedupes, filters types and truncates to maxEvents', async () => {
    const issue = rawIssue({
      changelog: {
        histories: [
          {
            id: 'h-9',
            created: '2026-01-04T09:00:00.000+0000',
            author: USER_A,
            items: [
              { fieldId: 'status', fromString: 'Open', toString: 'Done' },
              { fieldId: 'resolution', fromString: '', toString: 'Fixed' },
              { fieldId: 'Fix Version', fromString: '', toString: 'v1.0' },
              { fieldId: 'customfield_ranking', fromString: 'a', toString: 'b' },
            ],
          },
          {
            id: 'h-9',
            created: '2026-01-04T09:00:00.000+0000',
            author: USER_A,
            items: [{ fieldId: 'status', fromString: 'Open', toString: 'Done' }],
          },
          {
            id: 'h-created',
            created: '2026-01-01T10:00:00.000+0000',
            author: USER_A,
            items: [{ fieldId: 'status', toString: 'Open' }, { fieldId: 'priority', toString: 'High' }],
          },
        ],
      },
      fields: {
        comment: {
          comments: [
            { id: 'c-1', body: 'first', created: '2026-01-03T09:00:00.000+0000', author: USER_A },
            { id: 'c-1', body: 'first', created: '2026-01-03T09:00:00.000+0000', author: USER_A },
          ],
        },
      },
    });
    const fetchMock = makeFetch(() =>
      jsonResponse({ startAt: 0, maxResults: 15, total: 1, issues: [issue] }),
    );
    const core = createJiraCore({ fetch: fetchMock });

    const all = await core.getActivity({ projectKey: 'PROJ' }, undefined, CTX);
    expect(all.items.map((e) => e.id)).toEqual([
      'history:PROJ-1:h-9',
      'comment:PROJ-1:c-1',
      'created:PROJ-1',
    ]);
    expect(all.items[0].changes).toEqual([
      { field: 'status', from: 'Open', to: 'Done' },
      { field: 'resolution', from: '', to: 'Fixed' },
      { field: 'Fix Version', from: '', to: 'v1.0' },
    ]);
    expect(all.items[2].fields).toContain('priority');

    const onlyChanges = await core.getActivity(
      { projectKey: 'PROJ' },
      { types: ['change'], maxEvents: 1 },
      CTX,
    );
    expect(onlyChanges.items.map((e) => e.id)).toEqual(['history:PROJ-1:h-9']);
    expect(onlyChanges.nextStartAt).toBe(1);
    expect(onlyChanges.watermark).toBe('2026-01-05T10:00:00.000+0000');
    expect(onlyChanges.hasMore).toBe(false);
  });

  it('validates activity scope and pagination without sending HTTP', async () => {
    const fetchMock = makeFetch(() => jsonResponse({ issues: [], total: 0 }));
    const core = createJiraCore({ fetch: fetchMock });
    const invalidCases = [
      {},
      { projectKey: 'PROJ', jql: 'project = PROJ' },
      { projectKey: 'PROJ" bad' },
    ];
    for (const scope of invalidCases) {
      await expect(core.getActivity(scope, undefined, CTX)).rejects.toMatchObject({
        code: 'validation',
      });
    }
    const badOpts = [
      { startAt: -1 },
      { startAt: 1.5 },
      { maxIssues: 0 },
      { maxIssues: 31 },
      { maxEvents: 0 },
      { maxEvents: 501 },
      { types: ['unknown'] },
      { types: 'change' },
    ];
    for (const opts of badOpts) {
      await expect(
        core.getActivity({ projectKey: 'PROJ' }, opts as never, CTX),
      ).rejects.toMatchObject({ code: 'validation' });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('exposes 19 canonical tool schemas and degrades new tools when capability is missing', async () => {
    const core = createJiraCore();
    const all = core.tools.list();
    expect(all.map((t) => t.name)).toEqual([
      'jira_search_issues',
      'jira_get_issue',
      'jira_get_comments',
      'jira_add_comment',
      'jira_issue_attachment',
      'jira_get_worklogs',
      'jira_add_worklog',
      'jira_get_transitions',
      'jira_transition_issue',
      'jira_assign_issue',
      'jira_search_users',
      'jira_get_myself',
      'jira_list_projects',
      'jira_list_statuses',
      'jira_list_fields',
      'jira_list_issuetypes',
      'jira_get_createmeta',
      'jira_list_versions',
      'jira_get_version_counts',
      'jira_get_activity',
    ]);
    for (const def of all) {
      expect(def.inputSchema).toEqual(TOOL_INPUT_SCHEMAS[def.name]);
      expect(def.inputSchema.additionalProperties).toBe(false);
      expect((def.inputSchema.properties as Record<string, unknown>).connection).toBeDefined();
    }
    expect(Object.keys(TOOL_INPUT_SCHEMAS)).toHaveLength(20);
    expect(core.tools.get('jira_list_versions')!.group).toBe('metadata');
    expect(core.tools.get('jira_get_version_counts')!.group).toBe('read');
    expect(core.tools.get('jira_get_activity')!.group).toBe('read');
    expect((TOOL_INPUT_SCHEMAS.jira_get_activity.properties as Record<string, unknown>).maxIssues).toMatchObject({
      default: 15,
      maximum: 30,
    });

    for (const name of ['jira_list_versions', 'jira_get_version_counts', 'jira_get_activity']) {
      const args =
        name === 'jira_list_versions'
          ? { projectKey: 'PROJ' }
          : name === 'jira_get_version_counts'
            ? { versionId: '100' }
            : { scope: { projectKey: 'PROJ' } };
      const res = await core.tools.get(name)!.execute(
        args,
      );
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: 'capability_unavailable' }),
      });
    }
  });

  it('serializes new tool results as ToolResult with validation boundary and secret redaction', async () => {
    const fetchMock = makeFetch((url) => {
      if (url.includes('/project/PROJ/version?')) {
        return jsonResponse({
          startAt: 0,
          maxResults: 50,
          total: 1,
          isLast: true,
          values: [
            {
              id: '100',
              name: 'v1.0',
              released: true,
              archived: false,
              overdue: false,
              description: `token=${PAT}`,
            },
          ],
        });
      }
      if (url.includes('/relatedIssueCounts')) return jsonResponse({ issuesFixedCount: 4, issuesAffectedCount: 9 });
      if (url.includes('/unresolvedIssueCount')) return jsonResponse({ count: 2 });
      return jsonResponse({ startAt: 0, maxResults: 15, total: 1, issues: [rawIssue()] });
    });
    const core = createJiraCore({ fetch: fetchMock });

    const versions = await core.tools.get('jira_list_versions')!.execute(
      { projectKey: 'PROJ', status: 'released', startAt: 0, maxResults: 10 },
      CTX,
    );
    expect(versions.ok).toBe(true);
    if (versions.ok) {
      const page = versions.value as { items: unknown[]; total: number; startAt: number; maxResults: number; hasMore: boolean };
      expect(page.items).toHaveLength(1);
      expect(page.total).toBe(1);
      expect(page.startAt).toBe(0);
      expect(page.maxResults).toBe(10);
      expect(page.hasMore).toBe(false);
      expect(JSON.stringify(versions.value)).not.toContain(PAT);
    }

    const counts = await core.tools.get('jira_get_version_counts')!.execute({ versionId: '100' }, CTX);
    expect(counts).toEqual({
      ok: true,
      value: {
        issuesFixedCount: 4,
        issuesUnresolvedCount: 2,
        issuesResolvedCount: 2,
        issuesAffectedCount: 9,
      },
    });

    const activity = await core.tools.get('jira_get_activity')!.execute(
      { scope: { projectKey: 'PROJ' }, maxIssues: 15, types: ['created'] },
      CTX,
    );
    expect(activity.ok).toBe(true);
    if (activity.ok) {
      const page = activity.value as { items: Array<{ id: string }>; nextStartAt: number; hasMore: boolean };
      expect(page.items.map((e) => e.id)).toEqual(['created:PROJ-1']);
      expect(page.nextStartAt).toBe(1);
      expect(page.hasMore).toBe(false);
    }

    const bad = await core.tools.get('jira_get_activity')!.execute(
      { scope: { projectKey: 'PROJ' }, maxIssues: 31 },
      CTX,
    );
    expect(bad).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'validation' }),
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
