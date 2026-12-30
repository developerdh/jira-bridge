import type {
  ActivityIssueRecord,
  ActivityRawChangeItem,
  ActivityRawComment,
  ActivityRawHistory,
  Attachment,
  Comment,
  Field,
  FieldMeta,
  FieldOption,
  Issue,
  IssueFieldValue,
  IssueType,
  Priority,
  Project,
  ProjectVersion,
  Status,
  TimeTracking,
  Transition,
  User,
  VersionIssueCounts,
  Worklog,
  WorklogVisibility,
} from '../dto/types.js';
import { JiraBridgeError } from '../errors/index.js';

export const LIST_BASE_FIELDS = [
  'summary',
  'status',
  'issuetype',
  'priority',
  'assignee',
  'reporter',
  'labels',
  'created',
  'updated',
] as const;

export const DETAIL_BASE_FIELDS = [
  'summary',
  'description',
  'status',
  'issuetype',
  'priority',
  'assignee',
  'reporter',
  'labels',
  'created',
  'updated',
  'attachment',
] as const;

export const EXTENDED_SYSTEM_FIELDS = [
  'resolution',
  'components',
  'fixVersions',
  'versions',
  'duedate',
  'environment',
  'parent',
  'issuelinks',
] as const;

/** Minimal system field set requested by `searchActivity` (REST v2). */
export const ACTIVITY_MIN_FIELDS = [
  'summary',
  'status',
  'issuetype',
  'created',
  'updated',
  'creator',
  'comment',
] as const;

export const LEXORANK_CUSTOM_TYPE = 'com.pyxis.greenhopper.jira:gh-lexo-rank';
export const SPRINT_CUSTOM_TYPE = 'com.pyxis.greenhopper.jira:gh-sprint';
export const DEV_SUMMARY_CUSTOM_TYPE =
  'com.atlassian.jira.plugins.jira-development-integration-plugin:devsummarycf';

const DETAIL_BASE_FIELD_SET = new Set<string>(DETAIL_BASE_FIELDS);
const EXTENDED_SYSTEM_FIELD_SET = new Set<string>(EXTENDED_SYSTEM_FIELDS);

export interface FieldCatalogEntry extends Field {
  schemaItems?: string;
  schemaSystem?: string;
  schemaCustom?: string;
}

type AnyRecord = Record<string, unknown>;

function asRecord(v: unknown): AnyRecord | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as AnyRecord) : undefined;
}

export function normalizeStatus(raw: unknown): Status {
  const obj = asRecord(raw) ?? {};
  const cat = asRecord(obj.statusCategory);
  const rawKey = typeof cat?.key === 'string' ? cat.key : undefined;

  let statusCategory: Status['statusCategory'] = 'UNKNOWN';
  if (rawKey === 'new') {
    statusCategory = 'TODO';
  } else if (rawKey === 'indeterminate') {
    statusCategory = 'IN_PROGRESS';
  } else if (rawKey === 'done') {
    statusCategory = 'DONE';
  }

  return {
    id: String(obj.id ?? ''),
    name: String(obj.name ?? ''),
    statusCategory,
    ...(rawKey !== undefined ? { statusCategoryKey: rawKey } : {}),
  };
}

export function dedupeStatuses(statuses: Status[]): Status[] {
  const seen = new Set<string>();
  const result: Status[] = [];
  for (const st of statuses) {
    if (!seen.has(st.id)) {
      seen.add(st.id);
      result.push(st);
    }
  }
  return result;
}

export function normalizeUser(raw: unknown): User {
  const obj = asRecord(raw) ?? {};
  const id = String(obj.key ?? obj.accountId ?? obj.name ?? '');
  const name = String(obj.name ?? '');
  const displayName = String(obj.displayName ?? obj.name ?? '');
  const emailAddress =
    typeof obj.emailAddress === 'string' && obj.emailAddress.length > 0
      ? obj.emailAddress
      : undefined;

  return {
    id,
    name,
    displayName,
    ...(emailAddress !== undefined ? { emailAddress } : {}),
  };
}

