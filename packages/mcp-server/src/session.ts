import { randomUUID } from 'node:crypto';
import { normalizeBaseUrl } from '@jira-bridge/core';

export interface CreateSessionInput {
  protocolVersion: string;
  connectionName: string;
  baseUrl: string;
}

export interface McpSession {
  id: string;
  protocolVersion: string;
  connectionName: string;
  baseUrl: string;
  createdAt: number;
  lastActiveAt: number;
}

export interface SessionStore {
  get(id: string): Promise<McpSession | undefined>;
  create(input: CreateSessionInput): Promise<McpSession>;
  delete(id: string): Promise<void>;
}

export class SessionCapacityError extends Error {
  readonly maxSessions: number;

  constructor(maxSessions: number) {
    super(`Maximum active MCP sessions (${maxSessions}) reached`);
    this.name = 'SessionCapacityError';
    this.maxSessions = maxSessions;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface InMemorySessionStore extends SessionStore {
  pruneExpired(): number;
  size(): number;
}

export function createInMemorySessionStore(options: {
  ttlMs: number;
  maxSessions: number;
  now?: () => number;
}): InMemorySessionStore {
  const { ttlMs, maxSessions } = options;
  const now = options.now ?? (() => Date.now());
  const sessions = new Map<string, McpSession>();

  function isExpired(session: McpSession, currentTime: number): boolean {
    return currentTime - session.lastActiveAt >= ttlMs;
  }

  function pruneExpired(): number {
    const currentTime = now();
    let removed = 0;
    for (const [id, session] of sessions.entries()) {
      if (isExpired(session, currentTime)) {
        sessions.delete(id);
        removed++;
      }
    }
    return removed;
  }

  return {
    pruneExpired,
    size(): number {
      return sessions.size;
    },
    async get(id: string): Promise<McpSession | undefined> {
      const session = sessions.get(id);
      if (!session) return undefined;
      const currentTime = now();
      if (isExpired(session, currentTime)) {
        sessions.delete(id);
        return undefined;
      }
      session.lastActiveAt = currentTime;
      return { ...session };
    },
    async create(input: CreateSessionInput): Promise<McpSession> {
      pruneExpired();
      if (sessions.size >= maxSessions) {
        throw new SessionCapacityError(maxSessions);
      }
      const currentTime = now();
      const session: McpSession = {
        id: randomUUID(),
        protocolVersion: input.protocolVersion,
        connectionName: input.connectionName,
        baseUrl: normalizeBaseUrl(input.baseUrl),
        createdAt: currentTime,
        lastActiveAt: currentTime,
      };
      sessions.set(session.id, session);
      return { ...session };
    },
    async delete(id: string): Promise<void> {
      sessions.delete(id);
    },
  };
}
