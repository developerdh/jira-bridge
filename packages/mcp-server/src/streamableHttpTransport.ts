import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { createJiraCore, type JiraCore } from '@jira-bridge/core';
import { evaluateOriginAndCors, verifyAuthorizationHeader } from './auth.js';
import { validateAndNormalizeServerOptions, type McpServerOptions } from './config.js';
import { createMcpConfigStore } from './configStore.js';
import {
  DEFAULT_PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
  createMcpHandler,
} from './mcpHandler.js';
import { createInMemorySessionStore, type InMemorySessionStore } from './session.js';
import type { ServerAddress, TransportAdapter } from './transport.js';

function getSingleHeader(req: IncomingMessage, name: string): string | undefined {
  const raw = req.headers[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0];
  return typeof raw === 'string' ? raw : undefined;
}

class PayloadTooLargeError extends Error {
  constructor() {
    super('Request body exceeds maximum allowed size');
    this.name = 'PayloadTooLargeError';
  }
}

async function readBodyWithLimit(req: IncomingMessage, maxBytes: number): Promise<string> {
  const contentLengthHeader = getSingleHeader(req, 'content-length');
  if (contentLengthHeader !== undefined) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new PayloadTooLargeError();
    }
  }

  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        settled = true;
        req.pause();
        reject(new PayloadTooLargeError());
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': String(Buffer.byteLength(payload, 'utf8')),
    ...extraHeaders,
  });
  res.end(payload);
}

function sendEmpty(
  res: ServerResponse,
  status: number,
  extraHeaders: Record<string, string> = {},
): void {
  res.writeHead(status, extraHeaders);
  res.end();
}

export interface StreamableHttpServer extends TransportAdapter {
  readonly sessionStore: InMemorySessionStore;
  readonly core: JiraCore;
}

