import type { JsonSchema } from '../dto/types.js';

const CONNECTION_PROP: JsonSchema = {
  type: 'string',
  pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$',
};

const ISSUE_KEY_PROP: JsonSchema = {
  type: 'string',
  pattern: '^[A-Za-z][A-Za-z0-9_]*-[0-9]+$',
};

const PROJECT_KEY_PROP: JsonSchema = {
  type: 'string',
  pattern: '^[A-Za-z][A-Za-z0-9_]*$',
};

const ATTACHMENT_ITEM_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    filePath: {
      type: 'string',
      minLength: 1,
      description:
        'Local filesystem path to read and upload (local/loopback mode; disabled in remote MCP server mode). Provide either filePath or contentBase64.',
    },
    contentBase64: {
      type: 'string',
      minLength: 1,
      description:
        'Base64-encoded file bytes (requires filename). Provide either filePath or contentBase64.',
    },
    filename: {
      type: 'string',
      minLength: 1,
      maxLength: 255,
      description:
        'Attachment filename (required when using contentBase64; optional display name override for filePath).',
    },
    mimeType: {
      type: 'string',
      minLength: 1,
      maxLength: 128,
      description: 'Optional MIME type hint (e.g. "image/png", "text/plain").',
    },
  },
  oneOf: [
    { required: ['filePath'], not: { required: ['contentBase64'] } },
    { required: ['contentBase64', 'filename'], not: { required: ['filePath'] } },
  ],
};

const ATTACHMENTS_ARRAY_PROP: JsonSchema = {
  type: 'array',
  minItems: 1,
  maxItems: 10,
  items: ATTACHMENT_ITEM_SCHEMA,
  description:
    'Files to upload (1..10 items, max 20 MiB per file). Each item provides either filePath (local) or contentBase64 + filename.',
};

