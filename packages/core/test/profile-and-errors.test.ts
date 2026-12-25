import { describe, expect, it, vi } from 'vitest';
import {
  JiraBridgeError,
  createJiraCore,
  type CoreContext,
  type FetchLike,
  type JiraConnectionConfig,
} from '../src/index.js';

const BASE_CONN: JiraConnectionConfig = {
  name: 'dc-main',
  baseUrl: 'https://jira.example.com/jira/',
  apiVersion: 'dc-v8.21',
  deploymentMode: 'dc',
  timeoutMs: 15000,
};

const SECRET_PAT = 'super-secret-pat-token-xyz';

const DIRECT_CTX: CoreContext = {
  connection: BASE_CONN,
  credential: { type: 'pat', token: SECRET_PAT },
};

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

describe('profile, DTO normalization & error mapping (Tasks 2.1 ~ 2.5)', () => {
  it('uses REST v2, Bearer PAT, POST /search and redirect: manual', async () => {
    const fetchMock = vi.fn<FetchLike>(async (url, init) => {
      expect(String(url)).toBe('https://jira.example.com/jira/rest/api/2/search');
      expect(init?.method).toBe('POST');
      expect(init?.redirect).toBe('manual');
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe(`Bearer ${SECRET_PAT}`);
      return jsonResponse({
        startAt: 0,
        maxResults: 30,
        total: 1,
        issues: [
          {
            id: '10001',
            key: 'PROJ-1',
            fields: {
              summary: 'Test issue',
              status: { id: '1', name: '待评审', statusCategory: { key: 'indeterminate' } },
              issuetype: { id: '10', name: 'Task' },
              created: '2026-01-01T00:00:00.000+0000',
              updated: '2026-01-02T00:00:00.000+0000',
              labels: ['backend'],
            },
          },
        ],
      });
    });

    const core = createJiraCore({ fetch: fetchMock });
    const page = await core.searchIssues({ scope: { projectKey: 'PROJ' } }, DIRECT_CTX);
    expect(page.total).toBe(1);
    expect(page.hasMore).toBe(false);
    expect(page.items[0].status).toEqual({
      id: '1',
      name: '待评审',
      statusCategory: 'IN_PROGRESS',
      statusCategoryKey: 'indeterminate',
    });
  });

  it('rejects unimplemented Cloud v3 profile with capability_unavailable and sends 0 HTTP requests', async () => {
    const fetchMock = vi.fn<FetchLike>();
    const core = createJiraCore({ fetch: fetchMock });

    await expect(
      core.getMyself({
        connection: { ...BASE_CONN, deploymentMode: 'cloud', apiVersion: 'cloud-v3' },
        credential: { type: 'pat', token: SECRET_PAT },
      }),
    ).rejects.toMatchObject({ code: 'capability_unavailable' });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps 401/403/404/429/5xx/3xx/HTML SSO/timeout/unknown without leaking PAT or falling into internal', async () => {
    const cases: Array<{ name: string; fetchImpl: FetchLike; expectedCode: string }> = [
      {
        name: '401',
        fetchImpl: async () => new Response('Unauthorized', { status: 401 }),
        expectedCode: 'unauthorized',
      },
      {
        name: '403',
        fetchImpl: async () => new Response('Forbidden', { status: 403 }),
        expectedCode: 'forbidden',
      },
      {
        name: '404',
        fetchImpl: async () => new Response('Not found', { status: 404 }),
        expectedCode: 'not-found',
      },
      {
        name: '429',
        fetchImpl: async () =>
          new Response('Too many requests', { status: 429, headers: { 'retry-after': '10' } }),
        expectedCode: 'rate-limited',
      },
      {
        name: '502',
        fetchImpl: async () => new Response('Bad gateway', { status: 502 }),
        expectedCode: 'server-error',
      },
      {
        name: '302 SSO redirect',
        fetchImpl: async () =>
          new Response(null, {
            status: 302,
            headers: { location: 'https://sso.example.com/login' },
          }),
        expectedCode: 'unauthorized',
      },
      {
        name: 'HTML login page on 200',
        fetchImpl: async () =>
          new Response('<!DOCTYPE html><html><body>Login</body></html>', {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          }),
        expectedCode: 'unauthorized',
      },
      {
        name: 'non-JSON text response on 200',
        fetchImpl: async () =>
          new Response('plain text error', {
            status: 200,
            headers: { 'content-type': 'text/plain' },
          }),
        expectedCode: 'server-error',
      },
      {
        name: 'network timeout AbortError',
        fetchImpl: async () => {
          const err = new Error(`Timed out using Bearer ${SECRET_PAT}`);
          err.name = 'AbortError';
          throw err;
        },
        expectedCode: 'network',
      },
    ];

    for (const tc of cases) {
      const core = createJiraCore({ fetch: tc.fetchImpl });
      try {
        await core.getMyself(DIRECT_CTX);
        expect.fail(`Expected error for case ${tc.name}`);
      } catch (err) {
        expect(err).toBeInstanceOf(JiraBridgeError);
        const jbErr = err as JiraBridgeError;
        expect(jbErr.code).toBe(tc.expectedCode);
        expect(jbErr.code).not.toBe('internal');
        expect(JSON.stringify(jbErr)).not.toContain(SECRET_PAT);
        expect(jbErr.message).not.toContain(SECRET_PAT);
      }
    }
  });

  it('normalizes status categories, dedupes getStatuses, absolutizes attachment URLs, omits Comment.attachments, and normalizes Issue.fields', async () => {
    const fetchMock = vi.fn<FetchLike>(async (url) => {
      const u = String(url);
      if (u.endsWith('/project/PROJ/statuses')) {
        return jsonResponse([
          {
            id: '10',
            name: 'Task',
            statuses: [
              { id: '1', name: 'Open', statusCategory: { key: 'new' } },
              { id: '2', name: 'Doing', statusCategory: { key: 'indeterminate' } },
              { id: '3', name: 'Closed', statusCategory: { key: 'done' } },
              { id: '4', name: 'Mystery', statusCategory: { key: 'weird' } },
            ],
          },
          {
            id: '11',
            name: 'Bug',
            statuses: [
              { id: '1', name: 'Open', statusCategory: { key: 'new' } },
              { id: '5', name: 'NoCat' },
            ],
          },
        ]);
      }
      if (u.endsWith('/field')) {
        return jsonResponse([
          { id: 'customfield_10010', name: 'Story Points', custom: true, schema: { type: 'number' } },
          { id: 'customfield_10011', name: 'Severity', custom: true, schema: { type: 'option' } },
          {
            id: 'customfield_10012',
            name: 'Sprint',
            custom: true,
            schema: { type: 'array', custom: 'com.pyxis.greenhopper.jira:gh-sprint' },
          },
          { id: 'customfield_10013', name: 'Reviewer', custom: true, schema: { type: 'user' } },
          { id: 'customfield_10014', name: 'Tags', custom: true, schema: { type: 'array' } },
          {
            id: 'customfield_10099',
            name: 'Rank',
            custom: true,
            schema: { type: 'any', custom: 'com.pyxis.greenhopper.jira:gh-lexo-rank' },
          },
          {
            id: 'customfield_10100',
            name: '开发（空）',
            custom: true,
            schema: {
              type: 'any',
              custom: 'com.atlassian.jira.plugins.jira-development-integration-plugin:devsummarycf',
            },
          },
          {
            id: 'customfield_10101',
            name: '开发（有活动）',
            custom: true,
            schema: {
              type: 'any',
              custom: 'com.atlassian.jira.plugins.jira-development-integration-plugin:devsummarycf',
            },
          },
          { id: 'resolution', name: 'Resolution', custom: false, schema: { type: 'resolution' } },
        ]);
      }
      if (u.includes('/issue/PROJ-1?')) {
        expect(decodeURIComponent(u)).toContain('fields=*navigable,attachment');
        return jsonResponse({
          id: '10001',
          key: 'PROJ-1',
          fields: {
            summary: 'Detail test',
            description: '*bold* text',
            status: { id: '2', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
            issuetype: { id: '10', name: 'Story' },
            created: '2026-01-01T00:00:00Z',
            updated: '2026-01-02T00:00:00Z',
            labels: [],
            attachment: [
              {
                id: 'att-1',
                filename: 'spec.png',
                size: 1234,
                mimeType: 'image/png',
                created: '2026-01-01T00:00:00Z',
                content: 'secure/attachment/10001/spec.png',
              },
            ],
            resolution: { id: '1', name: 'Done' },
            customfield_10010: 5,
            customfield_10011: { id: '200', value: 'High' },
            customfield_10012: [
              'com.atlassian.greenhopper.service.sprint.Sprint@abc[id=42,rapidViewId=1,state=ACTIVE,name=Sprint 12,goal=<null>]',
            ],
            customfield_10013: { key: 'u-alice', name: 'alice', displayName: 'Alice' },
            customfield_10014: [{ name: 'alpha' }, { name: 'beta' }],
            customfield_10099: '0|i00007:',
            customfield_10100:
              "{summaryBean=com.atlassian.jira.plugin.devstatus.rest.SummaryBean@1[summary={pullrequest=com.atlassian.jira.plugin.devstatus.rest.SummaryItemBean@2[overall=PullRequestOverallBean{state='OPEN', details=PullRequestOverallDetails{openCount=0, mergedCount=0, declinedCount=0}}]}]}",
            customfield_10101:
              "{summaryBean=com.atlassian.jira.plugin.devstatus.rest.SummaryBean@3[summary={pullrequest=com.atlassian.jira.plugin.devstatus.rest.SummaryItemBean@4[overall=PullRequestOverallBean{details=PullRequestOverallDetails{openCount=1, mergedCount=2, declinedCount=0}}], branch=SummaryItemBean{count=1}, repository=SummaryItemBean{count=4}}]}",
          },
        });
      }
      if (u.includes('/issue/PROJ-1/comment')) {
        return jsonResponse({
          startAt: 0,
          maxResults: 100,
          total: 1,
          comments: [
            {
              id: 'c-1',
              author: { key: 'u-bob', name: 'bob', displayName: 'Bob' },
              body: 'Looks good',
              created: '2026-01-02T00:00:00Z',
              updated: '2026-01-02T00:00:00Z',
              attachments: [{ id: 'should-be-dropped' }],
            },
          ],
        });
      }
      if (u.includes('/issue/createmeta?')) {
        expect(u).toContain('projectKeys=PROJ');
        expect(u).toContain('issuetypeIds=10');
        return jsonResponse({
          projects: [
            {
              key: 'PROJ',
              issuetypes: [
                {
                  id: '10',
                  fields: {
                    summary: { name: 'Summary', required: true, schema: { type: 'string' } },
                  },
                },
              ],
            },
          ],
        });
      }
      throw new Error(`Unexpected URL: ${u}`);
    });

    const core = createJiraCore({ fetch: fetchMock });

    const statuses = await core.listStatuses('PROJ', DIRECT_CTX);
    expect(statuses.map((s) => [s.id, s.statusCategory, s.statusCategoryKey])).toEqual([
      ['1', 'TODO', 'new'],
      ['2', 'IN_PROGRESS', 'indeterminate'],
      ['3', 'DONE', 'done'],
      ['4', 'UNKNOWN', 'weird'],
      ['5', 'UNKNOWN', undefined],
    ]);

    const issue = await core.getIssue('PROJ-1', undefined, DIRECT_CTX);
    expect(issue.descriptionFormat).toBe('wiki');
    expect(issue.attachments?.[0].content).toBe(
      'https://jira.example.com/jira/secure/attachment/10001/spec.png',
    );
    expect(issue.fields.customfield_10099).toBeUndefined(); // LexoRank filtered
    expect(issue.fields.customfield_10100).toBeUndefined(); // All-zero devsummarycf filtered (4A)
    expect(issue.fields.customfield_10101.value).toBe('PR: 1 打开 / 2 已合并 · 分支: 1 · 提交: 4');
    expect(issue.fields.customfield_10010.value).toBe(5);
    expect(issue.fields.customfield_10011.value).toEqual({ id: '200', value: 'High' });
    expect(issue.fields.customfield_10012.value).toEqual([
      { id: '42', name: 'Sprint 12', state: 'ACTIVE' },
    ]);
    expect(issue.fields.customfield_10013.value).toEqual({
      id: 'u-alice',
      name: 'alice',
      displayName: 'Alice',
    });
    expect(issue.fields.customfield_10014.value).toEqual(['alpha', 'beta']);
    expect(issue.fields.resolution.value).toEqual({ id: '1', name: 'Done' });

    const comments = await core.getComments('PROJ-1', DIRECT_CTX);
    expect(comments).toHaveLength(1);
    expect('attachments' in comments[0]).toBe(false);

    const meta = await core.getCreateMeta('PROJ', '10', DIRECT_CTX);
    expect(meta.projectKey).toBe('PROJ');
    expect(meta.issueTypeId).toBe('10');
    expect(meta.fields[0].required).toBe(true);
  });
});