export function createStreamableHttpServer(options: McpServerOptions): StreamableHttpServer {
  const config = validateAndNormalizeServerOptions(options);
  const configStore = createMcpConfigStore(config.connections);
  const core = createJiraCore({
    config: configStore,
    logger: config.logger,
    fetch: config.fetch,
    now: config.now,
    attachments: {
      disallowLocalFilePaths: !config.isLoopback,
    },
  });
  const sessionStore = createInMemorySessionStore({
    ttlMs: config.session.ttlMs,
    maxSessions: config.session.maxSessions,
    now: config.now,
  });
  const mcpHandler = createMcpHandler({ config, core, sessionStore });

  let server: Server | undefined;
  let boundAddress: ServerAddress | undefined;

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const reqUrl = new URL(req.url ?? '/', 'http://localhost');
    if (reqUrl.pathname !== config.endpointPath) {
      sendJson(res, 404, { error: 'Not Found' });
      return;
    }

    const originHeader = getSingleHeader(req, 'origin');
    const originCheck = evaluateOriginAndCors(originHeader, {
      isLoopback: config.isLoopback,
      allowedOrigins: config.auth.allowedOrigins,
    });
    if (!originCheck.allowed) {
      sendJson(res, 403, { error: 'Origin not allowed' });
      return;
    }

    const corsHeaders = originCheck.corsHeaders;
    const method = (req.method ?? 'GET').toUpperCase();

    // CORS preflight OPTIONS
    if (method === 'OPTIONS') {
      sendEmpty(res, 204, {
        Allow: 'POST, DELETE, OPTIONS',
        ...corsHeaders,
      });
      return;
    }

    // GET is fixed 405 Method Not Allowed (no SSE push stream in v1)
    if (method === 'GET' || (method !== 'POST' && method !== 'DELETE')) {
      sendEmpty(res, 405, {
        Allow: 'POST, DELETE, OPTIONS',
        ...corsHeaders,
      });
      return;
    }

    // Transport-layer Authorization check (C-09, C-12)
    const authHeader = getSingleHeader(req, 'authorization');
    const authCheck = verifyAuthorizationHeader(authHeader, {
      isLoopback: config.isLoopback,
      tokens: config.auth.tokens,
    });
    if (!authCheck.ok) {
      sendJson(
        res,
        401,
        { error: 'Unauthorized' },
        { 'WWW-Authenticate': 'Bearer', ...corsHeaders },
      );
      return;
    }

    // Protocol version header validation
    const rawProtoVersion = getSingleHeader(req, 'mcp-protocol-version');
    const protocolVersion = rawProtoVersion ?? DEFAULT_PROTOCOL_VERSION;
    if (rawProtoVersion !== undefined && !SUPPORTED_PROTOCOL_VERSIONS.has(rawProtoVersion)) {
      sendJson(
        res,
        400,
        {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32600,
            message: `Unsupported MCP-Protocol-Version: ${rawProtoVersion}`,
          },
        },
        corsHeaders,
      );
      return;
    }

    const sessionId = getSingleHeader(req, 'mcp-session-id');

    // DELETE terminates session (exempt from X-Jira-PAT)
    if (method === 'DELETE') {
      if (!sessionId) {
        sendJson(
          res,
          400,
          {
            jsonrpc: '2.0',
            id: null,
            error: { code: -32600, message: 'Missing Mcp-Session-Id header' },
          },
          corsHeaders,
        );
        return;
      }
      const existing = await sessionStore.get(sessionId);
      if (!existing) {
        sendJson(
          res,
          404,
          {
            jsonrpc: '2.0',
            id: null,
            error: { code: -32001, message: 'MCP session not found or expired' },
          },
          corsHeaders,
        );
        return;
      }
      await sessionStore.delete(sessionId);
      sendEmpty(res, 204, corsHeaders);
      return;
    }

    // POST
    const contentType = getSingleHeader(req, 'content-type') ?? '';
    if (!/^application\/json(\s*;|$)/i.test(contentType.trim())) {
      sendJson(
        res,
        415,
        { error: 'Unsupported Media Type: Content-Type must be application/json' },
        corsHeaders,
      );
      return;
    }

    const accept = (getSingleHeader(req, 'accept') ?? '').toLowerCase();
    if (!accept.includes('application/json') || !accept.includes('text/event-stream')) {
      sendJson(
        res,
        406,
        { error: 'Not Acceptable: Accept header must include application/json and text/event-stream' },
        corsHeaders,
      );
      return;
    }

    let rawBody: string;
    try {
      rawBody = await readBodyWithLimit(req, config.maxBodyBytes);
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        sendJson(res, 413, { error: 'Payload Too Large' }, corsHeaders);
        return;
      }
      sendJson(res, 400, { error: 'Failed to read request body' }, corsHeaders);
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      sendJson(
        res,
        400,
        {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error: invalid JSON' },
        },
        corsHeaders,
      );
      return;
    }

    if (Array.isArray(parsed)) {
      sendJson(
        res,
        400,
        {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Invalid Request: JSON-RPC batch arrays are not supported' },
        },
        corsHeaders,
      );
      return;
    }

    const jiraPatHeader = getSingleHeader(req, 'x-jira-pat');
    const jiraConnectionHeader = getSingleHeader(req, 'x-jira-connection');

    const result = await mcpHandler.handlePost({
      message: parsed,
      sessionId,
      protocolVersion,
      jiraPatHeader,
      jiraConnectionHeader,
    });

    const responseHeaders: Record<string, string> = {
      ...corsHeaders,
      ...(result.headers ?? {}),
    };

    if (result.body === undefined) {
      sendEmpty(res, result.status, responseHeaders);
      return;
    }

    sendJson(res, result.status, result.body, responseHeaders);
  }

  return {
    sessionStore,
    core,

    async start(): Promise<void> {
      if (server) return;
      server = createServer((req, res) => {
        void handleRequest(req, res).catch(() => {
          if (!res.headersSent) {
            sendJson(res, 500, { error: 'Internal Server Error' });
          }
        });
      });

      await new Promise<void>((resolve, reject) => {
        const onError = (err: Error) => {
          server?.off('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          server?.off('error', onError);
          const addr = server?.address();
          if (addr && typeof addr === 'object') {
            boundAddress = { host: config.host, port: addr.port };
          }
          resolve();
        };
        server!.once('error', onError);
        server!.once('listening', onListening);
        server!.listen(config.port, config.host);
      });
    },

    async stop(): Promise<void> {
      if (!server) return;
      const toClose = server;
      server = undefined;
      boundAddress = undefined;
      await new Promise<void>((resolve, reject) => {
        toClose.close((err) => (err ? reject(err) : resolve()));
      });
    },

    getAddress(): ServerAddress | undefined {
      return boundAddress ? { ...boundAddress } : undefined;
    },
  };
}
