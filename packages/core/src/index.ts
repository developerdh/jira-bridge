import type { CoreOptions, JiraCore } from './dto/types.js';
import { createJiraServices } from './services/jiraServices.js';
import { buildCoreToolDefinitions, createToolRegistry } from './tools/registry.js';

export type {
  AssignIssueInput,
  Attachment,
  Comment,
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
  Logger,
  NormalizedSearchRequest,
  Page,
  Priority,
  Project,
  SearchIssuesInput,
  Status,
  ToolDefinition,
  ToolGroup,
  ToolRegistry,
  ToolResult,
  ToolSelectionPolicy,
  Transition,
  User,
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
  EXTENDED_SYSTEM_FIELDS,
  LEXORANK_CUSTOM_TYPE,
  LIST_BASE_FIELDS,
  dedupeStatuses,
  isSupportedTransitionFieldType,
  normalizeAttachment,
  normalizeComment,
  normalizeFieldMeta,
  normalizeFieldValue,
  normalizeIssue,
  normalizeStatus,
  normalizeTransition,
  normalizeUser,
} from './profile/normalizers.js';
export { createDcV821Profile, MAX_COMMENTS_LIMIT, MAX_SEARCH_TIMEOUT_MS } from './profile/dcV821Profile.js';
export {
  ISSUE_KEY_REGEX,
  MAX_JQL_LENGTH,
  PROJECT_KEY_REGEX,
  escapeJqlLiteral,
  normalizeScope,
} from './query/scope.js';
export { DEFAULT_FIELD_CACHE_TTL_MS, FieldCatalogCache } from './query/fieldCache.js';
export { TOOL_INPUT_SCHEMAS } from './tools/schemas.js';
export { validateToolInput } from './tools/schemaValidator.js';
export { createToolRegistry } from './tools/registry.js';
export {
  redactSensitiveText,
  redactToolValue,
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
    addComment: (key, body, ctx) => services.addComment(key, body, ctx),
    getTransitions: (key, ctx) => services.getTransitions(key, ctx),
    transitionIssue: (key, transitionId, fields, ctx, comment) =>
      services.transitionIssue(key, transitionId, fields, ctx, undefined, comment),
    assignIssue: (key, input, ctx) => services.assignIssue(key, input, ctx),
    searchUsers: (query, maxResults, ctx) => services.searchUsers(query, maxResults, ctx),
    getMyself: (ctx) => services.getMyself(ctx),
    listProjects: (ctx) => services.listProjects(ctx),
    listStatuses: (projectKey, ctx) => services.listStatuses(projectKey, ctx),
    listFields: (ctx) => services.listFields(ctx),
    listIssueTypes: (ctx) => services.listIssueTypes(ctx),
    getCreateMeta: (projectKey, issueTypeId, ctx) =>
      services.getCreateMeta(projectKey, issueTypeId, ctx),
    createIssue: (input, ctx) => services.createIssue(input, ctx),
  };
}
