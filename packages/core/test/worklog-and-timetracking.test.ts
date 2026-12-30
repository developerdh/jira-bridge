import { describe, expect, it } from 'vitest';
import {
  createJiraCore,
  formatJiraStartedTimestamp,
  normalizeIssue,
  normalizeTimeTracking,
  normalizeWorklog,
  type CoreContext,
  type FetchLike,
  type JiraConnectionConfig,
} from '../src/index.js';

const TEST_BASE_URL = ['https:', '', 'jira.test'].join('/');

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function makeCtx(): CoreContext {
  const connection: JiraConnectionConfig = {
    name: 'prod',
    baseUrl: TEST_BASE_URL,
    timeoutMs: 5000,
  };
  return {
    connectionName: 'prod',
    connection,
    credential: { type: 'pat', token: 'pat-secret-token' },
  };
}

describe('timeTracking & worklog normalizers', () => {
  it('normalizes non-empty timetracking on detail issues and omits empty objects', () => {
    expect(normalizeTimeTracking({})).toBeUndefined();
    expect(normalizeTimeTracking(null)).toBeUndefined();

    const tt = normalizeTimeTracking({
      originalEstimate: '2d',
      remainingEstimate: '1d 4h',
      timeSpent: '4h',
      originalEstimateSeconds: 57600,
      remainingEstimateSeconds: 43200,
      timeSpentSeconds: 14400,
    });
    expect(tt).toEqual({
      originalEstimate: '2d',
      remainingEstimate: '1d 4h',
      timeSpent: '4h',
      originalEstimateSeconds: 57600,
      remainingEstimateSeconds: 43200,
      timeSpentSeconds: 14400,
    });

    const detail = normalizeIssue(
      {
        id: '10001',
        key: 'PROJ-1',
        fields: {
          summary: 'Test issue',
          status: { id: '1', name: 'Open', statusCategory: { key: 'new' } },
          issuetype: { id: '1', name: 'Task' },
          created: '2026-12-29T00:00:00.000+0800',
          updated: '2026-12-29T00:00:00.000+0800',
          labels: [],
          timetracking: {
            originalEstimate: '1d',
            timeSpent: '2h',
            remainingEstimate: '6h',
            originalEstimateSeconds: 28800,
            timeSpentSeconds: 7200,
            remainingEstimateSeconds: 21600,
          },
        },
      },
      { mode: 'detail', baseUrl: TEST_BASE_URL },
    );
    expect(detail.timeTracking?.timeSpent).toBe('2h');
    expect(detail.timeTracking?.remainingEstimateSeconds).toBe(21600);
  });

  it('normalizes worklog entries including visibility', () => {
    const wl = normalizeWorklog({
      id: '501',
      author: { name: 'alice', displayName: 'Alice' },
      comment: '排查缓存竞态',
      created: '2026-12-29T10:00:00.000+0800',
      updated: '2026-12-29T10:00:00.000+0800',
      started: '2026-12-29T09:00:00.000+0800',
      timeSpent: '1h 30m',
      timeSpentSeconds: 5400,
      visibility: { type: 'role', value: 'Developers' },
    });
    expect(wl).toMatchObject({
      id: '501',
      comment: '排查缓存竞态',
      commentFormat: 'wiki',
      timeSpent: '1h 30m',
      timeSpentSeconds: 5400,
      visibility: { type: 'role', value: 'Developers' },
    });
  });

  it('formats ISO-8601 started timestamps into Jira DC v2 format', () => {
    expect(formatJiraStartedTimestamp('2026-12-29T11:00:00+08:00')).toBe(
      '2026-12-29T11:00:00.000+0800',
    );
    expect(formatJiraStartedTimestamp('2026-12-29T03:00:00Z')).toBe(
      '2026-12-29T03:00:00.000+0000',
    );
    expect(formatJiraStartedTimestamp('2026-12-29T11:00:00.25+0800')).toBe(
      '2026-12-29T11:00:00.250+0800',
    );
    expect(() => formatJiraStartedTimestamp('not-a-date')).toThrow(/ISO-8601/);
  });
});

describe('worklog service & AI tools', () => {
  it('jira_add_worklog posts directly in a single request without pre-fetching', async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    const fetchImpl: FetchLike = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push({
        method: init?.method ?? 'GET',
        url,
        body: typeof init?.body === 'string' ? init.body : undefined,
      });
      return jsonResponse({
        id: '9001',
        author: { name: 'alice', displayName: 'Alice' },
        comment: '密码=Admin@2026 完成联调',
        created: '2026-12-29T11:00:00.000+0800',
        updated: '2026-12-29T11:00:00.000+0800',
        started: '2026-12-29T10:00:00.000+0800',
        timeSpent: '2h 30m',
        timeSpentSeconds: 9000,
      });
    };

    const core = createJiraCore({ fetch: fetchImpl });
    const tool = core.tools.get('jira_add_worklog');
    expect(tool).toBeDefined();
    expect(tool?.group).toBe('write');

    const res = await tool!.execute(
      {
        key: 'PROJ-12',
        timeSpent: '2h 30m',
        started: '2026-12-29T10:00:00+08:00',
        comment: '密码=Admin@2026 完成联调',
      },
      makeCtx(),
    );

    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe(
      `${TEST_BASE_URL}/rest/api/2/issue/PROJ-12/worklog?adjustEstimate=auto`,
    );
    expect(JSON.parse(calls[0].body!)).toEqual({
      timeSpent: '2h 30m',
      started: '2026-12-29T10:00:00.000+0800',
      comment: '密码=Admin@2026 完成联调',
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      const wl = res.value as { comment: string; timeSpent: string };
      expect(wl.timeSpent).toBe('2h 30m');
      expect(wl.comment).not.toContain('Admin@2026');
    }
  });

  it('rejects missing conditional estimate params without making network requests', async () => {
    let called = 0;
    const fetchImpl: FetchLike = async () => {
      called += 1;
      return jsonResponse({});
    };

    const core = createJiraCore({ fetch: fetchImpl });
    const tool = core.tools.get('jira_add_worklog')!;

    const missingNew = await tool.execute(
      { key: 'PROJ-12', timeSpent: '1h', adjustEstimate: 'new' },
      makeCtx(),
    );
    expect(missingNew.ok).toBe(false);
    expect(called).toBe(0);

    const missingReduce = await tool.execute(
      { key: 'PROJ-12', timeSpentSeconds: 3600, adjustEstimate: 'manual' },
      makeCtx(),
    );
    expect(missingReduce.ok).toBe(false);
    expect(called).toBe(0);
  });

  it('jira_get_worklogs lists and redacts worklogs', async () => {
    const fetchImpl: FetchLike = async () =>
      jsonResponse({
        startAt: 0,
        maxResults: 100,
        total: 1,
        worklogs: [
          {
            id: '701',
            author: { name: 'bob', displayName: 'Bob' },
            comment: 'token=pat-secret-token',
            created: '2026-12-29T10:00:00.000+0800',
            updated: '2026-12-29T10:00:00.000+0800',
            started: '2026-12-29T09:00:00.000+0800',
            timeSpent: '1h',
            timeSpentSeconds: 3600,
          },
        ],
      });

    const core = createJiraCore({ fetch: fetchImpl });
    const tool = core.tools.get('jira_get_worklogs')!;
    const res = await tool.execute({ key: 'PROJ-12' }, makeCtx());
    expect(res.ok).toBe(true);
    if (res.ok) {
      const list = res.value as Array<{ id: string; comment: string }>;
      expect(list).toHaveLength(1);
      expect(list[0].comment).not.toContain('pat-secret-token');
    }
  });
});
