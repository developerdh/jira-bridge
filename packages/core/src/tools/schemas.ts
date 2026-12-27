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
      connection: CONNECTION_PROP,
    },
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
