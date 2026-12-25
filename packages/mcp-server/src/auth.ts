import { createHash, timingSafeEqual } from 'node:crypto';
import type { AuthTokenEntry } from './config.js';

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

export function constantTimeTokenMatch(
  candidate: string,
  tokens: AuthTokenEntry[],
): AuthTokenEntry | undefined {
  const candidateDigest = sha256(candidate);
  let matched: AuthTokenEntry | undefined;
  for (const entry of tokens) {
    const entryDigest = sha256(entry.token);
    if (timingSafeEqual(candidateDigest, entryDigest) && candidate === entry.token) {
      matched = entry;
    }
  }
  return matched;
}

export function verifyAuthorizationHeader(
  authHeader: string | undefined,
  options: { isLoopback: boolean; tokens: AuthTokenEntry[] },
): { ok: true; matched?: AuthTokenEntry } | { ok: false } {
  if (authHeader === undefined) {
    return options.isLoopback ? { ok: true } : { ok: false };
  }

  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    return { ok: false };
  }

  if (options.tokens.length === 0) {
    return { ok: false };
  }

  const matched = constantTimeTokenMatch(match[1], options.tokens);
  if (!matched) {
    return { ok: false };
  }

  return { ok: true, matched };
}

export const CORS_ALLOW_METHODS = 'POST, DELETE, OPTIONS';
export const CORS_ALLOW_HEADERS =
  'Content-Type, Accept, Authorization, Mcp-Session-Id, MCP-Protocol-Version, X-Jira-PAT, X-Jira-Connection';
export const CORS_EXPOSE_HEADERS = 'Mcp-Session-Id';

export interface OriginCorsResult {
  allowed: boolean;
  corsHeaders: Record<string, string>;
}

export function evaluateOriginAndCors(
  originHeader: string | undefined,
  options: { isLoopback: boolean; allowedOrigins: string[] },
): OriginCorsResult {
  if (options.isLoopback) {
    return { allowed: true, corsHeaders: {} };
  }

  if (originHeader === undefined) {
    return { allowed: true, corsHeaders: {} };
  }

  const isAllowed = options.allowedOrigins.includes(originHeader);
  if (!isAllowed) {
    return { allowed: false, corsHeaders: {} };
  }

  return {
    allowed: true,
    corsHeaders: {
      'Access-Control-Allow-Origin': originHeader,
      'Access-Control-Allow-Methods': CORS_ALLOW_METHODS,
      'Access-Control-Allow-Headers': CORS_ALLOW_HEADERS,
      'Access-Control-Expose-Headers': CORS_EXPOSE_HEADERS,
      Vary: 'Origin',
    },
  };
}
