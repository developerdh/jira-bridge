import type {
  AddWorklogInput,
  AttachmentAction,
  AttachmentInput,
  GetActivityOptions,
  ListVersionsOptions,
  AssignIssueInput,
  CoreContext,
  JiraQueryScope,
  ToolDefinition,
  ToolGroup,
  ToolRegistry,
  ToolResult,
  ToolSelectionPolicy,
} from '../dto/types.js';
import { JiraBridgeError, toToolResultError } from '../errors/index.js';
import { redactToolValue } from '../security/redactor.js';
import type { JiraServiceLayer } from '../services/jiraServices.js';
import { TOOL_INPUT_SCHEMAS } from './schemas.js';
import { validateToolInput } from './schemaValidator.js';

const CREDENTIALS_CAPABILITY = Object.freeze(['credentials'] as const);

function defineTool(
  name: string,
  group: ToolGroup,
  description: string,
  requiredProfileFeatures: readonly string[],
  handler: (args: Record<string, unknown>, ctx?: CoreContext) => Promise<unknown>,
): ToolDefinition {
  const inputSchema = TOOL_INPUT_SCHEMAS[name];
  return {
    name,
    group,
    description,
    inputSchema,
    requiredCapabilities: CREDENTIALS_CAPABILITY,
    requiredProfileFeatures: Object.freeze([...requiredProfileFeatures]),
    async execute(input: unknown, ctx?: CoreContext): Promise<ToolResult> {
      try {
        const args = validateToolInput(name, input, inputSchema);
        const rawValue = await handler(args, ctx);
        const value = redactToolValue(rawValue, {
          knownSecrets: ctx?.credential?.token ? [ctx.credential.token] : undefined,
        });
        return { ok: true, value };
      } catch (err) {
        return toToolResultError(err, ctx?.credential?.token);
      }
    },
  };
}

