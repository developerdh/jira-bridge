import type {
  ActivityEventType,
  ActivityPage,
  AddCommentOptions,
  AddWorklogInput,
  AssignIssueInput,
  Attachment,
  AttachmentInput,
  Comment,
  CommentWithAttachments,
  CoreContext,
  CoreOptions,
  CreateIssueInput,
  CreateMeta,
  DeleteAttachmentResult,
  Field,
  GetActivityOptions,
  Issue,
  IssueType,
  ListVersionsOptions,
  Page,
  Project,
  ProjectVersion,
  SearchIssuesInput,
  Status,
  Transition,
  TransitionIssueOptions,
  TransitionIssueResult,
  User,
  VersionIssueCounts,
  Worklog,
} from '../dto/types.js';
import { JiraBridgeError, toJiraBridgeError } from '../errors/index.js';
import { resolveExecutionContext } from '../ports/index.js';
import { createDcV821Profile, type InternalDcV821Profile } from '../profile/dcV821Profile.js';
import {
  formatJiraStartedTimestamp,
  toPublicField,
  type FieldCatalogEntry,
} from '../profile/normalizers.js';
import { FieldCatalogCache, validateExplicitFields } from '../query/fieldCache.js';
import {
  assertValidIssueKey,
  assertValidProjectKey,
  normalizeScope,
  stripTrailingOrderBy,
} from '../query/scope.js';
import {
  ACTIVITY_EVENT_TYPES,
  DEFAULT_ACTIVITY_MAX_EVENTS,
  DEFAULT_ACTIVITY_MAX_ISSUES,
  MAX_ACTIVITY_MAX_EVENTS,
  MAX_ACTIVITY_MAX_ISSUES,
  flattenActivityEvents,
} from './activity.js';
import {
  appendAttachmentReferences,
  assertValidAttachmentId,
  prepareAttachments,
} from './attachments.js';
import { validateTransitionLocally } from './transitionValidator.js';

export const DEFAULT_SEARCH_MAX_RESULTS = 30;
export const MAX_SEARCH_RESULTS = 100;
export const DEFAULT_USER_SEARCH_MAX_RESULTS = 20;
export const MAX_USER_SEARCH_RESULTS = 50;
export const MIN_USER_SEARCH_QUERY_LEN = 2;
export const MAX_COMMENT_LENGTH = 32767;
export const DEFAULT_VERSIONS_MAX_RESULTS = 20;
export const MAX_VERSIONS_MAX_RESULTS = 100;

