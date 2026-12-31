import type {
  ActivityIssueRecord,
  ActivitySearchPage,
  ActivitySearchRequest,
  AddWorklogInput,
  Attachment,
  Comment,
  CoreContext,
  CreateMeta,
  FetchLike,
  Field,
  Issue,
  IssueType,
  JiraApiProfile,
  JiraConnectionConfig,
  JiraCredential,
  ListVersionsRequest,
  Logger,
  NormalizedSearchRequest,
  Page,
  PreparedAttachment,
  Project,
  ProjectVersion,
  Status,
  Transition,
  User,
  VersionIssueCounts,
  VersionStatusFilter,
  Worklog,
} from '../dto/types.js';
import { JiraBridgeError } from '../errors/index.js';
import { noopLogger, normalizeBaseUrl } from '../ports/index.js';
import { jiraHttpRequest } from './httpClient.js';
import {
  ACTIVITY_MIN_FIELDS,
  DETAIL_BASE_FIELDS,
  LIST_BASE_FIELDS,
  dedupeStatuses,
  formatJiraStartedTimestamp,
  normalizeActivityIssue,
  normalizeAttachment,
  normalizeComment,
  normalizeFieldCatalogEntry,
  normalizeFieldMeta,
  normalizeIssue,
  normalizeIssueType,
  normalizeProject,
  normalizeProjectVersion,
  normalizeStatus,
  normalizeTransition,
  normalizeUser,
  normalizeVersionCounts,
  normalizeWorklog,
  toPublicField,
  type FieldCatalogEntry,
} from './normalizers.js';

export const MAX_COMMENTS_LIMIT = 200;
export const MAX_WORKLOGS_LIMIT = 200;
export const MAX_SEARCH_TIMEOUT_MS = 30000;
export const VERSION_SCAN_PAGE_SIZE = 50;
export const MAX_VERSION_SCAN_PAGES = 50;
const COMMENTS_PAGE_SIZE = 100;
const WORKLOGS_PAGE_SIZE = 100;

function matchesVersionStatus(v: ProjectVersion, status: VersionStatusFilter): boolean {
  if (status === 'unreleased') return !v.released && !v.archived;
  if (status === 'released') return v.released && !v.archived;
  if (status === 'archived') return v.archived;
  return true;
}

function compareProjectVersions(a: ProjectVersion, b: ProjectVersion): number {
  const dateA = a.releaseDate ?? a.startDate ?? '';
  const dateB = b.releaseDate ?? b.startDate ?? '';
  const byDate = dateB.localeCompare(dateA);
  if (byDate !== 0) return byDate;
  const byName = a.name.localeCompare(b.name);
  return byName !== 0 ? byName : a.id.localeCompare(b.id);
}

export interface DcV821ProfileOptions {
  connection: JiraConnectionConfig;
  credential: JiraCredential;
  logger?: Logger;
  fetchImpl?: FetchLike;
  fieldCatalog?: Map<string, FieldCatalogEntry>;
}

export interface InternalDcV821Profile extends JiraApiProfile {
  getFieldCatalog(ctx: CoreContext): Promise<FieldCatalogEntry[]>;
}