export function normalizePriority(raw: unknown): Priority | undefined {
  const obj = asRecord(raw);
  if (!obj) return undefined;
  return {
    id: String(obj.id ?? ''),
    name: String(obj.name ?? ''),
  };
}

export function normalizeIssueType(raw: unknown): IssueType {
  const obj = asRecord(raw) ?? {};
  return {
    id: String(obj.id ?? ''),
    name: String(obj.name ?? ''),
  };
}

export function normalizeProject(raw: unknown): Project {
  const obj = asRecord(raw) ?? {};
  return {
    id: String(obj.id ?? ''),
    key: String(obj.key ?? ''),
    name: String(obj.name ?? ''),
  };
}

export function normalizeFieldCatalogEntry(raw: unknown): FieldCatalogEntry {
  const obj = asRecord(raw) ?? {};
  const schema = asRecord(obj.schema);
  const schemaType = typeof schema?.type === 'string' ? schema.type : undefined;
  const schemaItems = typeof schema?.items === 'string' ? schema.items : undefined;
  const schemaSystem = typeof schema?.system === 'string' ? schema.system : undefined;
  const schemaCustom = typeof schema?.custom === 'string' ? schema.custom : undefined;

  return {
    id: String(obj.id ?? ''),
    name: String(obj.name ?? obj.id ?? ''),
    custom: Boolean(obj.custom),
    ...(schemaType !== undefined ? { schemaType } : {}),
    ...(schemaItems !== undefined ? { schemaItems } : {}),
    ...(schemaSystem !== undefined ? { schemaSystem } : {}),
    ...(schemaCustom !== undefined ? { schemaCustom } : {}),
  };
}

export function toPublicField(entry: FieldCatalogEntry): Field {
  return {
    id: entry.id,
    name: entry.name,
    custom: entry.custom,
    ...(entry.schemaType !== undefined ? { schemaType: entry.schemaType } : {}),
  };
}

export function absolutizeUrl(content: string, baseUrl: string): string {
  if (/^https?:\/\//i.test(content)) {
    return content;
  }
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return new URL(content, base).toString();
}

export function normalizeAttachment(raw: unknown, baseUrl: string): Attachment {
  const obj = asRecord(raw) ?? {};
  const rawContent = String(obj.content ?? '');
  return {
    id: String(obj.id ?? ''),
    filename: String(obj.filename ?? ''),
    size: typeof obj.size === 'number' ? obj.size : Number(obj.size ?? 0),
    mimeType: String(obj.mimeType ?? ''),
    created: String(obj.created ?? ''),
    content: rawContent ? absolutizeUrl(rawContent, baseUrl) : '',
  };
}

export function normalizeComment(raw: unknown): Comment {
  const obj = asRecord(raw) ?? {};
  const author = obj.author ? normalizeUser(obj.author) : undefined;
  return {
    id: String(obj.id ?? ''),
    ...(author !== undefined ? { author } : {}),
    body: String(obj.body ?? ''),
    bodyFormat: 'wiki',
    created: String(obj.created ?? ''),
    updated: String(obj.updated ?? obj.created ?? ''),
  };
}