export interface JiraServiceLayer {
  searchIssues(input: SearchIssuesInput, ctx?: CoreContext): Promise<Page<Issue>>;
  getIssue(key: string, fields?: string[], ctx?: CoreContext, connection?: string): Promise<Issue>;
  getComments(key: string, ctx?: CoreContext, connection?: string): Promise<Comment[]>;
  addComment(
    key: string,
    body: string,
    ctx?: CoreContext,
    connection?: string,
    opts?: AddCommentOptions,
  ): Promise<CommentWithAttachments>;
  addAttachments(
    key: string,
    attachments: readonly AttachmentInput[],
    ctx?: CoreContext,
    connection?: string,
  ): Promise<Attachment[]>;
  listAttachments(key: string, ctx?: CoreContext, connection?: string): Promise<Attachment[]>;
  deleteAttachment(
    attachmentId: string,
    ctx?: CoreContext,
    connection?: string,
  ): Promise<DeleteAttachmentResult>;
  getWorklogs(key: string, ctx?: CoreContext, connection?: string): Promise<Worklog[]>;
  addWorklog(
    key: string,
    input: AddWorklogInput,
    ctx?: CoreContext,
    connection?: string,
  ): Promise<Worklog>;
  getTransitions(key: string, ctx?: CoreContext, connection?: string): Promise<Transition[]>;
  transitionIssue(
    key: string,
    transitionId: string,
    fields?: Record<string, unknown>,
    ctx?: CoreContext,
    connection?: string,
    comment?: string,
    opts?: TransitionIssueOptions,
  ): Promise<TransitionIssueResult | void>;
  assignIssue(
    key: string,
    input: AssignIssueInput,
    ctx?: CoreContext,
    connection?: string,
  ): Promise<void>;
  searchUsers(
    query: string,
    maxResults?: number,
    ctx?: CoreContext,
    connection?: string,
  ): Promise<User[]>;
  getMyself(ctx?: CoreContext, connection?: string): Promise<User>;
  listProjects(ctx?: CoreContext, connection?: string): Promise<Project[]>;
  listStatuses(projectKey?: string, ctx?: CoreContext, connection?: string): Promise<Status[]>;
  listFields(ctx?: CoreContext, connection?: string): Promise<Field[]>;
  listIssueTypes(ctx?: CoreContext, connection?: string): Promise<IssueType[]>;
  getCreateMeta(
    projectKey: string,
    issueTypeId: string,
    ctx?: CoreContext,
    connection?: string,
  ): Promise<CreateMeta>;
  listVersions(
    projectKey: string,
    opts?: ListVersionsOptions,
    ctx?: CoreContext,
    connection?: string,
  ): Promise<Page<ProjectVersion>>;
  getVersionCounts(
    versionId: string,
    ctx?: CoreContext,
    connection?: string,
  ): Promise<VersionIssueCounts>;
  getActivity(
    scope: SearchIssuesInput['scope'],
    opts?: GetActivityOptions,
    ctx?: CoreContext,
    connection?: string,
  ): Promise<ActivityPage>;
  createIssue(input: CreateIssueInput, ctx?: CoreContext): Promise<Issue>;
}

