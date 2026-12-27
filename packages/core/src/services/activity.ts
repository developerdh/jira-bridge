import type {
  ActivityChange,
  ActivityEvent,
  ActivityIssueRecord,
  ActivityRawChangeItem,
  ActivityEventType,
} from '../dto/types.js';

export const DEFAULT_ACTIVITY_MAX_ISSUES = 15;
export const MAX_ACTIVITY_MAX_ISSUES = 30;
export const DEFAULT_ACTIVITY_MAX_EVENTS = 100;
export const MAX_ACTIVITY_MAX_EVENTS = 500;
export const ACTIVITY_EVENT_TYPES: readonly ActivityEventType[] = [
  'created',
  'change',
  'comment',
];

/** Focus fields for change history (internal Rank/sort noise is ignored). */
export const ACTIVITY_FOCUS_FIELDS = [
  'status',
  'assignee',
  'Fix Version',
  'priority',
  'resolution',
  'summary',
  'description',
] as const;

const FOCUS_FIELD_ALIASES: Record<string, (typeof ACTIVITY_FOCUS_FIELDS)[number]> = {
  status: 'status',
  assignee: 'assignee',
  'fix version': 'Fix Version',
  'fix version/s': 'Fix Version',
  fixversions: 'Fix Version',
  priority: 'priority',
  resolution: 'resolution',
  summary: 'summary',
  description: 'description',
};

const INITIAL_FIELD_MAP: Array<[string, (typeof ACTIVITY_FOCUS_FIELDS)[number]]> = [
  ['status', 'status'],
  ['assignee', 'assignee'],
  ['fixVersions', 'Fix Version'],
  ['priority', 'priority'],
  ['resolution', 'resolution'],
  ['summary', 'summary'],
  ['description', 'description'],
];

function isPresent(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function normalizeFocusField(item: ActivityRawChangeItem): (typeof ACTIVITY_FOCUS_FIELDS)[number] | undefined {
  const fieldId = item.fieldId?.trim().toLowerCase();
  if (fieldId && fieldId in FOCUS_FIELD_ALIASES) {
    return FOCUS_FIELD_ALIASES[fieldId];
  }
  const field = item.field?.trim().toLowerCase();
  if (field && field in FOCUS_FIELD_ALIASES) {
    return FOCUS_FIELD_ALIASES[field];
  }
  return undefined;
}

function toChange(item: ActivityRawChangeItem, field: string): ActivityChange {
  const from = item.fromString ?? item.from;
  const to = item.toDisplay ?? item.to;
  return {
    field,
    ...(from !== undefined && from !== null ? { from: String(from) } : {}),
    ...(to !== undefined && to !== null ? { to: String(to) } : {}),
  };
}

function compareTimestamp(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
    return tb - ta;
  }
  return b.localeCompare(a);
}

function compareEventsDesc(a: ActivityEvent, b: ActivityEvent): number {
  const byTime = compareTimestamp(a.timestamp, b.timestamp);
  return byTime !== 0 ? byTime : b.id.localeCompare(a.id);
}

/**
 * Flattens one batch of activity issue records into deterministic, deduplicated
 * events sorted newest-first. Creation histories (created === issue.created) are
 * folded into the `created` event's `fields` to avoid duplicate noise.
 */
export function flattenActivityEvents(records: ActivityIssueRecord[]): ActivityEvent[] {
  const byId = new Map<string, ActivityEvent>();

  function add(event: ActivityEvent): void {
    if (!byId.has(event.id)) {
      byId.set(event.id, event);
    }
  }

  for (const record of records) {
    const key = record.key;
    const summary = record.summary;
    const created = record.created;

    if (created) {
      const createdFields = new Set<string>();
      for (const history of record.histories) {
        if (history.created !== created) continue;
        for (const item of history.items) {
          const field = normalizeFocusField(item);
          if (field) createdFields.add(field);
        }
      }
      for (const [rawField, canonical] of INITIAL_FIELD_MAP) {
        if (isPresent(record.fields[rawField])) {
          createdFields.add(canonical);
        }
      }
      add({
        id: `created:${key}`,
        type: 'created',
        issueKey: key,
        issueSummary: summary,
        timestamp: created,
        ...(record.creator ? { author: record.creator } : {}),
        fields: [...createdFields],
      });
    }

    for (const history of record.histories) {
      if (history.created === created) continue;
      if (!history.id) continue;
      const changes: ActivityChange[] = [];
      for (const item of history.items) {
        const field = normalizeFocusField(item);
        if (field) changes.push(toChange(item, field));
      }
      if (changes.length === 0) continue;
      add({
        id: `history:${key}:${history.id}`,
        type: 'change',
        issueKey: key,
        issueSummary: summary,
        timestamp: history.created,
        ...(history.author ? { author: history.author } : {}),
        changes,
      });
    }

    for (const comment of record.comments) {
      if (!comment.id) continue;
      add({
        id: `comment:${key}:${comment.id}`,
        type: 'comment',
        issueKey: key,
        issueSummary: summary,
        timestamp: comment.created,
        ...(comment.author ? { author: comment.author } : {}),
        body: comment.body,
      });
    }
  }

  return [...byId.values()].sort(compareEventsDesc);
}
