import type { JiraQueryScope } from '../dto/types.js';
import { JiraBridgeError } from '../errors/index.js';

export const PROJECT_KEY_REGEX = /^[A-Za-z][A-Za-z0-9_]*$/;
export const ISSUE_KEY_REGEX = /^[A-Za-z][A-Za-z0-9_]*-[0-9]+$/;
export const MAX_JQL_LENGTH = 4096;
const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;

export function escapeJqlLiteral(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export interface NormalizedScope {
  jql: string;
  projectKey?: string;
}

export function normalizeScope(scope: JiraQueryScope): NormalizedScope {
  if (!scope || typeof scope !== 'object' || Array.isArray(scope)) {
    throw new JiraBridgeError('validation', 'Query scope must be an object');
  }

  const hasProjectKey = scope.projectKey !== undefined;
  const hasJql = scope.jql !== undefined;

  if (hasProjectKey && hasJql) {
    throw new JiraBridgeError(
      'validation',
      'Query scope must specify either projectKey or jql, not both',
    );
  }

  if (!hasProjectKey && !hasJql) {
    throw new JiraBridgeError(
      'validation',
      'Query scope must specify either projectKey or jql',
    );
  }

  if (hasProjectKey) {
    const projectKey = scope.projectKey;
    if (typeof projectKey !== 'string' || !PROJECT_KEY_REGEX.test(projectKey)) {
      throw new JiraBridgeError(
        'validation',
        'Invalid projectKey; must match ^[A-Za-z][A-Za-z0-9_]*$',
      );
    }
    return {
      projectKey,
      jql: `project = "${projectKey}"`,
    };
  }

  const jql = scope.jql;
  if (typeof jql !== 'string' || jql.length === 0 || jql.trim().length === 0) {
    throw new JiraBridgeError('validation', 'JQL must be a non-empty string');
  }
  if (jql.length > MAX_JQL_LENGTH) {
    throw new JiraBridgeError(
      'validation',
      `JQL exceeds maximum length of ${MAX_JQL_LENGTH} characters`,
    );
  }
  if (CONTROL_CHAR_REGEX.test(jql)) {
    throw new JiraBridgeError('validation', 'JQL must not contain control characters');
  }

  return { jql };
}

export function assertValidIssueKey(key: unknown): asserts key is string {
  if (typeof key !== 'string' || !ISSUE_KEY_REGEX.test(key)) {
    throw new JiraBridgeError(
      'validation',
      'Invalid issue key; must match ^[A-Za-z][A-Za-z0-9_]*-[0-9]+$',
    );
  }
}

export function assertValidProjectKey(projectKey: unknown): asserts projectKey is string {
  if (typeof projectKey !== 'string' || !PROJECT_KEY_REGEX.test(projectKey)) {
    throw new JiraBridgeError(
      'validation',
      'Invalid projectKey; must match ^[A-Za-z][A-Za-z0-9_]*$',
    );
  }
}

/**
 * Removes a trailing `ORDER BY ...` clause from a JQL string without touching
 * quoted literals. Used by `getActivity` to enforce `ORDER BY updated DESC`.
 */
export function stripTrailingOrderBy(jql: string): string {
  let quote: string | null = null;
  let escaped = false;
  for (let i = 0; i < jql.length; i++) {
    const ch = jql[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quote !== null && ch === '\\') {
      escaped = true;
      continue;
    }
    if (quote !== null) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === 'O' || ch === 'o') {
      if (/^order\s+by\b/i.test(jql.slice(i))) {
        return jql.slice(0, i).trimEnd();
      }
    }
  }
  return jql.trimEnd();
}