export function normalizeTimeTracking(raw: unknown): TimeTracking | undefined {
  const obj = asRecord(raw);
  if (!obj) return undefined;

  const out: TimeTracking = {};
  if (typeof obj.originalEstimate === 'string' && obj.originalEstimate.trim().length > 0) {
    out.originalEstimate = obj.originalEstimate.trim();
  }
  if (typeof obj.remainingEstimate === 'string' && obj.remainingEstimate.trim().length > 0) {
    out.remainingEstimate = obj.remainingEstimate.trim();
  }
  if (typeof obj.timeSpent === 'string' && obj.timeSpent.trim().length > 0) {
    out.timeSpent = obj.timeSpent.trim();
  }
  if (typeof obj.originalEstimateSeconds === 'number' && Number.isFinite(obj.originalEstimateSeconds) && obj.originalEstimateSeconds >= 0) {
    out.originalEstimateSeconds = obj.originalEstimateSeconds;
  }
  if (typeof obj.remainingEstimateSeconds === 'number' && Number.isFinite(obj.remainingEstimateSeconds) && obj.remainingEstimateSeconds >= 0) {
    out.remainingEstimateSeconds = obj.remainingEstimateSeconds;
  }
  if (typeof obj.timeSpentSeconds === 'number' && Number.isFinite(obj.timeSpentSeconds) && obj.timeSpentSeconds >= 0) {
    out.timeSpentSeconds = obj.timeSpentSeconds;
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

export function normalizeWorklog(raw: unknown): Worklog {
  const obj = asRecord(raw) ?? {};
  const author = obj.author ? normalizeUser(obj.author) : undefined;
  const updateAuthor = obj.updateAuthor ? normalizeUser(obj.updateAuthor) : undefined;
  const rawVis = asRecord(obj.visibility);
  const visibility: WorklogVisibility | undefined =
    rawVis && (rawVis.type === 'group' || rawVis.type === 'role') && typeof rawVis.value === 'string' && rawVis.value.trim().length > 0
      ? { type: rawVis.type, value: rawVis.value.trim() }
      : undefined;
  const created = String(obj.created ?? '');
  const updated = String(obj.updated ?? created);
  const started = String(obj.started ?? created);
  const timeSpentSeconds =
    typeof obj.timeSpentSeconds === 'number' && Number.isFinite(obj.timeSpentSeconds)
      ? obj.timeSpentSeconds
      : Number(obj.timeSpentSeconds ?? 0);

  return {
    id: String(obj.id ?? ''),
    ...(author !== undefined ? { author } : {}),
    ...(updateAuthor !== undefined ? { updateAuthor } : {}),
    comment: String(obj.comment ?? ''),
    commentFormat: 'wiki',
    created,
    updated,
    started,
    timeSpent: String(obj.timeSpent ?? ''),
    timeSpentSeconds: Number.isFinite(timeSpentSeconds) ? timeSpentSeconds : 0,
    ...(visibility !== undefined ? { visibility } : {}),
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function pad3(n: number): string {
  return String(n).padStart(3, '0');
}

/**
 * Normalizes ISO-8601 timestamps into Jira REST API v2's strict
 * `yyyy-MM-dd'T'HH:mm:ss.SSSZ` format (e.g. `2026-12-29T11:00:00.000+0800`).
 */
export function formatJiraStartedTimestamp(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new JiraBridgeError('validation', 'started must be a valid ISO-8601 timestamp');
  }

  const explicitMatch = trimmed.match(
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:?\d{2})?$/i,
  );
  if (!explicitMatch) {
    throw new JiraBridgeError(
      'validation',
      'started must be a valid ISO-8601 timestamp (e.g. 2026-12-29T11:00:00+08:00)',
    );
  }

  const [, datePart, timePart, msPart, tzPart] = explicitMatch;
  const ms = (msPart ?? '000').padEnd(3, '0');

  if (tzPart) {
    const normalizedTz = tzPart.toUpperCase() === 'Z' ? '+0000' : tzPart.replace(':', '');
    const isoForCheck = `${datePart}T${timePart}.${ms}${normalizedTz.slice(0, 3)}:${normalizedTz.slice(3)}`;
    const parsed = Date.parse(isoForCheck);
    if (!Number.isFinite(parsed)) {
      throw new JiraBridgeError('validation', 'started contains an invalid calendar date or time');
    }
    return `${datePart}T${timePart}.${ms}${normalizedTz}`;
  }

  const localDate = new Date(`${datePart}T${timePart}.${ms}`);
  if (!Number.isFinite(localDate.getTime())) {
    throw new JiraBridgeError('validation', 'started contains an invalid calendar date or time');
  }
  const offsetMinutes = -localDate.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absMin = Math.abs(offsetMinutes);
  const tzHours = pad2(Math.floor(absMin / 60));
  const tzMins = pad2(absMin % 60);
  return `${localDate.getFullYear()}-${pad2(localDate.getMonth() + 1)}-${pad2(localDate.getDate())}T${pad2(localDate.getHours())}:${pad2(localDate.getMinutes())}:${pad2(localDate.getSeconds())}.${pad3(localDate.getMilliseconds())}${sign}${tzHours}${tzMins}`;
}

function parseDcSprintString(item: unknown): { id?: string; name: string; state?: string } | string {
  if (typeof item === 'string') {
    const match = item.match(/com\.atlassian\.greenhopper\.service\.sprint\.Sprint@[^[]+\[([^\]]+)\]/);
    if (!match) {
      return item;
    }
    const kv: Record<string, string> = {};
    for (const part of match[1].split(',')) {
      const idx = part.indexOf('=');
      if (idx > 0) {
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        kv[k] = v;
      }
    }
    if (kv.name) {
      return {
        ...(kv.id && kv.id !== '<null>' ? { id: kv.id } : {}),
        name: kv.name,
        ...(kv.state && kv.state !== '<null>' ? { state: kv.state } : {}),
      };
    }
    return item;
  }
  const obj = asRecord(item);
  if (obj && typeof obj.name === 'string') {
    return {
      ...(obj.id !== undefined ? { id: String(obj.id) } : {}),
      name: obj.name,
      ...(typeof obj.state === 'string' ? { state: obj.state } : {}),
    };
  }
  return String(item ?? '');
}

function isSprintArrayItem(item: unknown, schemaCustom?: string): boolean {
  if (schemaCustom === SPRINT_CUSTOM_TYPE) return true;
  if (typeof item === 'string' && item.includes('com.atlassian.greenhopper.service.sprint.Sprint@')) {
    return true;
  }
  return false;
}

export function normalizeFieldValue(
  fieldId: string,
  rawValue: unknown,
  entry?: FieldCatalogEntry,
): unknown {
  if (rawValue === null || rawValue === undefined) {
    return null;
  }

  const schemaType = entry?.schemaType;
  const schemaSystem = entry?.schemaSystem;

  // parent
  if (fieldId === 'parent' || schemaSystem === 'parent') {
    const obj = asRecord(rawValue);
    if (!obj) return rawValue;
    const fields = asRecord(obj.fields);
    const status = fields?.status ? normalizeStatus(fields.status) : undefined;
    return {
      key: String(obj.key ?? ''),
      summary: String(fields?.summary ?? obj.summary ?? ''),
      ...(status !== undefined ? { status } : {}),
    };
  }

  // issuelinks
  if (fieldId === 'issuelinks' || schemaSystem === 'issuelinks') {
    if (!Array.isArray(rawValue)) return rawValue;
    const links: Array<{
      type: string;
      direction: 'inward' | 'outward';
      key: string;
      summary: string;
      status?: Status;
    }> = [];
    for (const item of rawValue) {
      const linkObj = asRecord(item);
      if (!linkObj) continue;
      const typeObj = asRecord(linkObj.type);
      const inward = asRecord(linkObj.inwardIssue);
      const outward = asRecord(linkObj.outwardIssue);
      const target = inward ?? outward;
      if (!target) continue;
      const direction: 'inward' | 'outward' = inward ? 'inward' : 'outward';
      const targetFields = asRecord(target.fields);
      const status = targetFields?.status ? normalizeStatus(targetFields.status) : undefined;
      links.push({
        type: String(typeObj?.name ?? ''),
        direction,
        key: String(target.key ?? ''),
        summary: String(targetFields?.summary ?? ''),
        ...(status !== undefined ? { status } : {}),
      });
    }
    return links;
  }

  switch (schemaType) {
    case 'string':
    case 'text':
    case 'url':
    case 'date':
    case 'datetime':
      return typeof rawValue === 'string' ? rawValue : String(rawValue);

    case 'number': {
      if (typeof rawValue === 'number') return rawValue;
      const n = Number(rawValue);
      return Number.isFinite(n) ? n : rawValue;
    }

    case 'option': {
      const obj = asRecord(rawValue);
      if (!obj) {
        return { value: String(rawValue) } satisfies FieldOption;
      }
      return {
        ...(obj.id !== undefined ? { id: String(obj.id) } : {}),
        value: String(obj.value ?? obj.name ?? ''),
      } satisfies FieldOption;
    }

    case 'resolution':
    case 'priority':
    case 'version':
    case 'component': {
      const obj = asRecord(rawValue);
      if (!obj) return { name: String(rawValue) };
      return {
        ...(obj.id !== undefined ? { id: String(obj.id) } : {}),
        name: String(obj.name ?? obj.value ?? ''),
      };
    }

    case 'user':
      return normalizeUser(rawValue);

    case 'array': {
      if (!Array.isArray(rawValue)) return rawValue;
      if (rawValue.some((el) => isSprintArrayItem(el, entry?.schemaCustom))) {
        return rawValue.map((el) => parseDcSprintString(el));
      }
      return rawValue.map((el) => {
        if (typeof el === 'string') return el;
        const obj = asRecord(el);
        if (obj) {
          return String(obj.name ?? obj.value ?? obj.displayName ?? obj.key ?? '');
        }
        return String(el ?? '');
      });
    }

    default:
      // Fallback for known extended system fields if catalog lacks entry
      if (fieldId === 'resolution') {
        const obj = asRecord(rawValue);
        if (obj) {
          return {
            ...(obj.id !== undefined ? { id: String(obj.id) } : {}),
            name: String(obj.name ?? ''),
          };
        }
      }
      if (fieldId === 'components' || fieldId === 'fixVersions' || fieldId === 'versions') {
        if (Array.isArray(rawValue)) {
          return rawValue.map((el) => {
            const obj = asRecord(el);
            return obj ? String(obj.name ?? obj.value ?? '') : String(el ?? '');
          });
        }
      }
      return rawValue;
  }
}

function isEmptyFieldValue(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  if (typeof v === 'string' && v.length === 0) return true;
  if (Array.isArray(v) && v.length === 0) return true;
  return false;
}

function isLexoRankField(entry?: FieldCatalogEntry): boolean {
  return entry?.schemaCustom === LEXORANK_CUSTOM_TYPE;
}

function isDevSummaryField(rawVal: unknown, entry?: FieldCatalogEntry): boolean {
  if (entry?.schemaCustom === DEV_SUMMARY_CUSTOM_TYPE) return true;
  return (
    typeof rawVal === 'string' &&
    rawVal.includes('com.atlassian.jira.plugin.devstatus.rest.SummaryBean')
  );
}

/**
 * 4A: Parses Jira DC Development Panel SummaryBean Java toString() into a concise
 * human-readable summary. Returns null when all counts are 0 so default detail mode
 * automatically hides empty internal dev-status beans.
 */
export function parseDevSummaryBean(rawVal: unknown): string | null {
  if (typeof rawVal !== 'string') return null;

  const extractInt = (re: RegExp): number => {
    const m = rawVal.match(re);
    return m ? Number(m[1]) || 0 : 0;
  };

  const openPr = extractInt(/openCount=(\d+)/);
  const mergedPr = extractInt(/mergedCount=(\d+)/);
  const declinedPr = extractInt(/declinedCount=(\d+)/);
  const branchCount = extractInt(/branch=[^}]*?count=(\d+)/);
  const commitCount = extractInt(/repository=[^}]*?count=(\d+)/);
  const buildCount = extractInt(/build=[^}]*?count=(\d+)/);

  const parts: string[] = [];
  const prBits: string[] = [];
  if (openPr > 0) prBits.push(`${openPr} 打开`);
  if (mergedPr > 0) prBits.push(`${mergedPr} 已合并`);
  if (declinedPr > 0) prBits.push(`${declinedPr} 已拒绝`);
  if (prBits.length > 0) parts.push(`PR: ${prBits.join(' / ')}`);
  if (branchCount > 0) parts.push(`分支: ${branchCount}`);
  if (commitCount > 0) parts.push(`提交: ${commitCount}`);
  if (buildCount > 0) parts.push(`构建: ${buildCount}`);

  return parts.length > 0 ? parts.join(' · ') : null;
}