export function buildCoreToolDefinitions(services: JiraServiceLayer): ToolDefinition[] {
  return [
    defineTool(
      'jira_search_issues',
      'read',
      'Search Jira issues by projectKey or JQL with lightweight default fields (9 base fields) and pagination.',
      ['search'],
      (args, ctx) =>
        services.searchIssues(
          {
            scope: args.scope as JiraQueryScope,
            maxResults: args.maxResults as number | undefined,
            startAt: args.startAt as number | undefined,
            fields: args.fields as string[] | undefined,
            connection: args.connection as string | undefined,
          },
          ctx,
        ),
    ),
    defineTool(
      'jira_get_issue',
      'read',
      'Get Jira issue details including description, attachments, extended system fields, and non-empty custom fields.',
      ['issue.read'],
      (args, ctx) =>
        services.getIssue(
          args.key as string,
          args.fields as string[] | undefined,
          ctx,
          args.connection as string | undefined,
        ),
    ),
    defineTool(
      'jira_get_comments',
      'read',
      'List comments on a Jira issue (up to 200 comments in chronological order).',
      ['comment.read'],
      (args, ctx) =>
        services.getComments(
          args.key as string,
          ctx,
          args.connection as string | undefined,
        ),
    ),
    defineTool(
      'jira_add_comment',
      'write',
      'Add a plain-text / Jira wiki-compatible comment (1..32767 chars, non-whitespace) to a Jira issue, optionally uploading 1..10 attachments in the same call and auto-appending wiki references.',
      ['comment.write'],
      (args, ctx) =>
        services.addComment(
          args.key as string,
          args.body as string,
          ctx,
          args.connection as string | undefined,
          args.attachments !== undefined
            ? {
                attachments: args.attachments as readonly AttachmentInput[],
                appendAttachmentRefs: args.appendAttachmentRefs as boolean | undefined,
              }
            : undefined,
        ),
    ),
    defineTool(
      'jira_issue_attachment',
      'write',
      'Manage Jira issue attachments via action: "add" (default, upload 1..10 files via filePath or contentBase64 + filename), "list" (list issue attachments metadata by key), or "delete" (delete an attachment by attachmentId).',
      ['attachment.write', 'issue.read'],
      (args, ctx) => {
        const action = (args.action as AttachmentAction | undefined) ?? 'add';
        const connection = args.connection as string | undefined;
        if (action === 'list') {
          if (args.attachmentId !== undefined) {
            throw new JiraBridgeError(
              'validation',
              'attachmentId is not allowed when action is "list"',
            );
          }
          return services.listAttachments(args.key as string, ctx, connection);
        }
        if (action === 'delete') {
          return services.deleteAttachment(args.attachmentId as string, ctx, connection);
        }
        if (args.attachmentId !== undefined) {
          throw new JiraBridgeError(
            'validation',
            'attachmentId is not allowed when action is "add"',
          );
        }
        return services.addAttachments(
          args.key as string,
          args.attachments as readonly AttachmentInput[],
          ctx,
          connection,
        );
      },
    ),
    defineTool(
      'jira_get_worklogs',
      'read',
      'List worklogs on a Jira issue (up to 200 entries).',
      ['worklog.read'],
      (args, ctx) =>
        services.getWorklogs(
          args.key as string,
          ctx,
          args.connection as string | undefined,
        ),
    ),
    defineTool(
      'jira_add_worklog',
      'write',
      'Log work directly on a Jira issue without pre-fetching worklogs or issue details. Provide either timeSpent (e.g. "2h 30m") or timeSpentSeconds, plus optional started timestamp, comment (stored on the worklog only, NOT as an issue comment), adjustEstimate (auto|leave|new|manual), and visibility.',
      ['worklog.write'],
      (args, ctx) =>
        services.addWorklog(
          args.key as string,
          {
            ...(args.timeSpent !== undefined ? { timeSpent: args.timeSpent as string } : {}),
            ...(args.timeSpentSeconds !== undefined
              ? { timeSpentSeconds: args.timeSpentSeconds as number }
              : {}),
            ...(args.started !== undefined ? { started: args.started as string } : {}),
            ...(args.comment !== undefined ? { comment: args.comment as string } : {}),
            ...(args.adjustEstimate !== undefined
              ? { adjustEstimate: args.adjustEstimate as AddWorklogInput['adjustEstimate'] }
              : {}),
            ...(args.newEstimate !== undefined ? { newEstimate: args.newEstimate as string } : {}),
            ...(args.reduceBy !== undefined ? { reduceBy: args.reduceBy as string } : {}),
            ...(args.visibility !== undefined
              ? { visibility: args.visibility as AddWorklogInput['visibility'] }
              : {}),
          },
          ctx,
          args.connection as string | undefined,
        ),
    ),
    defineTool(
      'jira_get_transitions',
      'read',
      'Get available workflow transitions for a Jira issue, including requiredFields and all screenFields metadata.',
      ['transition.read'],
      (args, ctx) =>
        services.getTransitions(
          args.key as string,
          ctx,
          args.connection as string | undefined,
        ),
    ),
    defineTool(
      'jira_transition_issue',
      'write',
      'Transition a Jira issue to another workflow status with optional screen fields, an optional transition comment (1..32767 chars, non-whitespace), and optional attachments (1..10 files uploaded after local transition validation). Common field shapes: resolution={ name: "Done" } or { id: "10000" }, priority={ name: "High" }, option={ value: "Yes" }, user={ name: "alice" }, array=[{ name: "v1.0" }] or ["labelA"].',
      ['transition.write'],
      (args, ctx) =>
        services.transitionIssue(
          args.key as string,
          args.transitionId as string,
          args.fields as Record<string, unknown> | undefined,
          ctx,
          args.connection as string | undefined,
          args.comment as string | undefined,
          args.attachments !== undefined
            ? {
                attachments: args.attachments as readonly AttachmentInput[],
                appendAttachmentRefs: args.appendAttachmentRefs as boolean | undefined,
              }
            : undefined,
        ),
    ),
    defineTool(
      'jira_assign_issue',
      'write',
      'Assign a Jira issue to a specified Jira username (User.name on DC) or to the current user (toCurrentUser: true). Unassign is not supported.',
      ['issue.assign'],
      (args, ctx) =>
        services.assignIssue(
          args.key as string,
          {
            ...(args.user !== undefined ? { user: args.user as string } : {}),
            ...(args.toCurrentUser !== undefined
              ? { toCurrentUser: args.toCurrentUser as true }
              : {}),
          } satisfies AssignIssueInput,
          ctx,
          args.connection as string | undefined,
        ),
    ),
    defineTool(
      'jira_search_users',
      'read',
      'Search Jira users by username/display query (minimum 2 characters, default 20, max 50).',
      ['user.search'],
      (args, ctx) =>
        services.searchUsers(
          args.query as string,
          args.maxResults as number | undefined,
          ctx,
          args.connection as string | undefined,
        ),
    ),
    defineTool(
      'jira_get_myself',
      'read',
      'Get the currently authenticated Jira user profile.',
      ['user.myself'],
      (args, ctx) =>
        services.getMyself(ctx, args.connection as string | undefined),
    ),
    defineTool(
      'jira_list_projects',
      'metadata',
      'List Jira projects accessible to the authenticated user.',
      ['metadata.projects'],
      (args, ctx) =>
        services.listProjects(ctx, args.connection as string | undefined),
    ),
    defineTool(
      'jira_list_statuses',
      'metadata',
      'List Jira statuses globally or for a specific projectKey (deduplicated by status id).',
      ['metadata.statuses'],
      (args, ctx) =>
        services.listStatuses(
          args.projectKey as string | undefined,
          ctx,
          args.connection as string | undefined,
        ),
    ),
    defineTool(
      'jira_list_fields',
      'metadata',
      'List Jira system and custom fields and refresh the field catalog cache.',
      ['metadata.fields'],
      (args, ctx) =>
        services.listFields(ctx, args.connection as string | undefined),
    ),
    defineTool(
      'jira_list_issuetypes',
      'metadata',
      'List Jira issue types.',
      ['metadata.issuetypes'],
      (args, ctx) =>
        services.listIssueTypes(ctx, args.connection as string | undefined),
    ),
    defineTool(
      'jira_get_createmeta',
      'metadata',
      'Get create metadata (fields, required flags, schema types) for a projectKey and issueTypeId.',
      ['metadata.createmeta'],
      (args, ctx) =>
        services.getCreateMeta(
          args.projectKey as string,
          args.issueTypeId as string,
          ctx,
          args.connection as string | undefined,
        ),
    ),
    defineTool(
      'jira_list_versions',
      'metadata',
      'List project release versions with pagination (startAt, maxResults) and status filtering (unreleased, released, archived, all). Returns a paginated Page<ProjectVersion>.',
      ['metadata.versions'],
      (args, ctx) =>
        services.listVersions(
          args.projectKey as string,
          {
            ...(args.status !== undefined ? { status: args.status as ListVersionsOptions['status'] } : {}),
            ...(args.startAt !== undefined ? { startAt: args.startAt as number } : {}),
            ...(args.maxResults !== undefined ? { maxResults: args.maxResults as number } : {}),
          },
          ctx,
          args.connection as string | undefined,
        ),
    ),
    defineTool(
      'jira_get_version_counts',
      'read',
      'Get aggregated issue counts for a Jira version (fixed, unresolved, resolved, affected).',
      ['metadata.versionCounts'],
      (args, ctx) =>
        services.getVersionCounts(
          args.versionId as string,
          ctx,
          args.connection as string | undefined,
        ),
    ),
    defineTool(
      'jira_get_activity',
      'read',
      'Get recent activity events (created, change, comment) for a projectKey or JQL scope, ordered by updated DESC. Supports startAt (default 0), maxIssues (default 15, max 30), maxEvents (default 100, max 500) and types filtering; returns items, nextStartAt, watermark and hasMore.',
      ['activity.read'],
      (args, ctx) =>
        services.getActivity(
          args.scope as JiraQueryScope,
          {
            ...(args.startAt !== undefined ? { startAt: args.startAt as number } : {}),
            ...(args.maxIssues !== undefined ? { maxIssues: args.maxIssues as number } : {}),
            ...(args.maxEvents !== undefined ? { maxEvents: args.maxEvents as number } : {}),
            ...(args.types !== undefined
              ? { types: args.types as GetActivityOptions['types'] }
              : {}),
          },
          ctx,
          args.connection as string | undefined,
        ),
    ),
  ];
}

export function createToolRegistry(definitions: ToolDefinition[]): ToolRegistry {
  const ordered = Object.freeze([...definitions]);
  const byName = new Map<string, ToolDefinition>(ordered.map((d) => [d.name, d]));

  return {
    list(): ToolDefinition[] {
      return [...ordered];
    },
    get(name: string): ToolDefinition | undefined {
      return byName.get(name);
    },
    select(policy: ToolSelectionPolicy): ToolDefinition[] {
      if (policy.mode === 'all') {
        return [...ordered];
      }
      const allowSet = new Set(policy.enabledTools);
      return ordered.filter((d) => allowSet.has(d.name));
    },
  };
}
