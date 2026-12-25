import {
  DEFAULT_TIMEOUT_MS,
  normalizeBaseUrl,
  validateConnectionConfig,
  type FetchLike,
  type JiraConnectionConfig,
  type Logger,
  type ToolSelectionPolicy,
} from '@jira-bridge/core';

export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_PORT = 3000;
export const DEFAULT_ENDPOINT_PATH = '/mcp';
export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024; // 1 MiB

export const DEFAULT_SESSION_TTL_MS = 1_800_000;
export const MIN_SESSION_TTL_MS = 60_000;
export const MAX_SESSION_TTL_MS = 86_400_000;

export const DEFAULT_MAX_SESSIONS = 100;
export const MIN_MAX_SESSIONS = 1;
export const MAX_MAX_SESSIONS = 10_000;

export interface AuthTokenEntry {
  token: string;
  label?: string;
}

export interface McpAuthConfig {
  type: 'bearer';
  tokens: AuthTokenEntry[];
  allowedOrigins?: string[];
}

export interface McpConnectionEntry {
  name: string;
  baseUrl?: string;
  url?: string;
  timeoutMs?: number;
  apiVersion?: 'dc-v8.21' | (string & {});
  deploymentMode?: 'dc' | 'cloud' | (string & {});
  pat?: string;
  authRef?: string;
}

export interface McpSessionConfig {
  ttlMs?: number;
  maxSessions?: number;
}

export interface McpServerOptions {
  host?: string;
  port?: number;
  endpointPath?: string;
  maxBodyBytes?: number;
  auth?: McpAuthConfig;
  connections: McpConnectionEntry[];
  session?: McpSessionConfig;
  toolPolicy?: ToolSelectionPolicy;
  logger?: Logger;
  fetch?: FetchLike;
  now?: () => number;
}

export interface NormalizedMcpServerConfig {
  host: string;
  isLoopback: boolean;
  port: number;
  endpointPath: string;
  maxBodyBytes: number;
  auth: {
    type: 'bearer';
    tokens: AuthTokenEntry[];
    allowedOrigins: string[];
  };
  connections: JiraConnectionConfig[];
  loopbackPats: Map<string, string>;
  session: {
    ttlMs: number;
    maxSessions: number;
  };
  toolPolicy: ToolSelectionPolicy;
  logger?: Logger;
  fetch?: FetchLike;
  now: () => number;
}

export function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return normalized === '127.0.0.1' || normalized === '::1' || normalized === 'localhost';
}