export interface NormalizeIssueOptions {
  mode: 'search' | 'detail';
  baseUrl: string;
  explicitFields?: string[];
  fieldCatalog?: Map<string, FieldCatalogEntry>;
}

export function normalizeIssue(raw: unknown, options: NormalizeIssueOptions): Issue {
  const obj = asRecord(raw) ?? {};
  const rawFields = asRecord(obj.fields) ?? {};
  const explicitSet = options.explicitFields ? new Set(options.explicitFields) : undefined;

  const includeDescription =
    options.mode === 'detail' || Boolean(explicitSet?.has('description'));
  const includeAttachments =
    options.mode === 'detail' || Boolean(explicitSet?.has('attachment'));

  const labels = Array.isArray(rawFields.labels)
    ? rawFields.labels.map((l) => String(l))
    : [];

  const fieldsOut: Record<string, IssueFieldValue> = {};

  if (explicitSet) {
    for (const fieldId of explicitSet) {
      if (DETAIL_BASE_FIELD_SET.has(fieldId)) continue;
      const entry = options.fieldCatalog?.get(fieldId);
      const rawVal = rawFields[fieldId];
      const normalizedVal = isDevSummaryField(rawVal, entry)
        ? parseDevSummaryBean(rawVal)
        : normalizeFieldValue(fieldId, rawVal, entry);
      fieldsOut[fieldId] = {
        id: fieldId,
        name: entry?.name ?? fieldId,
        custom: entry?.custom ?? fieldId.startsWith('customfield_'),
        ...(entry?.schemaType !== undefined ? { schemaType: entry.schemaType } : {}),
        value: normalizedVal,
      };
    }
  } else if (options.mode === 'detail') {
    for (const [fieldId, rawVal] of Object.entries(rawFields)) {
      if (DETAIL_BASE_FIELD_SET.has(fieldId)) continue;
      if (isEmptyFieldValue(rawVal)) continue;

      const entry = options.fieldCatalog?.get(fieldId);
      if (isLexoRankField(entry)) continue;

      const isCustom = entry?.custom ?? fieldId.startsWith('customfield_');
      const isExtendedSystem = EXTENDED_SYSTEM_FIELD_SET.has(fieldId);
      if (!isCustom && !isExtendedSystem) continue;

      if (isDevSummaryField(rawVal, entry)) {
        const parsedSummary = parseDevSummaryBean(rawVal);
        if (parsedSummary === null) continue;
        fieldsOut[fieldId] = {
          id: fieldId,
          name: entry?.name ?? fieldId,
          custom: isCustom,
          schemaType: 'string',
          value: parsedSummary,
        };
        continue;
      }

      fieldsOut[fieldId] = {
        id: fieldId,
        name: entry?.name ?? fieldId,
        custom: isCustom,
        ...(entry?.schemaType !== undefined ? { schemaType: entry.schemaType } : {}),
        value: normalizeFieldValue(fieldId, rawVal, entry),
      };
    }
  }

  const priority = normalizePriority(rawFields.priority);
  const assignee = rawFields.assignee ? normalizeUser(rawFields.assignee) : undefined;
  const reporter = rawFields.reporter ? normalizeUser(rawFields.reporter) : undefined;

  const issue: Issue = {
    key: String(obj.key ?? ''),
    id: String(obj.id ?? ''),
    summary: String(rawFields.summary ?? ''),
    status: normalizeStatus(rawFields.status),
    issueType: normalizeIssueType(rawFields.issuetype),
    ...(priority !== undefined ? { priority } : {}),
    ...(assignee !== undefined ? { assignee } : {}),
    ...(reporter !== undefined ? { reporter } : {}),
    created: String(rawFields.created ?? ''),
    updated: String(rawFields.updated ?? ''),
    labels,
    fields: fieldsOut,
  };

  if (includeDescription) {
    issue.description = typeof rawFields.description === 'string' ? rawFields.description : '';
    issue.descriptionFormat = 'wiki';
  }

  if (options.mode === 'detail') {
    const timeTracking = normalizeTimeTracking(rawFields.timetracking);
    if (timeTracking !== undefined) {
      issue.timeTracking = timeTracking;
    }
  }

  if (includeAttachments) {
    issue.attachments = Array.isArray(rawFields.attachment)
      ? rawFields.attachment.map((att) => normalizeAttachment(att, options.baseUrl))
      : [];
  }

  return issue;
}

