export type ErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'not-found'
  | 'validation'
  | 'capability_unavailable'
  | 'rate-limited'
  | 'server-error'
  | 'network'
  | 'internal';

export interface JiraBridgeErrorShape {
  code: ErrorCode;
  message: string;
  detail?: unknown;
}

export type ToolGroup = 'read' | 'write' | 'metadata';

export type ToolResult =
  | { ok: true; value: unknown }
  | { ok: false; error: JiraBridgeErrorShape };

export interface JsonSchema {
  [key: string]: unknown;
}

export interface JiraConnectionConfig {
  name: string;
  baseUrl: string;
  apiVersion?: 'dc-v8.21' | (string & {});
  deploymentMode?: 'dc' | 'cloud' | (string & {});
  timeoutMs: number;
  authRef?: string;
}

export interface JiraCredential {
  type: 'pat';
  token: string;
  boundBaseUrl?: string;
}

export interface CoreContext {
  connectionName?: string;
  connection?: JiraConnectionConfig;
  credential?: JiraCredential;
  requestScope?: unknown;
}

export interface CredentialsProvider {
  resolve(connectionName?: string, requestScope?: unknown): Promise<JiraCredential | undefined>;
}

export interface ConfigStore {
  getConnection(name: string): Promise<JiraConnectionConfig | undefined>;
  listConnections(): Promise<JiraConnectionConfig[]>;
  getDefaultConnectionName(): Promise<string | undefined>;
}

export interface Logger {
  debug(message: string, meta?: unknown): void;
  info(message: string, meta?: unknown): void;
  warn(message: string, meta?: unknown): void;
  error(message: string, meta?: unknown): void;
}