export function createDcV821Profile(options: DcV821ProfileOptions): InternalDcV821Profile {
  const baseUrl = normalizeBaseUrl(options.connection.baseUrl);
  const apiRoot = `${baseUrl}/rest/api/2`;
  const timeoutMs = options.connection.timeoutMs;
  const credential = options.credential;
  const logger = options.logger ?? noopLogger;
  const fetchImpl = options.fetchImpl;
  const fieldCatalog = options.fieldCatalog;

  function authHeader(cred: JiraCredential): Record<string, string> {
    return {
      Authorization: `Bearer ${cred.token}`,
    };
  }

  async function request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    opts?: {
      body?: unknown;
      rawBody?: BodyInit;
      extraHeaders?: Record<string, string>;
      timeoutMs?: number;
      expectNoContent?: boolean;
      ctx?: CoreContext;
    },
  ): Promise<T> {
    const activeCred = opts?.ctx?.credential ?? credential;
    return jiraHttpRequest<T>({
      method,
      url: `${apiRoot}${path}`,
      headers: {
        ...authHeader(activeCred),
        ...(opts?.extraHeaders ?? {}),
      },
      body: opts?.body,
      rawBody: opts?.rawBody,
      timeoutMs: opts?.timeoutMs ?? timeoutMs,
      expectNoContent: opts?.expectNoContent,
      secretToRedact: activeCred.token,
      fetchImpl,
    });
  }

  return {
    id: 'dc-v8.21',
    authHeader,

    async searchIssues(req: NormalizedSearchRequest, ctx: CoreContext): Promise<Page<Issue>> {
      const explicitFields = req.fields;
      const fieldsToRequest = explicitFields
        ? Array.from(new Set([...LIST_BASE_FIELDS, ...explicitFields]))
        : [...LIST_BASE_FIELDS];

      const effectiveTimeout = Math.min(MAX_SEARCH_TIMEOUT_MS, timeoutMs);
      const data = await request<{
        issues?: unknown[];
        total?: number;
        startAt?: number;
        maxResults?: number;
      }>('POST', '/search', {
        body: {
          jql: req.jql,
          startAt: req.startAt,
          maxResults: req.maxResults,
          fields: fieldsToRequest,
        },
        timeoutMs: effectiveTimeout,
        ctx,
      });

      const rawIssues = Array.isArray(data.issues) ? data.issues : [];
      const items = rawIssues.map((raw) =>
        normalizeIssue(raw, {
          mode: 'search',
          baseUrl,
          explicitFields,
          fieldCatalog,
        }),
      );
      const startAt = typeof data.startAt === 'number' ? data.startAt : req.startAt;
      const maxResults = typeof data.maxResults === 'number' ? data.maxResults : req.maxResults;
      const total = typeof data.total === 'number' ? data.total : items.length;

      return {
        items,
        total,
        startAt,
        maxResults,
        hasMore: startAt + items.length < total,
      };
    },

    async getIssue(key: string, fields: string[] | undefined, ctx: CoreContext): Promise<Issue> {
      const fieldsParam = fields
        ? Array.from(new Set([...DETAIL_BASE_FIELDS, ...fields])).join(',')
        : '*navigable,attachment,timetracking';

      const data = await request<unknown>(
        'GET',
        `/issue/${encodeURIComponent(key)}?fields=${encodeURIComponent(fieldsParam)}`,
        { ctx },
      );

      return normalizeIssue(data, {
        mode: 'detail',
        baseUrl,
        explicitFields: fields,
        fieldCatalog,
      });
    },

    async getComments(key: string, ctx: CoreContext): Promise<Comment[]> {
      const comments: Comment[] = [];
      let startAt = 0;
      let total = Infinity;

      while (comments.length < MAX_COMMENTS_LIMIT && startAt < total) {
        const remaining = MAX_COMMENTS_LIMIT - comments.length;
        const pageSize = Math.min(COMMENTS_PAGE_SIZE, remaining);
        const data = await request<{
          comments?: unknown[];
          total?: number;
          startAt?: number;
          maxResults?: number;
        }>(
          'GET',
          `/issue/${encodeURIComponent(key)}/comment?startAt=${startAt}&maxResults=${pageSize}`,
          { ctx },
        );

        const batch = Array.isArray(data.comments) ? data.comments : [];
        total = typeof data.total === 'number' ? data.total : startAt + batch.length;

        for (const rawComment of batch) {
          if (comments.length >= MAX_COMMENTS_LIMIT) break;
          comments.push(normalizeComment(rawComment));
        }

        if (batch.length === 0) {
          break;
        }
        startAt += batch.length;
      }

      if (Number.isFinite(total) && total > MAX_COMMENTS_LIMIT) {
        logger.warn(
          `Comments for ${key} truncated at ${MAX_COMMENTS_LIMIT} of ${total} total comments`,
          { key, total, limit: MAX_COMMENTS_LIMIT },
        );
      }

      return comments;
    },

    async addComment(key: string, body: string, ctx: CoreContext): Promise<Comment> {
      const data = await request<unknown>('POST', `/issue/${encodeURIComponent(key)}/comment`, {
        body: { body },
        ctx,
      });
      return normalizeComment(data);
    },

    async addAttachments(
      key: string,
      files: readonly PreparedAttachment[],
      ctx: CoreContext,
    ): Promise<Attachment[]> {
      const form = new FormData();
      for (const file of files) {
        // Copy into a fresh ArrayBuffer-backed Uint8Array for strict TS 5.8 BlobPart compatibility
        const bytes = new Uint8Array(file.data.byteLength);
        bytes.set(file.data);
        const blob = new Blob([bytes], { type: file.mimeType });
        form.append('file', blob, file.filename);
      }
      const data = await request<unknown[]>(
        'POST',
        `/issue/${encodeURIComponent(key)}/attachments`,
        {
          rawBody: form,
          extraHeaders: { 'X-Atlassian-Token': 'no-check' },
          ctx,
        },
      );
      return Array.isArray(data) ? data.map((raw) => normalizeAttachment(raw, baseUrl)) : [];
    },

    async listAttachments(key: string, ctx: CoreContext): Promise<Attachment[]> {
      const data = await request<{ fields?: { attachment?: unknown[] } }>(
        'GET',
        `/issue/${encodeURIComponent(key)}?fields=attachment`,
        { ctx },
      );
      const rawList = Array.isArray(data?.fields?.attachment) ? data.fields.attachment : [];
      return rawList.map((raw) => normalizeAttachment(raw, baseUrl));
    },

    async deleteAttachment(attachmentId: string, ctx: CoreContext): Promise<void> {
      await request<void>('DELETE', `/attachment/${encodeURIComponent(attachmentId)}`, {
        expectNoContent: true,
        ctx,
      });
    },

    async getWorklogs(key: string, ctx: CoreContext): Promise<Worklog[]> {
      const worklogs: Worklog[] = [];
      let startAt = 0;
      let total = Infinity;

      while (worklogs.length < MAX_WORKLOGS_LIMIT && startAt < total) {
        const remaining = MAX_WORKLOGS_LIMIT - worklogs.length;
        const pageSize = Math.min(WORKLOGS_PAGE_SIZE, remaining);
        const data = await request<{
          worklogs?: unknown[];
          total?: number;
          startAt?: number;
          maxResults?: number;
        }>(
          'GET',
          `/issue/${encodeURIComponent(key)}/worklog?startAt=${startAt}&maxResults=${pageSize}`,
          { ctx },
        );

        const batch = Array.isArray(data.worklogs) ? data.worklogs : [];
        total = typeof data.total === 'number' ? data.total : startAt + batch.length;

        for (const rawWorklog of batch) {
          if (worklogs.length >= MAX_WORKLOGS_LIMIT) break;
          worklogs.push(normalizeWorklog(rawWorklog));
        }

        if (batch.length === 0) {
          break;
        }
        startAt += batch.length;
      }

      if (Number.isFinite(total) && total > MAX_WORKLOGS_LIMIT) {
        logger.warn(
          `Worklogs for ${key} truncated at ${MAX_WORKLOGS_LIMIT} of ${total} total worklogs`,
          { key, total, limit: MAX_WORKLOGS_LIMIT },
        );
      }

      return worklogs;
    },

    async addWorklog(key: string, input: AddWorklogInput, ctx: CoreContext): Promise<Worklog> {
      const adjustEstimate = input.adjustEstimate ?? 'auto';
      const params = new URLSearchParams({ adjustEstimate });
      if (adjustEstimate === 'new' && input.newEstimate !== undefined) {
        params.set('newEstimate', input.newEstimate);
      } else if (adjustEstimate === 'manual' && input.reduceBy !== undefined) {
        params.set('reduceBy', input.reduceBy);
      }

      const payload: Record<string, unknown> = {};
      if (input.timeSpent !== undefined) {
        payload.timeSpent = input.timeSpent;
      } else if (input.timeSpentSeconds !== undefined) {
        payload.timeSpentSeconds = input.timeSpentSeconds;
      }
      if (input.started !== undefined) {
        payload.started = formatJiraStartedTimestamp(input.started);
      }
      if (input.comment !== undefined) {
        payload.comment = input.comment;
      }
      if (input.visibility !== undefined) {
        payload.visibility = {
          type: input.visibility.type,
          value: input.visibility.value,
        };
      }

      const data = await request<unknown>(
        'POST',
        `/issue/${encodeURIComponent(key)}/worklog?${params.toString()}`,
        { body: payload, ctx },
      );
      return normalizeWorklog(data);
    },

    async getTransitions(key: string, ctx: CoreContext): Promise<Transition[]> {
      const data = await request<{ transitions?: unknown[] }>(
        'GET',
        `/issue/${encodeURIComponent(key)}/transitions?expand=transitions.fields`,
        { ctx },
      );
      const list = Array.isArray(data.transitions) ? data.transitions : [];
      return list.map((t) => normalizeTransition(t));
    },

    async transition(
      key: string,
      transitionId: string,
      fields: Record<string, unknown> | undefined,
      ctx: CoreContext,
      comment?: string,
    ): Promise<void> {
      const payload: Record<string, unknown> = {
        transition: { id: transitionId },
      };
      if (fields && Object.keys(fields).length > 0) {
        payload.fields = fields;
      }
      if (comment !== undefined) {
        payload.update = {
          comment: [{ add: { body: comment } }],
        };
      }
      await request<void>('POST', `/issue/${encodeURIComponent(key)}/transitions`, {
        body: payload,
        expectNoContent: true,
        ctx,
      });
    },

    async assign(key: string, user: string, ctx: CoreContext): Promise<void> {
      await request<void>('PUT', `/issue/${encodeURIComponent(key)}/assignee`, {
        body: { name: user },
        expectNoContent: true,
        ctx,
      });
    },

    async getProjects(ctx: CoreContext): Promise<Project[]> {
      const data = await request<unknown[]>('GET', '/project', { ctx });
      return Array.isArray(data) ? data.map((p) => normalizeProject(p)) : [];
    },

    async getStatuses(projectKey: string | undefined, ctx: CoreContext): Promise<Status[]> {
      if (projectKey !== undefined) {
        const data = await request<Array<{ statuses?: unknown[] }>>(
          'GET',
          `/project/${encodeURIComponent(projectKey)}/statuses`,
          { ctx },
        );
        const flat: Status[] = [];
        if (Array.isArray(data)) {
          for (const group of data) {
            if (Array.isArray(group?.statuses)) {
              for (const rawStatus of group.statuses) {
                flat.push(normalizeStatus(rawStatus));
              }
            }
          }
        }
        return dedupeStatuses(flat);
      }

      const data = await request<unknown[]>('GET', '/status', { ctx });
      const list = Array.isArray(data) ? data.map((s) => normalizeStatus(s)) : [];
      return dedupeStatuses(list);
    },

    async searchUsers(
      query: string,
      maxResults: number | undefined,
      ctx: CoreContext,
    ): Promise<User[]> {
      const limit = maxResults ?? 20;
      const data = await request<unknown[]>(
        'GET',
        `/user/search?username=${encodeURIComponent(query)}&maxResults=${limit}`,
        { ctx },
      );
      return Array.isArray(data) ? data.map((u) => normalizeUser(u)) : [];
    },

    async getMyself(ctx: CoreContext): Promise<User> {
      const data = await request<unknown>('GET', '/myself', { ctx });
      return normalizeUser(data);
    },

    async getFieldCatalog(ctx: CoreContext): Promise<FieldCatalogEntry[]> {
      const data = await request<unknown[]>('GET', '/field', { ctx });
      return Array.isArray(data) ? data.map((f) => normalizeFieldCatalogEntry(f)) : [];
    },

    async getFields(ctx: CoreContext): Promise<Field[]> {
      const catalog = await this.getFieldCatalog(ctx);
      return catalog.map(toPublicField);
    },

    async getIssueTypes(ctx: CoreContext): Promise<IssueType[]> {
      const data = await request<unknown[]>('GET', '/issuetype', { ctx });
      return Array.isArray(data) ? data.map((t) => normalizeIssueType(t)) : [];
    },

    async getCreateMeta(
      projectKey: string,
      issueTypeId: string,
      ctx: CoreContext,
    ): Promise<CreateMeta> {
      const data = await request<{
        projects?: Array<{
          key?: string;
          issuetypes?: Array<{
            id?: string;
            fields?: Record<string, unknown>;
          }>;
        }>;
      }>(
        'GET',
        `/issue/createmeta?projectKeys=${encodeURIComponent(projectKey)}&issuetypeIds=${encodeURIComponent(issueTypeId)}&expand=projects.issuetypes.fields`,
        { ctx },
      );

      const projects = Array.isArray(data.projects) ? data.projects : [];
      const project =
        projects.find((p) => p.key?.toLowerCase() === projectKey.toLowerCase()) ?? projects[0];
      const issueTypes = Array.isArray(project?.issuetypes) ? project.issuetypes : [];
      const issueType = issueTypes.find((it) => String(it.id) === issueTypeId);

      if (!project || !issueType) {
        throw new JiraBridgeError(
          'not-found',
          `Create metadata not found for project "${projectKey}" and issueTypeId "${issueTypeId}"`,
        );
      }

      const rawFields = issueType.fields ?? {};
      const fields = Object.entries(rawFields).map(([fieldId, meta]) =>
        normalizeFieldMeta(fieldId, meta),
      );

      return {
        projectKey: project.key ?? projectKey,
        issueTypeId: String(issueType.id ?? issueTypeId),
        fields,
      };
    },

    async listVersions(
      req: ListVersionsRequest,
      ctx: CoreContext,
    ): Promise<Page<ProjectVersion>> {
      const encodedKey = encodeURIComponent(req.projectKey);

      const fetchVersionPage = async (startAt: number, maxResults: number) => {
        const data = await request<{
          values?: unknown[];
          startAt?: number;
          maxResults?: number;
          total?: number;
          isLast?: boolean;
        }>(
          'GET',
          `/project/${encodedKey}/version?startAt=${startAt}&maxResults=${maxResults}&orderBy=-releaseDate`,
          { ctx },
        );
        const rawValues = Array.isArray(data?.values) ? data.values : [];
        const items = rawValues.map((v) => normalizeProjectVersion(v));
        const pageStartAt = typeof data?.startAt === 'number' ? data.startAt : startAt;
        const pageMaxResults = typeof data?.maxResults === 'number' ? data.maxResults : maxResults;
        const pageTotal = typeof data?.total === 'number' ? data.total : pageStartAt + items.length;
        const isLast = typeof data?.isLast === 'boolean' ? data.isLast : undefined;
        return { items, startAt: pageStartAt, maxResults: pageMaxResults, total: pageTotal, isLast };
      };

      // DC v8.21 /project/{key}/version supports startAt/maxResults/orderBy natively when status='all'
      if (req.status === 'all') {
        const page = await fetchVersionPage(req.startAt, req.maxResults);
        const hasMore =
          typeof page.isLast === 'boolean'
            ? !page.isLast && page.startAt + page.items.length < page.total
            : page.startAt + page.items.length < page.total;
        return {
          items: page.items,
          total: page.total,
          startAt: page.startAt,
          maxResults: page.maxResults,
          hasMore,
        };
      }

      // DC v8.21 does not support server-side ?status= filtering on /project/{key}/version:
      // scan paginated batches via /version, filter by status, stable-sort, and slice the requested page.
      const collected: ProjectVersion[] = [];
      let cursor = 0;
      for (let pageIdx = 0; pageIdx < MAX_VERSION_SCAN_PAGES; pageIdx++) {
        const page = await fetchVersionPage(cursor, VERSION_SCAN_PAGE_SIZE);
        collected.push(...page.items);
        cursor += page.items.length;
        if (page.items.length === 0 || page.isLast === true || cursor >= page.total) {
          break;
        }
      }

      const filtered = collected
        .filter((v) => matchesVersionStatus(v, req.status))
        .sort(compareProjectVersions);
      const items = filtered.slice(req.startAt, req.startAt + req.maxResults);
      return {
        items,
        total: filtered.length,
        startAt: req.startAt,
        maxResults: req.maxResults,
        hasMore: req.startAt + items.length < filtered.length,
      };
    },

    async getVersionCounts(versionId: string, ctx: CoreContext): Promise<VersionIssueCounts> {
      const encodedId = encodeURIComponent(versionId);
      const [relatedRaw, unresolvedRaw] = await Promise.all([
        request<unknown>('GET', `/version/${encodedId}/relatedIssueCounts`, { ctx }),
        request<unknown>('GET', `/version/${encodedId}/unresolvedIssueCount`, { ctx }),
      ]);
      return normalizeVersionCounts(relatedRaw, unresolvedRaw);
    },

    async searchActivity(
      req: ActivitySearchRequest,
      ctx: CoreContext,
    ): Promise<ActivitySearchPage> {
      const effectiveTimeout = Math.min(MAX_SEARCH_TIMEOUT_MS, timeoutMs);
      const data = await request<{
        issues?: unknown[];
        total?: number;
        startAt?: number;
        maxResults?: number;
      }>('POST', '/search', {
        body: {
          jql: req.jql,
          startAt: req.startAt,
          maxResults: req.maxResults,
          fields: [...ACTIVITY_MIN_FIELDS],
          expand: ['changelog'],
        },
        timeoutMs: effectiveTimeout,
        ctx,
      });

      const rawIssues = Array.isArray(data.issues) ? data.issues : [];
      const items: ActivityIssueRecord[] = rawIssues.map(normalizeActivityIssue);
      const startAt = typeof data.startAt === 'number' ? data.startAt : req.startAt;
      const maxResults = typeof data.maxResults === 'number' ? data.maxResults : req.maxResults;
      const total = typeof data.total === 'number' ? data.total : items.length;

      return { items, total, startAt, maxResults };
    },
  };
}