const SUPPORTED_SCALAR_TRANSITION_TYPES = new Set([
  'string',
  'number',
  'option',
  'date',
  'datetime',
  'user',
  'resolution',
  'priority',
  'version',
  'component',
]);

const SUPPORTED_ARRAY_ITEM_TYPES = new Set([
  'string',
  'option',
  'user',
  'version',
  'component',
]);

export function isSupportedTransitionFieldType(schemaType: string, schemaItems?: string): boolean {
  if (SUPPORTED_SCALAR_TRANSITION_TYPES.has(schemaType)) {
    return true;
  }
  if (schemaType === 'array') {
    return schemaItems !== undefined && SUPPORTED_ARRAY_ITEM_TYPES.has(schemaItems);
  }
  return false;
}

export function normalizeFieldMeta(id: string, raw: unknown): FieldMeta {
  const obj = asRecord(raw) ?? {};
  const schema = asRecord(obj.schema) ?? {};
  const schemaType = typeof schema.type === 'string' ? schema.type : 'unknown';
  const schemaItems = typeof schema.items === 'string' ? schema.items : undefined;
  const schemaSystem = typeof schema.system === 'string' ? schema.system : undefined;

  let allowedValues: FieldOption[] | undefined;
  if (Array.isArray(obj.allowedValues)) {
    allowedValues = obj.allowedValues.map((item) => {
      const itemObj = asRecord(item);
      if (!itemObj) {
        return { value: String(item) };
      }
      return {
        ...(itemObj.id !== undefined ? { id: String(itemObj.id) } : {}),
        value: String(itemObj.value ?? itemObj.name ?? ''),
      };
    });
  }

  const operations = Array.isArray(obj.operations)
    ? obj.operations.map((op) => String(op))
    : undefined;

  return {
    id,
    name: String(obj.name ?? id),
    required: Boolean(obj.required),
    schemaType,
    ...(schemaItems !== undefined ? { schemaItems } : {}),
    ...(schemaSystem !== undefined ? { schemaSystem } : {}),
    ...(allowedValues !== undefined ? { allowedValues } : {}),
    ...(typeof obj.hasDefaultValue === 'boolean'
      ? { hasDefaultValue: obj.hasDefaultValue }
      : {}),
    ...(operations !== undefined ? { operations } : {}),
    supported: isSupportedTransitionFieldType(schemaType, schemaItems),
  };
}