export interface CorePorts {
  credentials?: CredentialsProvider;
  config?: ConfigStore;
  logger?: Logger;
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface AttachmentSecurityOptions {
  /** Maximum bytes per uploaded file (default 20 MiB). */
  maxFileBytes?: number;
  /** Maximum number of files per single tool call (default 10). */
  maxFilesPerCall?: number;
  /** Disallow local `filePath` disk reads (e.g. non-loopback remote MCP server mode). */
  disallowLocalFilePaths?: boolean;
  /** Optional allowed root directories when resolving `filePath` (enforced via realpath). */
  allowedFileRoots?: readonly string[];
}

export interface CoreOptions extends CorePorts {
  fetch?: FetchLike;
  fieldCacheTtlMs?: number;
  now?: () => number;
  attachments?: AttachmentSecurityOptions;
}

export type JiraQueryScope =
  | { projectKey: string; jql?: undefined }
  | { jql: string; projectKey?: undefined }
  | { projectKey?: string; jql?: string };

export interface NormalizedSearchRequest {
  jql: string;
  fields?: string[];
  startAt: number;
  maxResults: number;
}

export interface Priority {
  id: string;
  name: string;
}

export interface FieldOption {
  id?: string;
  value: string;
}

export interface FieldMeta {
  id: string;
  name: string;
  required: boolean;
  schemaType: string;
  schemaItems?: string;
  schemaSystem?: string;
  allowedValues?: FieldOption[];
  hasDefaultValue?: boolean;
  operations?: string[];
  supported: boolean;
}

export interface Status {
  id: string;
  name: string;
  statusCategory: 'TODO' | 'IN_PROGRESS' | 'DONE' | 'UNKNOWN';
  statusCategoryKey?: string;
}

export interface Transition {
  id: string;
  name: string;
  to: Status;
  hasScreen: boolean;
  requiredFields: FieldMeta[];
  screenFields: FieldMeta[];
}

export interface User {
  id: string;
  name: string;
  displayName: string;
  emailAddress?: string;
}

export interface Project {
  id: string;
  key: string;
  name: string;
}

export interface Field {
  id: string;
  name: string;
  custom: boolean;
  schemaType?: string;
}

export interface IssueType {
  id: string;
  name: string;
}

export interface Attachment {
  id: string;
  filename: string;
  size: number;
  mimeType: string;
  created: string;
  content: string;
}

export type AttachmentAction = 'add' | 'list' | 'delete';

export interface DeleteAttachmentResult {
  deleted: true;
  attachmentId: string;
}

export interface AttachmentInput {
  /** Local filesystem path to upload (mutually exclusive with contentBase64). */
  filePath?: string;
  /** Base64-encoded file bytes (mutually exclusive with filePath; requires filename). */
  contentBase64?: string;
  /** Filename override (required when using contentBase64; defaults to basename(filePath)). */
  filename?: string;
  /** Optional MIME type hint (defaults to extension-inferred MIME or application/octet-stream). */
  mimeType?: string;
}

export interface PreparedAttachment {
  filename: string;
  mimeType: string;
  data: Uint8Array;
}

export interface AddCommentOptions {
  attachments?: readonly AttachmentInput[];
  appendAttachmentRefs?: boolean;
}

export interface CommentWithAttachments extends Comment {
  uploadedAttachments?: Attachment[];
}

export interface TransitionIssueOptions {
  attachments?: readonly AttachmentInput[];
  appendAttachmentRefs?: boolean;
}

export interface TransitionIssueResult {
  uploadedAttachments: Attachment[];
}

export interface Comment {
  id: string;
  author?: User;
  body: string;
  bodyFormat?: 'plain' | 'wiki' | 'adf';
  created: string;
  updated: string;
}

export interface TimeTracking {
  originalEstimate?: string;
  remainingEstimate?: string;
  timeSpent?: string;
  originalEstimateSeconds?: number;
  remainingEstimateSeconds?: number;
  timeSpentSeconds?: number;
}

export interface WorklogVisibility {
  type: 'group' | 'role';
  value: string;
}

export interface Worklog {
  id: string;
  author?: User;
  updateAuthor?: User;
  comment: string;
  commentFormat?: 'plain' | 'wiki' | 'adf';
  created: string;
  updated: string;
  started: string;
  timeSpent: string;
  timeSpentSeconds: number;
  visibility?: WorklogVisibility;
}

export type WorklogAdjustEstimate = 'auto' | 'leave' | 'new' | 'manual';

export interface AddWorklogInput {
  timeSpent?: string;
  timeSpentSeconds?: number;
  started?: string;
  comment?: string;
  adjustEstimate?: WorklogAdjustEstimate;
  newEstimate?: string;
  reduceBy?: string;
  visibility?: WorklogVisibility;
}

export interface IssueFieldValue {
  id: string;
  name: string;
  custom: boolean;
  schemaType?: string;
  value: unknown;
}

export interface Issue {
  key: string;
  id: string;
  summary: string;
  description?: string;
  descriptionFormat?: 'plain' | 'wiki' | 'adf';
  status: Status;
  issueType: IssueType;
  priority?: Priority;
  assignee?: User;
  reporter?: User;
  created: string;
  updated: string;
  labels: string[];
  fields: Record<string, IssueFieldValue>;
  attachments?: Attachment[];
  timeTracking?: TimeTracking;
}

export interface CreateMeta {
  projectKey: string;
  issueTypeId: string;
  fields: FieldMeta[];
}

export interface ProjectVersion {
  id: string;
  name: string;
  released: boolean;
  archived: boolean;
  overdue: boolean;
  description?: string;
  startDate?: string;
  releaseDate?: string;
}

export type VersionStatusFilter = 'unreleased' | 'released' | 'archived' | 'all';

export interface ListVersionsOptions {
  status?: VersionStatusFilter;
  startAt?: number;
  maxResults?: number;
}

export interface ListVersionsRequest {
  projectKey: string;
  status: VersionStatusFilter;
  startAt: number;
  maxResults: number;
}

export interface VersionIssueCounts {
  issuesFixedCount: number;
  issuesUnresolvedCount: number;
  issuesResolvedCount: number;
  issuesAffectedCount: number;
}

export type ActivityEventType = 'created' | 'change' | 'comment';

export interface ActivityChange {
  field: string;
  from?: string;
  to?: string;
}

export interface ActivityEvent {
  id: string;
  type: ActivityEventType;
  issueKey: string;
  issueSummary: string;
  timestamp: string;
  author?: User;
  fields?: string[];
  changes?: ActivityChange[];
  body?: string;
}

export interface GetActivityOptions {
  startAt?: number;
  maxIssues?: number;
  maxEvents?: number;
  types?: ActivityEventType[];
}

export interface ActivityPage {
  items: ActivityEvent[];
  nextStartAt: number;
  watermark?: string;
  hasMore: boolean;
}

export interface ActivityRawChangeItem {
  field?: string;
  fieldId?: string;
  from?: string | null;
  fromString?: string | null;
  to?: string | null;
  toDisplay?: string | null;
}

export interface ActivityRawHistory {
  id: string;
  created: string;
  author?: User;
  items: ActivityRawChangeItem[];
}

export interface ActivityRawComment {
  id: string;
  body: string;
  created: string;
  author?: User;
}

export interface ActivityIssueRecord {
  key: string;
  summary: string;
  created: string;
  updated: string;
  creator?: User;
  fields: Record<string, unknown>;
  histories: ActivityRawHistory[];
  comments: ActivityRawComment[];
}

export interface ActivitySearchRequest {
  jql: string;
  startAt: number;
  maxResults: number;
}

export interface ActivitySearchPage {
  items: ActivityIssueRecord[];
  total: number;
  startAt: number;
  maxResults: number;
}

export interface Page<T> {
  items: T[];
  total: number;
  startAt: number;
  maxResults: number;
  hasMore: boolean;
}

export interface ToolDefinition {
  name: string;
  group: ToolGroup;
  description: string;
  inputSchema: JsonSchema;
  requiredCapabilities: ReadonlyArray<'credentials'>;
  requiredProfileFeatures: ReadonlyArray<string>;
  execute(input: unknown, ctx?: CoreContext): Promise<ToolResult>;
}

export type ToolSelectionPolicy =
  | { mode: 'all' }
  | { mode: 'allowlist'; enabledTools: string[] };

export interface ToolRegistry {
  list(): ToolDefinition[];
  get(name: string): ToolDefinition | undefined;
  select(policy: ToolSelectionPolicy): ToolDefinition[];
}

export interface JiraApiProfile {
  readonly id: 'dc-v8.21' | (string & {});
  authHeader(credential: JiraCredential): Record<string, string>;
  searchIssues(req: NormalizedSearchRequest, ctx: CoreContext): Promise<Page<Issue>>;
  getIssue(key: string, fields: string[] | undefined, ctx: CoreContext): Promise<Issue>;
  getComments(key: string, ctx: CoreContext): Promise<Comment[]>;
  addComment(key: string, body: string, ctx: CoreContext): Promise<Comment>;
  addAttachments(
    key: string,
    files: readonly PreparedAttachment[],
    ctx: CoreContext,
  ): Promise<Attachment[]>;
  listAttachments(key: string, ctx: CoreContext): Promise<Attachment[]>;
  deleteAttachment(attachmentId: string, ctx: CoreContext): Promise<void>;
  getWorklogs(key: string, ctx: CoreContext): Promise<Worklog[]>;
  addWorklog(key: string, input: AddWorklogInput, ctx: CoreContext): Promise<Worklog>;
  getTransitions(key: string, ctx: CoreContext): Promise<Transition[]>;
  transition(
    key: string,
    transitionId: string,
    fields: Record<string, unknown> | undefined,
    ctx: CoreContext,
    comment?: string,
  ): Promise<void>;
  assign(key: string, user: string, ctx: CoreContext): Promise<void>;
  getProjects(ctx: CoreContext): Promise<Project[]>;
  getStatuses(projectKey: string | undefined, ctx: CoreContext): Promise<Status[]>;
  searchUsers(query: string, maxResults: number | undefined, ctx: CoreContext): Promise<User[]>;
  getMyself(ctx: CoreContext): Promise<User>;
  getFields(ctx: CoreContext): Promise<Field[]>;
  getIssueTypes(ctx: CoreContext): Promise<IssueType[]>;
  getCreateMeta(projectKey: string, issueTypeId: string, ctx: CoreContext): Promise<CreateMeta>;
  listVersions(req: ListVersionsRequest, ctx: CoreContext): Promise<Page<ProjectVersion>>;
  getVersionCounts(versionId: string, ctx: CoreContext): Promise<VersionIssueCounts>;
  searchActivity(req: ActivitySearchRequest, ctx: CoreContext): Promise<ActivitySearchPage>;
}

export interface SearchIssuesInput {
  scope: JiraQueryScope;
  maxResults?: number;
  startAt?: number;
  fields?: string[];
  connection?: string;
}

export interface AssignIssueInput {
  user?: string;
  toCurrentUser?: true;
}

export interface CreateIssueInput {
  projectKey: string;
  issueTypeId: string;
  summary: string;
  fields?: Record<string, unknown>;
}

export interface JiraCore {
  tools: ToolRegistry;
  searchIssues(input: SearchIssuesInput, ctx?: CoreContext): Promise<Page<Issue>>;
  getIssue(key: string, fields?: string[], ctx?: CoreContext): Promise<Issue>;
  getComments(key: string, ctx?: CoreContext): Promise<Comment[]>;
  addComment(
    key: string,
    body: string,
    ctx?: CoreContext,
    opts?: AddCommentOptions,
  ): Promise<CommentWithAttachments>;
  addAttachments(
    key: string,
    attachments: readonly AttachmentInput[],
    ctx?: CoreContext,
  ): Promise<Attachment[]>;
  listAttachments(key: string, ctx?: CoreContext): Promise<Attachment[]>;
  deleteAttachment(attachmentId: string, ctx?: CoreContext): Promise<DeleteAttachmentResult>;
  getWorklogs(key: string, ctx?: CoreContext): Promise<Worklog[]>;
  addWorklog(key: string, input: AddWorklogInput, ctx?: CoreContext): Promise<Worklog>;
  getTransitions(key: string, ctx?: CoreContext): Promise<Transition[]>;
  transitionIssue(
    key: string,
    transitionId: string,
    fields?: Record<string, unknown>,
    ctx?: CoreContext,
    comment?: string,
    opts?: TransitionIssueOptions,
  ): Promise<TransitionIssueResult | void>;
  assignIssue(key: string, input: AssignIssueInput, ctx?: CoreContext): Promise<void>;
  searchUsers(query: string, maxResults?: number, ctx?: CoreContext): Promise<User[]>;
  getMyself(ctx?: CoreContext): Promise<User>;
  listProjects(ctx?: CoreContext): Promise<Project[]>;
  listStatuses(projectKey?: string, ctx?: CoreContext): Promise<Status[]>;
  listFields(ctx?: CoreContext): Promise<Field[]>;
  listIssueTypes(ctx?: CoreContext): Promise<IssueType[]>;
  getCreateMeta(projectKey: string, issueTypeId: string, ctx?: CoreContext): Promise<CreateMeta>;
  listVersions(
    projectKey: string,
    opts?: ListVersionsOptions,
    ctx?: CoreContext,
  ): Promise<Page<ProjectVersion>>;
  getVersionCounts(versionId: string, ctx?: CoreContext): Promise<VersionIssueCounts>;
  getActivity(
    scope: JiraQueryScope,
    opts?: GetActivityOptions,
    ctx?: CoreContext,
  ): Promise<ActivityPage>;
  createIssue(input: CreateIssueInput, ctx?: CoreContext): Promise<Issue>;
}
