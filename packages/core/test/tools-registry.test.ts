import { describe, expect, it, vi } from 'vitest';
import { TOOL_INPUT_SCHEMAS, createJiraCore, type FetchLike } from '../src/index.js';

const EXPECTED_14_TOOLS = [
  'jira_search_issues',
  'jira_get_issue',
  'jira_get_comments',
  'jira_add_comment',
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
];

describe('tool registry, 14 schemas, policy & error boundary (Tasks 6.1 ~ 6.3)', () => {
  it('registers exactly 14 tools with canonical schemas and optional connection', () => {
    const core = createJiraCore();
    const all = core.tools.list();
    expect(all.map((t) => t.name)).toEqual(EXPECTED_14_TOOLS);

    for (const def of all) {
      expect(def.requiredCapabilities).toEqual(['credentials']);
      expect(def.inputSchema).toEqual(TOOL_INPUT_SCHEMAS[def.name]);
      expect(def.inputSchema.type).toBe('object');
      expect(def.inputSchema.additionalProperties).toBe(false);
      const props = def.inputSchema.properties as Record<string, unknown>;
      expect(props.connection).toBeDefined();
    }
  });

  it('switches between all and allowlist policies without mutating definitions', () => {
    const core = createJiraCore();
    const all = core.tools.select({ mode: 'all' });
    expect(all).toHaveLength(14);

    const subset = core.tools.select({
      mode: 'allowlist',
      enabledTools: ['jira_get_myself', 'jira_add_comment'],
    });
    expect(subset.map((t) => t.name)).toEqual(['jira_add_comment', 'jira_get_myself']);
    expect(subset[0]).toBe(core.tools.get('jira_add_comment'));
  });

  it('wraps schema validation, success, capability_unavailable, and unexpected internal errors as ToolResult', async () => {
    const core = createJiraCore({
      fetch: vi.fn<FetchLike>(async () => {
        throw new RangeError('unexpected crash');
      }),
    });

    // Schema validation error (additional property)
    const badSchema = await core.tools.get('jira_get_issue')!.execute({
      key: 'PROJ-1',
      extraProp: 123,
    });
    expect(badSchema).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'validation' }),
    });

    // Capability unavailable
    const noCred = await core.tools.get('jira_get_myself')!.execute({});
    expect(noCred).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'capability_unavailable' }),
    });

    // Unexpected internal error caught by ToolDefinition.execute
    const internalRes = await core.tools.get('jira_get_myself')!.execute(
      {},
      {
        connection: { name: 'dc', baseUrl: 'https://jira.example.com', timeoutMs: 5000 },
        credential: { type: 'pat', token: 'pat' },
      },
    );
    expect(internalRes).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'internal' }),
    });
  });
});