export function normalizeTransition(raw: unknown): Transition {
  const obj = asRecord(raw) ?? {};
  const fieldsObj = asRecord(obj.fields) ?? {};
  const screenFields: FieldMeta[] = Object.entries(fieldsObj).map(([fieldId, meta]) =>
    normalizeFieldMeta(fieldId, meta),
  );
  const requiredFields = screenFields.filter((f) => f.required);

  return {
    id: String(obj.id ?? ''),
    name: String(obj.name ?? ''),
    to: normalizeStatus(obj.to),
    hasScreen: Boolean(obj.hasScreen),
    requiredFields,
    screenFields,
  };
}

function optionalNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function toNonNegativeCount(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
}

export function normalizeProjectVersion(raw: unknown): ProjectVersion {
  const obj = asRecord(raw) ?? {};
  return {
    id: String(obj.id ?? ''),
    name: String(obj.name ?? ''),
    released: Boolean(obj.released),
    archived: Boolean(obj.archived),
    overdue: Boolean(obj.overdue),
    ...(optionalNonEmptyString(obj.description) !== undefined
      ? { description: optionalNonEmptyString(obj.description) }
      : {}),
    ...(optionalNonEmptyString(obj.startDate) !== undefined
      ? { startDate: optionalNonEmptyString(obj.startDate) }
      : {}),
    ...(optionalNonEmptyString(obj.releaseDate) !== undefined
      ? { releaseDate: optionalNonEmptyString(obj.releaseDate) }
      : {}),
  };
}