export function validateAndNormalizeServerOptions(
  options: McpServerOptions,
): NormalizedMcpServerConfig {
  if (!options || typeof options !== 'object') {
    throw new Error('McpServerOptions is required');
  }

  const host = options.host ?? DEFAULT_HOST;
  if (typeof host !== 'string' || host.trim().length === 0) {
    throw new Error('Invalid host configuration');
  }
  const isLoopback = isLoopbackHost(host);

  const port = options.port ?? DEFAULT_PORT;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid port "${String(port)}"; must be an integer between 0 and 65535`);
  }

  const endpointPath = options.endpointPath ?? DEFAULT_ENDPOINT_PATH;
  if (typeof endpointPath !== 'string' || !endpointPath.startsWith('/')) {
    throw new Error('Invalid endpointPath; must start with "/"');
  }

  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  if (!Number.isInteger(maxBodyBytes) || maxBodyBytes < 1024) {
    throw new Error('Invalid maxBodyBytes; must be an integer >= 1024');
  }

  // Validate session config strictly (Task 7.3)
  const ttlMs = options.session?.ttlMs ?? DEFAULT_SESSION_TTL_MS;
  if (!Number.isInteger(ttlMs) || ttlMs < MIN_SESSION_TTL_MS || ttlMs > MAX_SESSION_TTL_MS) {
    throw new Error(
      `Invalid session.ttlMs "${String(ttlMs)}"; must be an integer between ${MIN_SESSION_TTL_MS} and ${MAX_SESSION_TTL_MS}`,
    );
  }

  const maxSessions = options.session?.maxSessions ?? DEFAULT_MAX_SESSIONS;
  if (
    !Number.isInteger(maxSessions) ||
    maxSessions < MIN_MAX_SESSIONS ||
    maxSessions > MAX_MAX_SESSIONS
  ) {
    throw new Error(
      `Invalid session.maxSessions "${String(maxSessions)}"; must be an integer between ${MIN_MAX_SESSIONS} and ${MAX_MAX_SESSIONS}`,
    );
  }

  // Validate auth config (C-09, C-12)
  const tokens: AuthTokenEntry[] = [];
  const allowedOrigins: string[] = [];

  if (options.auth !== undefined) {
    if (options.auth.type !== 'bearer') {
      throw new Error('Invalid auth.type; only "bearer" is supported');
    }
    if (!Array.isArray(options.auth.tokens)) {
      throw new Error('Invalid auth.tokens; must be an array');
    }
    for (const entry of options.auth.tokens) {
      if (!entry || typeof entry.token !== 'string' || entry.token.length === 0) {
        throw new Error('Each auth.tokens entry must have a non-empty token string');
      }
      tokens.push({
        token: entry.token,
        ...(entry.label !== undefined ? { label: entry.label } : {}),
      });
    }
    if (options.auth.allowedOrigins !== undefined) {
      if (!Array.isArray(options.auth.allowedOrigins)) {
        throw new Error('Invalid auth.allowedOrigins; must be an array of strings');
      }
      for (const origin of options.auth.allowedOrigins) {
        if (typeof origin !== 'string' || origin.trim().length === 0) {
          throw new Error('Each auth.allowedOrigins entry must be a non-empty string');
        }
        allowedOrigins.push(origin.trim());
      }
    }
  }

  if (!isLoopback && tokens.length === 0) {
    throw new Error(
      'Non-loopback MCP server requires auth.type="bearer" and at least one token in auth.tokens',
    );
  }

  // Validate and normalize connections (C-13: server mode strips PAT/authRef)
  if (!Array.isArray(options.connections)) {
    throw new Error('connections must be an array');
  }

  const seenNames = new Set<string>();
  const connections: JiraConnectionConfig[] = [];
  const loopbackPats = new Map<string, string>();

  for (const raw of options.connections) {
    const rawBaseUrl = raw.baseUrl ?? raw.url;
    if (typeof rawBaseUrl !== 'string') {
      throw new Error(`Connection "${raw.name}" must specify baseUrl (or url)`);
    }

    const validated = validateConnectionConfig({
      name: raw.name,
      baseUrl: normalizeBaseUrl(rawBaseUrl),
      timeoutMs: raw.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      ...(raw.apiVersion !== undefined ? { apiVersion: raw.apiVersion } : {}),
      ...(raw.deploymentMode !== undefined ? { deploymentMode: raw.deploymentMode } : {}),
      // In server mode, authRef and pat are ignored; in loopback mode, authRef is kept if present
      ...(isLoopback && raw.authRef !== undefined ? { authRef: raw.authRef } : {}),
    });

    const lower = validated.name.toLowerCase();
    if (seenNames.has(lower)) {
      throw new Error(`Duplicate connection name (case-insensitive): "${validated.name}"`);
    }
    seenNames.add(lower);
    connections.push(validated);

    if (isLoopback && typeof raw.pat === 'string' && raw.pat.trim().length > 0) {
      loopbackPats.set(lower, raw.pat);
    }
  }

  const toolPolicy: ToolSelectionPolicy = options.toolPolicy ?? { mode: 'all' };

  return {
    host,
    isLoopback,
    port,
    endpointPath,
    maxBodyBytes,
    auth: {
      type: 'bearer',
      tokens,
      allowedOrigins,
    },
    connections,
    loopbackPats,
    session: {
      ttlMs,
      maxSessions,
    },
    toolPolicy,
    logger: options.logger,
    fetch: options.fetch,
    now: options.now ?? (() => Date.now()),
  };
}