export const TOOL_INPUT_SCHEMAS: Record<string, JsonSchema> = {
  jira_search_issues: {
    type: 'object',
    additionalProperties: false,
    required: ['scope'],
    properties: {
      scope: {
        oneOf: [
          {
            type: 'object',
            additionalProperties: false,
            required: ['projectKey'],
            properties: { projectKey: PROJECT_KEY_PROP },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['jql'],
            properties: { jql: { type: 'string', minLength: 1, maxLength: 4096 } },
          },
        ],
      },
      maxResults: { type: 'integer', minimum: 1, maximum: 100, default: 30 },
      startAt: { type: 'integer', minimum: 0, default: 0 },
      fields: { type: 'array', items: { type: 'string', minLength: 1 }, uniqueItems: true },
      connection: CONNECTION_PROP,
    },
  },
  jira_get_issue: {
    type: 'object',
    additionalProperties: false,
    required: ['key'],
    properties: {
      key: ISSUE_KEY_PROP,
      fields: { type: 'array', items: { type: 'string', minLength: 1 }, uniqueItems: true },
      connection: CONNECTION_PROP,
    },
  },
  jira_get_comments: {
    type: 'object',
    additionalProperties: false,
    required: ['key'],
    properties: {
      key: ISSUE_KEY_PROP,
      connection: CONNECTION_PROP,
    },
  },
  jira_add_comment: {
    type: 'object',
    additionalProperties: false,
    required: ['key', 'body'],
    properties: {
      key: ISSUE_KEY_PROP,
      body: { type: 'string', minLength: 1, maxLength: 32767 },
      attachments: ATTACHMENTS_ARRAY_PROP,
      appendAttachmentRefs: {
        type: 'boolean',
        default: true,
        description:
          'When attachments are provided, automatically append Jira wiki references (!img! / [^file]) not already present in body (default true).',
      },
      connection: CONNECTION_PROP,
    },
  },
  jira_issue_attachment: {
    type: 'object',
    additionalProperties: false,
    properties: {
      action: {
        type: 'string',
        enum: ['add', 'list', 'delete'],
        default: 'add',
        description:
          'Attachment operation: "add" (default, upload 1..10 files to an issue), "list" (list issue attachments metadata), or "delete" (delete an attachment by attachmentId).',
      },
      key: ISSUE_KEY_PROP,
      attachments: ATTACHMENTS_ARRAY_PROP,
      attachmentId: {
        type: 'string',
        pattern: '^[A-Za-z0-9_-]{1,64}$',
        description: 'Jira attachment ID (required when action is "delete").',
      },
      connection: CONNECTION_PROP,
    },
    oneOf: [
      {
        required: ['action', 'key', 'attachments'],
        properties: { action: { const: 'add' } },
        not: { required: ['attachmentId'] },
      },
      {
        required: ['key', 'attachments'],
        not: { required: ['action'] },
      },
      {
        required: ['action', 'key'],
        properties: { action: { const: 'list' } },
        not: { required: ['attachments'] },
      },
      {
        required: ['action', 'attachmentId'],
        properties: { action: { const: 'delete' } },
        not: { required: ['attachments'] },
      },
    ],
  },
  jira_get_worklogs: {
    type: 'object',
    additionalProperties: false,
    required: ['key'],
    properties: {
      key: ISSUE_KEY_PROP,
      connection: CONNECTION_PROP,
    },
  },
  jira_add_worklog: {
    type: 'object',
    additionalProperties: false,
    required: ['key'],
    properties: {
      key: ISSUE_KEY_PROP,
      timeSpent: {
        type: 'string',
        minLength: 1,
        description: 'Human-readable Jira duration string, e.g. "2h 30m" or "1d". Provide either timeSpent or timeSpentSeconds.',
      },
      timeSpentSeconds: {
        type: 'integer',
        minimum: 1,
        description: 'Time spent in positive integer seconds. Provide either timeSpent or timeSpentSeconds.',
      },
      started: {
        type: 'string',
        minLength: 1,
        description: 'Optional ISO-8601 start timestamp (e.g. "2026-12-29T11:00:00+08:00"); defaults to current time on Jira.',
      },
      comment: {
        type: 'string',
        minLength: 1,
        maxLength: 32767,
        description: 'Optional worklog description (1..32767 chars, non-whitespace). Stored on the worklog entry only (does NOT create an issue comment).',
      },
      adjustEstimate: {
        type: 'string',
        enum: ['auto', 'leave', 'new', 'manual'],
        default: 'auto',
        description: 'How to adjust remaining estimate: auto (default), leave, new (requires newEstimate), manual (requires reduceBy).',
      },
      newEstimate: {
        type: 'string',
        minLength: 1,
        description: 'Required when adjustEstimate is "new", e.g. "1d 2h".',
      },
      reduceBy: {
        type: 'string',
        minLength: 1,
        description: 'Required when adjustEstimate is "manual", e.g. "2h".',
      },
      visibility: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'value'],
        properties: {
          type: { type: 'string', enum: ['group', 'role'] },
          value: { type: 'string', minLength: 1 },
        },
      },
      connection: CONNECTION_PROP,
    },
    oneOf: [
      { required: ['timeSpent'], not: { required: ['timeSpentSeconds'] } },
      { required: ['timeSpentSeconds'], not: { required: ['timeSpent'] } },
    ],
  },
  jira_get_transitions: {
    type: 'object',
    additionalProperties: false,
    required: ['key'],
    properties: {
      key: ISSUE_KEY_PROP,
      connection: CONNECTION_PROP,
    },
  },
  jira_transition_issue: {
    type: 'object',
    additionalProperties: false,
    required: ['key', 'transitionId'],
    properties: {
      key: ISSUE_KEY_PROP,
      transitionId: { type: 'string', minLength: 1 },
      fields: { type: 'object' },
      comment: {
        type: 'string',
        minLength: 1,
        maxLength: 32767,
        description: 'Optional transition comment (1..32767 chars, non-whitespace)',
      },
      attachments: ATTACHMENTS_ARRAY_PROP,
      appendAttachmentRefs: {
        type: 'boolean',
        default: true,
        description:
          'When both attachments and comment are provided, automatically append Jira wiki references (!img! / [^file]) not already present in comment (default true).',
      },
      connection: CONNECTION_PROP,
    },
  },
  jira_assign_issue: {
    type: 'object',
    additionalProperties: false,
    required: ['key'],
    properties: {
      key: ISSUE_KEY_PROP,
      user: { type: 'string', minLength: 1 },
      toCurrentUser: { type: 'boolean', const: true },
      connection: CONNECTION_PROP,
    },
    oneOf: [
      { required: ['user'], not: { required: ['toCurrentUser'] } },
      { required: ['toCurrentUser'], not: { required: ['user'] } },
    ],
  },
  jira_search_users: {
    type: 'object',
    additionalProperties: false,
    required: ['query'],
    properties: {
      query: { type: 'string', minLength: 2 },
      maxResults: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
      connection: CONNECTION_PROP,
    },
  },
  jira_get_myself: {
    type: 'object',
    additionalProperties: false,
    properties: {
      connection: CONNECTION_PROP,
    },
  },
  jira_list_projects: {
    type: 'object',
    additionalProperties: false,
    properties: {
      connection: CONNECTION_PROP,
    },
  },
  jira_list_statuses: {
    type: 'object',
    additionalProperties: false,
    properties: {
      projectKey: PROJECT_KEY_PROP,
      connection: CONNECTION_PROP,
    },
  },
  jira_list_fields: {
    type: 'object',
    additionalProperties: false,
    properties: {
      connection: CONNECTION_PROP,
    },
  },
  jira_list_issuetypes: {
    type: 'object',
    additionalProperties: false,
    properties: {
      connection: CONNECTION_PROP,
    },
  },
  jira_get_createmeta: {
    type: 'object',
    additionalProperties: false,
    required: ['projectKey', 'issueTypeId'],
    properties: {
      projectKey: PROJECT_KEY_PROP,
      issueTypeId: { type: 'string', minLength: 1 },
      connection: CONNECTION_PROP,
    },
  },
  jira_list_versions: {
    type: 'object',
    additionalProperties: false,
    required: ['projectKey'],
    properties: {
      projectKey: PROJECT_KEY_PROP,
      status: {
        type: 'string',
        enum: ['unreleased', 'released', 'archived', 'all'],
        default: 'all',
      },
      startAt: { type: 'integer', minimum: 0, default: 0 },
      maxResults: {
        type: 'integer',
        minimum: 1,
        maximum: 100,
        default: 20,
      },
      connection: CONNECTION_PROP,
    },
  },
  jira_get_version_counts: {
    type: 'object',
    additionalProperties: false,
    required: ['versionId'],
    properties: {
      versionId: { type: 'string', minLength: 1 },
      connection: CONNECTION_PROP,
    },
  },
  jira_get_activity: {
    type: 'object',
    additionalProperties: false,
    required: ['scope'],
    properties: {
      scope: {
        oneOf: [
          {
            type: 'object',
            additionalProperties: false,
            required: ['projectKey'],
            properties: { projectKey: PROJECT_KEY_PROP },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['jql'],
            properties: { jql: { type: 'string', minLength: 1, maxLength: 4096 } },
          },
        ],
      },
      startAt: { type: 'integer', minimum: 0, default: 0 },
      maxIssues: { type: 'integer', minimum: 1, maximum: 30, default: 15 },
      maxEvents: { type: 'integer', minimum: 1, maximum: 500, default: 100 },
      types: {
        type: 'array',
        items: { type: 'string', enum: ['created', 'change', 'comment'] },
        uniqueItems: true,
      },
      connection: CONNECTION_PROP,
    },
  },
};