export function normalizeVersionCounts(
  relatedRaw: unknown,
  unresolvedRaw: unknown,
): VersionIssueCounts {
  const related = asRecord(relatedRaw) ?? {};
  const unresolved = asRecord(unresolvedRaw);
  // Jira DC REST v2 returns a plain integer for /version/{id}/unresolvedIssueCount;
  // tolerate object wrappers such as { count } used by proxies or older fixtures.
  const unresolvedValue = unresolved
    ? unresolved.count ?? unresolved.issuesUnresolvedCount ?? 0
    : unresolvedRaw;
  const issuesFixedCount = toNonNegativeCount(
    related.issuesFixedCount ?? related.fixedCount ?? 0,
  );
  const issuesUnresolvedCount = toNonNegativeCount(unresolvedValue);
  const issuesAffectedCount = toNonNegativeCount(
    related.issuesAffectedCount ?? related.affectedCount ?? related.issueCount ?? 0,
  );
  return {
    issuesFixedCount,
    issuesUnresolvedCount,
    issuesResolvedCount: Math.max(0, issuesFixedCount - issuesUnresolvedCount),
    issuesAffectedCount,
  };
}

function normalizeRawChangeItem(raw: unknown): ActivityRawChangeItem | undefined {
  const obj = asRecord(raw);
  if (!obj) return undefined;
  const field = optionalNonEmptyString(obj.field);
  const fieldId = optionalNonEmptyString(obj.fieldId);
  if (field === undefined && fieldId === undefined) return undefined;
  const item: ActivityRawChangeItem = {};
  if (field !== undefined) item.field = field;
  if (fieldId !== undefined) item.fieldId = fieldId;
  if (typeof obj.fromString === 'string') item.fromString = obj.fromString;
  const rawToDisplay = Object.entries(obj).find(([k]) => k === 'toString')?.[1];
  if (typeof rawToDisplay === 'string') item.toDisplay = rawToDisplay;
  if (obj.from !== undefined && obj.from !== null) item.from = String(obj.from);
  if (obj.to !== undefined && obj.to !== null) item.to = String(obj.to);
  return item;
}

