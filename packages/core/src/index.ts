import type { CoreOptions, JiraCore } from './dto/types.js';
import { createJiraServices } from './services/jiraServices.js';
import { buildCoreToolDefinitions, createToolRegistry } from './tools/registry.js';

export type {
  ActivityChange,
  ActivityEvent,
  ActivityEventType,
  ActivityIssueRecord,
  ActivityPage,
  ActivityRawChangeItem,
  ActivityRawComment,
  ActivityRawHistory,
  ActivitySearchPage,
  ActivitySearchRequest,
  AddCommentOptions,
  AddWorklogInput,
  AssignIssueInput,
  Attachment,
  AttachmentInput,
  AttachmentSecurityOptions,
  Comment,
  CommentWithAttachments,
  ConfigStore,
  CoreContext,
  CoreOptions,
  CorePorts,
  CreateIssueInput,
  CreateMeta,
  CredentialsProvider,
  ErrorCode,
  FetchLike,
  Field,
  FieldMeta,
  FieldOption,
  GetActivityOptions,
  Issue,
  IssueFieldValue,
  IssueType,
  JiraApiProfile,
  JiraBridgeErrorShape,
  JiraConnectionConfig,
  JiraCore,
  JiraCredential,
  JiraQueryScope,
  JsonSchema,
  ListVersionsOptions,
  ListVersionsRequest,
  Logger,
  NormalizedSearchRequest,
  Page,
  PreparedAttachment,
  Priority,
  Project,
  ProjectVersion,
  SearchIssuesInput,
  Status,
  TimeTracking,
  ToolDefinition,
  ToolGroup,
  ToolRegistry,
  ToolResult,
  ToolSelectionPolicy,
  Transition,
  TransitionIssueOptions,
  TransitionIssueResult,
  User,
  VersionIssueCounts,
  VersionStatusFilter,
  Worklog,
  WorklogAdjustEstimate,
  WorklogVisibility,
} from './dto/types.js';

export { JiraBridgeError, sanitizeSecret, toJiraBridgeError, toToolResultError } from './errors/index.js';
export {
  BASE_URL_REGEX,
  CONNECTION_NAME_REGEX,
  DEFAULT_TIMEOUT_MS,
  MAX_TIMEOUT_MS,
  MIN_TIMEOUT_MS,
  assertSupportedProfile,
  noopLogger,
  normalizeBaseUrl,
  validateConnectionConfig,
} from './ports/index.js';
export {
  DETAIL_BASE_FIELDS,
  ACTIVITY_MIN_FIELDS,
  EXTENDED_SYSTEM_FIELDS,
  LEXORANK_CUSTOM_TYPE,
  LIST_BASE_FIELDS,
  normalizeActivityIssue,
  normalizeProjectVersion,
  normalizeVersionCounts,
  dedupeStatuses,
  isSupportedTransitionFieldType,
  formatJiraStartedTimestamp,
  normalizeAttachment,
  normalizeComment,
  normalizeFieldMeta,
  normalizeFieldValue,
  normalizeIssue,
  normalizeStatus,
  normalizeTimeTracking,
  normalizeTransition,
  normalizeUser,
  normalizeWorklog,
} from './profile/normalizers.js';
export {
  ACTIVITY_EVENT_TYPES,
  ACTIVITY_FOCUS_FIELDS,
  DEFAULT_ACTIVITY_MAX_EVENTS,
  DEFAULT_ACTIVITY_MAX_ISSUES,
  MAX_ACTIVITY_MAX_EVENTS,
  MAX_ACTIVITY_MAX_ISSUES,
  flattenActivityEvents,
} from './services/activity.js';
export {
  DEFAULT_VERSIONS_MAX_RESULTS,
  MAX_VERSIONS_MAX_RESULTS,
} from './services/jiraServices.js';
export {
  MAX_ATTACHMENTS_PER_CALL,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_FILENAME_LENGTH,
  appendAttachmentReferences,
  decodeAttachmentBase64,
  inferAttachmentMimeType,
  prepareAttachments,
  sanitizeAttachmentFilename,
  validateMimeType,
} from './services/attachments.js';
export {
  createDcV821Profile,
  MAX_COMMENTS_LIMIT,
  MAX_WORKLOGS_LIMIT,
  MAX_SEARCH_TIMEOUT_MS,
  MAX_VERSION_SCAN_PAGES,
  VERSION_SCAN_PAGE_SIZE,
} from './profile/dcV821Profile.js';
export {
  ISSUE_KEY_REGEX,
  MAX_JQL_LENGTH,
  PROJECT_KEY_REGEX,
  escapeJqlLiteral,
  normalizeScope,
  stripTrailingOrderBy,
} from './query/scope.js';
export { DEFAULT_FIELD_CACHE_TTL_MS, FieldCatalogCache } from './query/fieldCache.js';
export { TOOL_INPUT_SCHEMAS } from './tools/schemas.js';
export { validateToolInput } from './tools/schemaValidator.js';
export { createToolRegistry } from './tools/registry.js';
export {
  mockEnvironmentText,
  redactSensitiveText,
  redactToolValue,
  type MockEnvironmentOptions,
  type RedactOptions,
} from './security/redactor.js';

export function createJiraCore(options: CoreOptions = {}): JiraCore {
  const services = createJiraServices(options);
  const tools = createToolRegistry(buildCoreToolDefinitions(services));

  return {
    tools,
    searchIssues: (input, ctx) => services.searchIssues(input, ctx),
    getIssue: (key, fields, ctx) => services.getIssue(key, fields, ctx),
    getComments: (key, ctx) => services.getComments(key, ctx),
    addComment: (key, body, ctx, opts) => services.addComment(key, body, ctx, undefined, opts),
    addAttachments: (key, attachments, ctx) => services.addAttachments(key, attachments, ctx),
    getWorklogs: (key, ctx) => services.getWorklogs(key, ctx),
    addWorklog: (key, input, ctx) => services.addWorklog(key, input, ctx),
    getTransitions: (key, ctx) => services.getTransitions(key, ctx),
    transitionIssue: (key, transitionId, fields, ctx, comment, opts) =>
      services.transitionIssue(key, transitionId, fields, ctx, undefined, comment, opts),
    assignIssue: (key, input, ctx) => services.assignIssue(key, input, ctx),
    searchUsers: (query, maxResults, ctx) => services.searchUsers(query, maxResults, ctx),
    getMyself: (ctx) => services.getMyself(ctx),
    listProjects: (ctx) => services.listProjects(ctx),
    listStatuses: (projectKey, ctx) => services.listStatuses(projectKey, ctx),
    listFields: (ctx) => services.listFields(ctx),
    listIssueTypes: (ctx) => services.listIssueTypes(ctx),
    getCreateMeta: (projectKey, issueTypeId, ctx) =>
      services.getCreateMeta(projectKey, issueTypeId, ctx),
    listVersions: (projectKey, opts, ctx) => services.listVersions(projectKey, opts, ctx),
    getVersionCounts: (versionId, ctx) => services.getVersionCounts(versionId, ctx),
    getActivity: (scope, opts, ctx) => services.getActivity(scope, opts, ctx),
    createIssue: (input, ctx) => services.createIssue(input, ctx),
  };
}
