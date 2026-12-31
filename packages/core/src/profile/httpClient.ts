import type { FetchLike } from '../dto/types.js';
import { JiraBridgeError, sanitizeSecret } from '../errors/index.js';

export interface HttpRequestOptions {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  /** Raw BodyInit (e.g. FormData for multipart uploads); skips JSON Content-Type header. */
  rawBody?: BodyInit;
  timeoutMs: number;
  expectNoContent?: boolean;
  secretToRedact?: string;
  fetchImpl?: FetchLike;
}

const LOGIN_REDIRECT_HINTS = [/login/i, /sso/i, /saml/i, /cas/i, /oauth/i, /auth/i, /signin/i];

function isLoginRedirect(status: number, location: string | null): boolean {
  if (location && LOGIN_REDIRECT_HINTS.some((re) => re.test(location))) {
    return true;
  }
  return status === 302 || status === 303 || status === 307 || status === 308;
}

function looksLikeHtml(contentType: string, text: string): boolean {
  if (/text\/html/i.test(contentType)) return true;
  const trimmed = text.trimStart();
  return /^<!doctype\s+html/i.test(trimmed) || /^<html[\s>]/i.test(trimmed) || trimmed.startsWith('<');
}

function tryParseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

export async function jiraHttpRequest<T>(options: HttpRequestOptions): Promise<T> {
  const fetchFn: FetchLike = options.fetchImpl ?? globalThis.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.headers,
  };
  let requestBody: BodyInit | undefined;
  if (options.rawBody !== undefined) {
    requestBody = options.rawBody;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    requestBody = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetchFn(options.url, {
      method: options.method,
      headers,
      body: requestBody,
      redirect: 'manual',
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof JiraBridgeError) {
      throw err;
    }
    const rawReason = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    const isAbort =
      (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) ||
      controller.signal.aborted;
    const isNetworkLike =
      isAbort ||
      err instanceof TypeError ||
      /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|EAI_AGAIN|fetch failed|network|socket/i.test(
        rawReason,
      );
    if (isNetworkLike) {
      throw new JiraBridgeError(
        'network',
        isAbort
          ? `Jira request timed out after ${options.timeoutMs}ms`
          : 'Network error while communicating with Jira',
        { reason: sanitizeSecret(rawReason, options.secretToRedact) },
      );
    }
    throw new JiraBridgeError('internal', 'Unexpected error during Jira request', {
      reason: sanitizeSecret(rawReason, options.secretToRedact),
    });
  } finally {
    clearTimeout(timer);
  }

  const status = response.status;
  const contentType = response.headers.get('content-type') ?? '';

  // 3xx redirect protection (redirect: 'manual' prevents automatic cross-origin redirect)
  if (status >= 300 && status < 400) {
    const location = response.headers.get('location');
    const safeLocation = location ? sanitizeSecret(location, options.secretToRedact) : undefined;
    if (isLoginRedirect(status, location)) {
      throw new JiraBridgeError(
        'unauthorized',
        'Jira redirected the request (possible SSO or session redirect); automatic redirect is disabled',
        { status, ...(safeLocation ? { location: safeLocation } : {}) },
      );
    }
    throw new JiraBridgeError(
      'network',
      `Jira returned unexpected redirect status ${status}; automatic redirect is disabled`,
      { status, ...(safeLocation ? { location: safeLocation } : {}) },
    );
  }

  if (status === 401) {
    throw new JiraBridgeError('unauthorized', 'Jira authentication failed (401)');
  }

  if (status === 403) {
    throw new JiraBridgeError('forbidden', 'Insufficient Jira permissions (403)');
  }

  if (status === 404) {
    throw new JiraBridgeError('not-found', 'Requested Jira resource was not found (404)');
  }

  if (status === 413) {
    throw new JiraBridgeError(
      'validation',
      'Jira rejected the request because the payload or attachment is too large (413)',
      { status },
    );
  }

  if (status === 429) {
    const retryAfter = response.headers.get('retry-after') ?? undefined;
    throw new JiraBridgeError(
      'rate-limited',
      'Jira rate limit exceeded (429)',
      retryAfter ? { status, retryAfter } : { status },
    );
  }

  if (status >= 500 && status < 600) {
    throw new JiraBridgeError('server-error', `Jira server error (${status})`, { status });
  }

  if (status === 400 || status === 422) {
    let rawText = '';
    try {
      rawText = await response.text();
    } catch {
      rawText = '';
    }
    const parsed = rawText ? tryParseJson(rawText) : { ok: false as const };
    const jiraErrors = parsed.ok
      ? parsed.value
      : rawText
        ? sanitizeSecret(rawText.slice(0, 1000), options.secretToRedact)
        : undefined;
    throw new JiraBridgeError(
      'validation',
      `Jira rejected the request (${status})`,
      {
        status,
        ...(jiraErrors !== undefined ? { jiraErrors } : {}),
      },
    );
  }

  if (status >= 400) {
    throw new JiraBridgeError('server-error', `Unexpected Jira HTTP error (${status})`, {
      status,
    });
  }

  // 2xx
  if (status === 204 || options.expectNoContent) {
    return undefined as T;
  }

  const text = await response.text();
  if (!text.trim()) {
    throw new JiraBridgeError('server-error', 'Jira returned an empty response body', {
      status,
      contentType,
    });
  }

  if (looksLikeHtml(contentType, text)) {
    throw new JiraBridgeError(
      'unauthorized',
      'Jira returned an HTML page instead of JSON (possible SSO login page)',
      { status, contentType },
    );
  }

  const parsed = tryParseJson(text);
  if (!parsed.ok) {
    throw new JiraBridgeError('server-error', 'Jira returned a non-JSON response', {
      status,
      contentType,
    });
  }

  return parsed.value as T;
}