function normalizeRawHistory(raw: unknown): ActivityRawHistory | undefined {
  const obj = asRecord(raw);
  if (!obj) return undefined;
  const id = optionalNonEmptyString(obj.id);
  if (id === undefined) return undefined;
  const items = Array.isArray(obj.items)
    ? obj.items
        .map(normalizeRawChangeItem)
        .filter((item): item is ActivityRawChangeItem => item !== undefined)
    : [];
  return {
    id,
    created: String(obj.created ?? ''),
    ...(obj.author ? { author: normalizeUser(obj.author) } : {}),
    items,
  };
}

function normalizeRawComment(raw: unknown): ActivityRawComment | undefined {
  const obj = asRecord(raw);
  if (!obj) return undefined;
  const id = optionalNonEmptyString(obj.id);
  if (id === undefined) return undefined;
  return {
    id,
    body: String(obj.body ?? ''),
    created: String(obj.created ?? ''),
    ...(obj.author ? { author: normalizeUser(obj.author) } : {}),
  };
}

export function normalizeActivityIssue(raw: unknown): ActivityIssueRecord {
  const obj = asRecord(raw) ?? {};
  const rawFields = asRecord(obj.fields) ?? {};
  const commentObj = asRecord(rawFields.comment);
  const changelogObj = asRecord(obj.changelog);
  const comments = Array.isArray(commentObj?.comments)
    ? commentObj.comments
        .map(normalizeRawComment)
        .filter((c): c is ActivityRawComment => c !== undefined)
    : [];
  const histories = Array.isArray(changelogObj?.histories)
    ? changelogObj.histories
        .map(normalizeRawHistory)
        .filter((h): h is ActivityRawHistory => h !== undefined)
    : [];

  return {
    key: String(obj.key ?? ''),
    summary: String(rawFields.summary ?? ''),
    created: String(rawFields.created ?? ''),
    updated: String(rawFields.updated ?? ''),
    ...(rawFields.creator ? { creator: normalizeUser(rawFields.creator) } : {}),
    fields: rawFields,
    histories,
    comments,
  };
}