export function createJiraServices(options: CoreOptions = {}): JiraServiceLayer {
  const fieldCache = new FieldCatalogCache({
    ttlMs: options.fieldCacheTtlMs,
    now: options.now,
  });

  async function createProfileForCall(
    ctx?: CoreContext,
    toolConnectionName?: string,
    fieldCatalog?: Map<string, FieldCatalogEntry>,
  ): Promise<{
    profile: InternalDcV821Profile;
    baseUrl: string;
    effectiveCtx: CoreContext;
  }> {
    const resolved = await resolveExecutionContext(options, ctx, toolConnectionName);
    const effectiveCtx: CoreContext = {
      ...ctx,
      connection: resolved.connection,
      credential: resolved.credential,
    };
    const profile = createDcV821Profile({
      connection: resolved.connection,
      credential: resolved.credential,
      logger: resolved.logger,
      fetchImpl: options.fetch,
      fieldCatalog,
    });
    return { profile, baseUrl: resolved.connection.baseUrl, effectiveCtx };
  }

  async function loadFieldCatalog(
    ctx?: CoreContext,
    toolConnectionName?: string,
  ): Promise<{
    entries: FieldCatalogEntry[];
    byId: Map<string, FieldCatalogEntry>;
    baseUrl: string;
    effectiveCtx: CoreContext;
  }> {
    const { profile, baseUrl, effectiveCtx } = await createProfileForCall(ctx, toolConnectionName);
    const { entries, byId } = await fieldCache.getOrFetch(baseUrl, () =>
      profile.getFieldCatalog(effectiveCtx),
    );
    return { entries, byId, baseUrl, effectiveCtx };
  }

  return {
    async searchIssues(input: SearchIssuesInput, ctx?: CoreContext): Promise<Page<Issue>> {
      if (!input || typeof input !== 'object') {
        throw new JiraBridgeError('validation', 'searchIssues input is required');
      }

      const normalized = normalizeScope(input.scope);

      const startAt = input.startAt ?? 0;
      if (!Number.isInteger(startAt) || startAt < 0) {
        throw new JiraBridgeError('validation', 'startAt must be a non-negative integer');
      }

      const maxResults = input.maxResults ?? DEFAULT_SEARCH_MAX_RESULTS;
      if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > MAX_SEARCH_RESULTS) {
        throw new JiraBridgeError(
          'validation',
          `maxResults must be an integer between 1 and ${MAX_SEARCH_RESULTS}`,
        );
      }

      let validatedFields: string[] | undefined;
      let catalogById: Map<string, FieldCatalogEntry> | undefined;

      if (input.fields !== undefined) {
        const loaded = await loadFieldCatalog(ctx, input.connection);
        catalogById = loaded.byId;
        validatedFields = validateExplicitFields(input.fields, catalogById);
      }

      const { profile, effectiveCtx } = await createProfileForCall(
        ctx,
        input.connection,
        catalogById,
      );

      return profile.searchIssues(
        {
          jql: normalized.jql,
          ...(validatedFields !== undefined ? { fields: validatedFields } : {}),
          startAt,
          maxResults,
        },
        effectiveCtx,
      );
    },

    async getIssue(
      key: string,
      fields?: string[],
      ctx?: CoreContext,
      connection?: string,
    ): Promise<Issue> {
      assertValidIssueKey(key);

      const loaded = await loadFieldCatalog(ctx, connection);
      let validatedFields: string[] | undefined;
      if (fields !== undefined) {
        validatedFields = validateExplicitFields(fields, loaded.byId);
      }

      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection, loaded.byId);
      return profile.getIssue(key, validatedFields, effectiveCtx);
    },

    async getComments(key: string, ctx?: CoreContext, connection?: string): Promise<Comment[]> {
      assertValidIssueKey(key);
      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      return profile.getComments(key, effectiveCtx);
    },

    async addComment(
      key: string,
      body: string,
      ctx?: CoreContext,
      connection?: string,
      opts?: AddCommentOptions,
    ): Promise<CommentWithAttachments> {
      assertValidIssueKey(key);
      if (
        typeof body !== 'string' ||
        body.length < 1 ||
        body.length > MAX_COMMENT_LENGTH ||
        body.trim().length === 0
      ) {
        throw new JiraBridgeError(
          'validation',
          `Comment body must be 1..${MAX_COMMENT_LENGTH} characters and not whitespace-only`,
        );
      }

      const rawAttachments = opts?.attachments;
      const hasAttachments = Array.isArray(rawAttachments) && rawAttachments.length > 0;
      const prepared = hasAttachments
        ? await prepareAttachments(rawAttachments, options.attachments)
        : undefined;

      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      if (!prepared) {
        return profile.addComment(key, body, effectiveCtx);
      }

      const uploaded = await profile.addAttachments(key, prepared, effectiveCtx);
      const finalBody = appendAttachmentReferences(
        body,
        uploaded,
        opts?.appendAttachmentRefs !== false,
      );
      if (finalBody.length > MAX_COMMENT_LENGTH) {
        throw new JiraBridgeError(
          'validation',
          `Comment body with attachment references exceeds ${MAX_COMMENT_LENGTH} characters`,
          { partialSuccess: true, uploadedAttachments: uploaded },
        );
      }

      try {
        const comment = await profile.addComment(key, finalBody, effectiveCtx);
        return { ...comment, uploadedAttachments: uploaded };
      } catch (err) {
        const base = toJiraBridgeError(err);
        const prevDetail =
          base.detail && typeof base.detail === 'object' && !Array.isArray(base.detail)
            ? (base.detail as Record<string, unknown>)
            : base.detail !== undefined
              ? { cause: base.detail }
              : {};
        throw new JiraBridgeError(base.code, base.message, {
          ...prevDetail,
          partialSuccess: true,
          uploadedAttachments: uploaded,
        });
      }
    },

    async addAttachments(
      key: string,
      attachments: readonly AttachmentInput[],
      ctx?: CoreContext,
      connection?: string,
    ): Promise<Attachment[]> {
      assertValidIssueKey(key);
      const prepared = await prepareAttachments(attachments, options.attachments);
      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      return profile.addAttachments(key, prepared, effectiveCtx);
    },

    async listAttachments(
      key: string,
      ctx?: CoreContext,
      connection?: string,
    ): Promise<Attachment[]> {
      assertValidIssueKey(key);
      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      return profile.listAttachments(key, effectiveCtx);
    },

    async deleteAttachment(
      attachmentId: string,
      ctx?: CoreContext,
      connection?: string,
    ): Promise<DeleteAttachmentResult> {
      const validId = assertValidAttachmentId(attachmentId);
      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      await profile.deleteAttachment(validId, effectiveCtx);
      return { deleted: true, attachmentId: validId };
    },

    async getWorklogs(key: string, ctx?: CoreContext, connection?: string): Promise<Worklog[]> {
      assertValidIssueKey(key);
      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      return profile.getWorklogs(key, effectiveCtx);
    },

    async addWorklog(
      key: string,
      input: AddWorklogInput,
      ctx?: CoreContext,
      connection?: string,
    ): Promise<Worklog> {
      assertValidIssueKey(key);
      const hasTimeSpent =
        typeof input.timeSpent === 'string' && input.timeSpent.trim().length > 0;
      const hasTimeSpentSeconds =
        typeof input.timeSpentSeconds === 'number' &&
        Number.isInteger(input.timeSpentSeconds) &&
        input.timeSpentSeconds > 0;
      if (hasTimeSpent === hasTimeSpentSeconds) {
        throw new JiraBridgeError(
          'validation',
          'Provide exactly one of timeSpent (non-empty duration string, e.g. "2h 30m") or timeSpentSeconds (positive integer)',
        );
      }

      const adjustEstimate = input.adjustEstimate ?? 'auto';
      if (
        adjustEstimate !== 'auto' &&
        adjustEstimate !== 'leave' &&
        adjustEstimate !== 'new' &&
        adjustEstimate !== 'manual'
      ) {
        throw new JiraBridgeError(
          'validation',
          'adjustEstimate must be one of auto, leave, new, manual',
        );
      }
      if (
        adjustEstimate === 'new' &&
        (typeof input.newEstimate !== 'string' || input.newEstimate.trim().length === 0)
      ) {
        throw new JiraBridgeError(
          'validation',
          'newEstimate is required when adjustEstimate is "new"',
        );
      }
      if (
        adjustEstimate === 'manual' &&
        (typeof input.reduceBy !== 'string' || input.reduceBy.trim().length === 0)
      ) {
        throw new JiraBridgeError(
          'validation',
          'reduceBy is required when adjustEstimate is "manual"',
        );
      }
      if (
        input.comment !== undefined &&
        (typeof input.comment !== 'string' ||
          input.comment.length < 1 ||
          input.comment.length > MAX_COMMENT_LENGTH ||
          input.comment.trim().length === 0)
      ) {
        throw new JiraBridgeError(
          'validation',
          `Worklog comment must be 1..${MAX_COMMENT_LENGTH} characters and not whitespace-only`,
        );
      }
      const normalizedStarted =
        input.started !== undefined ? formatJiraStartedTimestamp(input.started) : undefined;
      if (input.visibility !== undefined) {
        if (
          (input.visibility.type !== 'group' && input.visibility.type !== 'role') ||
          typeof input.visibility.value !== 'string' ||
          input.visibility.value.trim().length === 0
        ) {
          throw new JiraBridgeError(
            'validation',
            'visibility must specify type ("group" | "role") and a non-empty value',
          );
        }
      }

      const normalizedInput: AddWorklogInput = {
        ...(hasTimeSpent ? { timeSpent: input.timeSpent!.trim() } : {}),
        ...(hasTimeSpentSeconds ? { timeSpentSeconds: input.timeSpentSeconds } : {}),
        ...(normalizedStarted !== undefined ? { started: normalizedStarted } : {}),
        ...(input.comment !== undefined ? { comment: input.comment } : {}),
        adjustEstimate,
        ...(adjustEstimate === 'new' ? { newEstimate: input.newEstimate!.trim() } : {}),
        ...(adjustEstimate === 'manual' ? { reduceBy: input.reduceBy!.trim() } : {}),
        ...(input.visibility !== undefined
          ? {
              visibility: {
                type: input.visibility.type,
                value: input.visibility.value.trim(),
              },
            }
          : {}),
      };

      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      return profile.addWorklog(key, normalizedInput, effectiveCtx);
    },

    async getTransitions(
      key: string,
      ctx?: CoreContext,
      connection?: string,
    ): Promise<Transition[]> {
      assertValidIssueKey(key);
      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      return profile.getTransitions(key, effectiveCtx);
    },

    async transitionIssue(
      key: string,
      transitionId: string,
      fields?: Record<string, unknown>,
      ctx?: CoreContext,
      connection?: string,
      comment?: string,
      opts?: TransitionIssueOptions,
    ): Promise<TransitionIssueResult | void> {
      assertValidIssueKey(key);
      if (typeof transitionId !== 'string' || transitionId.trim().length === 0) {
        throw new JiraBridgeError('validation', 'transitionId must be a non-empty string');
      }
      if (
        comment !== undefined &&
        (typeof comment !== 'string' ||
          comment.length < 1 ||
          comment.length > MAX_COMMENT_LENGTH ||
          comment.trim().length === 0)
      ) {
        throw new JiraBridgeError(
          'validation',
          `Transition comment must be 1..${MAX_COMMENT_LENGTH} characters and not whitespace-only`,
        );
      }

      const rawAttachments = opts?.attachments;
      const hasAttachments = Array.isArray(rawAttachments) && rawAttachments.length > 0;
      const prepared = hasAttachments
        ? await prepareAttachments(rawAttachments, options.attachments)
        : undefined;

      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      // Read transitions metadata and run local schema validation BEFORE uploading attachments (C-08)
      const transitions = await profile.getTransitions(key, effectiveCtx);
      const target = validateTransitionLocally(transitions, transitionId, fields);

      let uploaded: Attachment[] | undefined;
      let effectiveComment = comment;
      if (prepared) {
        uploaded = await profile.addAttachments(key, prepared, effectiveCtx);
        if (effectiveComment !== undefined) {
          effectiveComment = appendAttachmentReferences(
            effectiveComment,
            uploaded,
            opts?.appendAttachmentRefs !== false,
          );
          if (effectiveComment.length > MAX_COMMENT_LENGTH) {
            throw new JiraBridgeError(
              'validation',
              `Transition comment with attachment references exceeds ${MAX_COMMENT_LENGTH} characters`,
              { partialSuccess: true, uploadedAttachments: uploaded },
            );
          }
        }
      }

      try {
        if (effectiveComment !== undefined && !target.hasScreen) {
          // Jira DC silently ignores update.comment on screenless transitions (hasScreen: false);
          // run the transition then post the comment explicitly so it is never dropped.
          await profile.transition(key, transitionId, fields, effectiveCtx);
          await profile.addComment(key, effectiveComment, effectiveCtx);
        } else {
          await profile.transition(key, transitionId, fields, effectiveCtx, effectiveComment);
        }
      } catch (err) {
        if (uploaded) {
          const base = toJiraBridgeError(err);
          const prevDetail =
            base.detail && typeof base.detail === 'object' && !Array.isArray(base.detail)
              ? (base.detail as Record<string, unknown>)
              : base.detail !== undefined
                ? { cause: base.detail }
                : {};
          throw new JiraBridgeError(base.code, base.message, {
            ...prevDetail,
            partialSuccess: true,
            uploadedAttachments: uploaded,
          });
        }
        throw err;
      }

      if (uploaded) {
        return { uploadedAttachments: uploaded };
      }
    },

    async assignIssue(
      key: string,
      input: AssignIssueInput,
      ctx?: CoreContext,
      connection?: string,
    ): Promise<void> {
      assertValidIssueKey(key);
      if (!input || typeof input !== 'object') {
        throw new JiraBridgeError('validation', 'Assign input is required');
      }

      const hasUser = input.user !== undefined;
      const hasToCurrent = input.toCurrentUser !== undefined;

      if (hasUser && hasToCurrent) {
        throw new JiraBridgeError(
          'validation',
          'assignIssue requires either user or toCurrentUser, not both',
        );
      }
      if (!hasUser && !hasToCurrent) {
        throw new JiraBridgeError(
          'validation',
          'assignIssue requires either user or toCurrentUser: true (unassign is not supported)',
        );
      }
      if (hasToCurrent && input.toCurrentUser !== true) {
        throw new JiraBridgeError('validation', 'toCurrentUser must be true when provided');
      }
      if (hasUser && (typeof input.user !== 'string' || input.user.trim().length === 0)) {
        throw new JiraBridgeError(
          'validation',
          'user must be a non-empty, non-whitespace string (unassign is not supported)',
        );
      }

      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      let targetUser: string;
      if (input.toCurrentUser === true) {
        const me = await profile.getMyself(effectiveCtx);
        if (!me.name) {
          throw new JiraBridgeError(
            'server-error',
            'Unable to resolve current user name from /myself',
          );
        }
        targetUser = me.name;
      } else {
        targetUser = input.user!;
      }

      await profile.assign(key, targetUser, effectiveCtx);
    },

    async searchUsers(
      query: string,
      maxResults?: number,
      ctx?: CoreContext,
      connection?: string,
    ): Promise<User[]> {
      if (typeof query !== 'string' || query.length < MIN_USER_SEARCH_QUERY_LEN) {
        throw new JiraBridgeError(
          'validation',
          `User search query must be at least ${MIN_USER_SEARCH_QUERY_LEN} characters`,
        );
      }
      const limit = maxResults ?? DEFAULT_USER_SEARCH_MAX_RESULTS;
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_USER_SEARCH_RESULTS) {
        throw new JiraBridgeError(
          'validation',
          `maxResults must be an integer between 1 and ${MAX_USER_SEARCH_RESULTS}`,
        );
      }
      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      return profile.searchUsers(query, limit, effectiveCtx);
    },

    async getMyself(ctx?: CoreContext, connection?: string): Promise<User> {
      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      return profile.getMyself(effectiveCtx);
    },

    async listProjects(ctx?: CoreContext, connection?: string): Promise<Project[]> {
      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      return profile.getProjects(effectiveCtx);
    },

    async listStatuses(
      projectKey?: string,
      ctx?: CoreContext,
      connection?: string,
    ): Promise<Status[]> {
      if (projectKey !== undefined) {
        assertValidProjectKey(projectKey);
      }
      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      return profile.getStatuses(projectKey, effectiveCtx);
    },

    async listFields(ctx?: CoreContext, connection?: string): Promise<Field[]> {
      const { profile, baseUrl, effectiveCtx } = await createProfileForCall(ctx, connection);
      const { entries } = await fieldCache.refresh(baseUrl, () =>
        profile.getFieldCatalog(effectiveCtx),
      );
      return entries.map(toPublicField);
    },

    async listIssueTypes(ctx?: CoreContext, connection?: string): Promise<IssueType[]> {
      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      return profile.getIssueTypes(effectiveCtx);
    },

    async getCreateMeta(
      projectKey: string,
      issueTypeId: string,
      ctx?: CoreContext,
      connection?: string,
    ): Promise<CreateMeta> {
      assertValidProjectKey(projectKey);
      if (typeof issueTypeId !== 'string' || issueTypeId.length === 0) {
        throw new JiraBridgeError('validation', 'issueTypeId must be a non-empty string');
      }
      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      return profile.getCreateMeta(projectKey, issueTypeId, effectiveCtx);
    },

    async listVersions(
      projectKey: string,
      opts?: ListVersionsOptions,
      ctx?: CoreContext,
      connection?: string,
    ): Promise<Page<ProjectVersion>> {
      assertValidProjectKey(projectKey);
      const status = opts?.status ?? 'all';
      if (!['unreleased', 'released', 'archived', 'all'].includes(status)) {
        throw new JiraBridgeError(
          'validation',
          'status must be one of unreleased, released, archived, all',
        );
      }
      const startAt = opts?.startAt ?? 0;
      if (!Number.isInteger(startAt) || startAt < 0) {
        throw new JiraBridgeError('validation', 'startAt must be a non-negative integer');
      }
      const maxResults = opts?.maxResults ?? DEFAULT_VERSIONS_MAX_RESULTS;
      if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > MAX_VERSIONS_MAX_RESULTS) {
        throw new JiraBridgeError(
          'validation',
          `maxResults must be an integer between 1 and ${MAX_VERSIONS_MAX_RESULTS}`,
        );
      }
      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      return profile.listVersions({ projectKey, status, startAt, maxResults }, effectiveCtx);
    },

    async getVersionCounts(
      versionId: string,
      ctx?: CoreContext,
      connection?: string,
    ): Promise<VersionIssueCounts> {
      if (typeof versionId !== 'string' || versionId.trim().length === 0) {
        throw new JiraBridgeError('validation', 'versionId must be a non-empty string');
      }
      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      return profile.getVersionCounts(versionId, effectiveCtx);
    },

    async getActivity(
      scope: SearchIssuesInput['scope'],
      opts?: GetActivityOptions,
      ctx?: CoreContext,
      connection?: string,
    ): Promise<ActivityPage> {
      const normalized = normalizeScope(scope);

      const startAt = opts?.startAt ?? 0;
      if (!Number.isInteger(startAt) || startAt < 0) {
        throw new JiraBridgeError('validation', 'startAt must be a non-negative integer');
      }

      const maxIssues = opts?.maxIssues ?? DEFAULT_ACTIVITY_MAX_ISSUES;
      if (!Number.isInteger(maxIssues) || maxIssues < 1 || maxIssues > MAX_ACTIVITY_MAX_ISSUES) {
        throw new JiraBridgeError(
          'validation',
          `maxIssues must be an integer between 1 and ${MAX_ACTIVITY_MAX_ISSUES}`,
        );
      }

      const maxEvents = opts?.maxEvents ?? DEFAULT_ACTIVITY_MAX_EVENTS;
      if (!Number.isInteger(maxEvents) || maxEvents < 1 || maxEvents > MAX_ACTIVITY_MAX_EVENTS) {
        throw new JiraBridgeError(
          'validation',
          `maxEvents must be an integer between 1 and ${MAX_ACTIVITY_MAX_EVENTS}`,
        );
      }

      let types: ActivityEventType[] | undefined;
      if (opts?.types !== undefined) {
        if (!Array.isArray(opts.types) || opts.types.some((t) => !ACTIVITY_EVENT_TYPES.includes(t))) {
          throw new JiraBridgeError(
            'validation',
            'types must be an array of created, change, comment',
          );
        }
        types = [...new Set(opts.types)];
      }

      const baseJql = stripTrailingOrderBy(normalized.jql);
      const activityJql = `${baseJql} ORDER BY updated DESC`.trim();

      const { profile, effectiveCtx } = await createProfileForCall(ctx, connection);
      const batch = await profile.searchActivity(
        { jql: activityJql, startAt, maxResults: maxIssues },
        effectiveCtx,
      );

      let events = flattenActivityEvents(batch.items);
      if (types !== undefined) {
        const allowed = new Set(types);
        events = events.filter((e) => allowed.has(e.type));
      }
      events = events.slice(0, maxEvents);

      const nextStartAt = batch.startAt + batch.items.length;
      const updatedTimes = batch.items
        .map((issue) => issue.updated)
        .filter((value) => typeof value === 'string' && value.length > 0)
        .sort((a, b) => a.localeCompare(b));
      const watermark = updatedTimes.length > 0 ? updatedTimes[0] : undefined;

      return {
        items: events,
        nextStartAt,
        ...(watermark !== undefined ? { watermark } : {}),
        hasMore: batch.items.length > 0 && nextStartAt < batch.total,
      };
    },

    async createIssue(_input: CreateIssueInput, _ctx?: CoreContext): Promise<Issue> {
      throw new JiraBridgeError(
        'capability_unavailable',
        'createIssue is reserved and not implemented in this version',
      );
    },
  };
}
