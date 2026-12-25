import type {
  CoreContext,
  JiraCore,
  JiraCredential,
  ToolDefinition,
  ToolResult,
} from '@jira-bridge/core';
import type { NormalizedMcpServerConfig } from './config.js';
import { SessionCapacityError, type SessionStore } from './session.js';

export const MCP_SERVER_NAME = '@jira-bridge/mcp-server';
export const MCP_SERVER_VERSION = '0.1.0';
export const DEFAULT_PROTOCOL_VERSION = '2025-03-26';
export const LATEST_PROTOCOL_VERSION = '2025-06-18';
export const SUPPORTED_PROTOCOL_VERSIONS = new Set<string>([
  LATEST_PROTOCOL_VERSION,
  DEFAULT_PROTOCOL_VERSION,
]);

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: unknown;
}

export interface McpToolContentBlock {
  type: 'text';
  text: string;
}

export interface McpToolCallResult {
  content: McpToolContentBlock[];
  isError?: boolean;
}

export function formatToolResultForMcp(result: ToolResult): McpToolCallResult {
  if (!result.ok) {
    return {
      content: [{ type: 'text', text: JSON.stringify(result.error) }],
      isError: true,
    };
  }
  if (result.value === undefined) {
    return {
      content: [{ type: 'text', text: '' }],
    };
  }
  return {
    content: [{ type: 'text', text: JSON.stringify(result.value) }],
  };
}

export interface HandleJsonRpcInput {
  message: unknown;
  sessionId?: string;
  protocolVersion: string;
  jiraPatHeader?: string;
  jiraConnectionHeader?: string;
}

export interface HandleJsonRpcOutput {
  status: number;
  headers?: Record<string, string>;
  body?: unknown;
}

function jsonRpcError(
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown,
): Record<string, unknown> {
  return {
    jsonrpc: '2.0',
    id,
    error: {
      code,
      message,
      ...(data !== undefined ? { data } : {}),
    },
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function createMcpHandler(deps: {
  config: NormalizedMcpServerConfig;
  core: JiraCore;
  sessionStore: SessionStore;
}) {
  const { config, core, sessionStore } = deps;
  const selectedTools: ToolDefinition[] = core.tools.select(config.toolPolicy);
  const selectedToolMap = new Map<string, ToolDefinition>(
    selectedTools.map((t) => [t.name, t]),
  );

  function findConnection(name?: string) {
    if (config.connections.length === 0) return undefined;
    if (name === undefined || name.trim().length === 0) {
      return config.connections[0];
    }
    const lower = name.trim().toLowerCase();
    return config.connections.find((c) => c.name.toLowerCase() === lower);
  }

  return {
    async handlePost(input: HandleJsonRpcInput): Promise<HandleJsonRpcOutput> {
      const msg = input.message;
      if (!isPlainObject(msg) || msg.jsonrpc !== '2.0') {
        return {
          status: 400,
          body: jsonRpcError(null, -32600, 'Invalid JSON-RPC 2.0 message'),
        };
      }

      const rpc = msg as unknown as JsonRpcRequest;
      const hasId = 'id' in rpc && rpc.id !== undefined;
      const id = hasId ? (rpc.id as string | number | null) : null;

      // Client-sent JSON-RPC response (no method, has result or error) -> 202 Accepted
      if (typeof rpc.method !== 'string') {
        if ('result' in rpc || 'error' in rpc) {
          if (!input.sessionId) {
            return {
              status: 400,
              body: jsonRpcError(null, -32600, 'Missing Mcp-Session-Id header'),
            };
          }
          const session = await sessionStore.get(input.sessionId);
          if (!session) {
            return {
              status: 404,
              body: jsonRpcError(null, -32001, 'MCP session not found or expired'),
            };
          }
          return { status: 202 };
        }
        return {
          status: 400,
          body: jsonRpcError(id, -32600, 'Invalid JSON-RPC request: missing method'),
        };
      }

      // 1. initialize (creates session, no prior Mcp-Session-Id required)
      if (rpc.method === 'initialize') {
        const requestedConnName = input.jiraConnectionHeader;
        const conn = findConnection(requestedConnName);
        if (!conn) {
          return {
            status: 400,
            body: jsonRpcError(
              id,
              -32602,
              requestedConnName
                ? `Unknown Jira connection "${requestedConnName}"`
                : 'No Jira connections configured on server',
              { code: 'validation' },
            ),
          };
        }

        if (!config.isLoopback) {
          const pat = input.jiraPatHeader?.trim();
          if (!pat) {
            return {
              status: 400,
              body: jsonRpcError(
                id,
                -32602,
                'X-Jira-PAT header is required for initialize in server mode',
                { code: 'validation' },
              ),
            };
          }
        }

        const paramsObj = isPlainObject(rpc.params) ? rpc.params : undefined;
        const clientProto =
          typeof paramsObj?.protocolVersion === 'string' &&
          SUPPORTED_PROTOCOL_VERSIONS.has(paramsObj.protocolVersion)
            ? paramsObj.protocolVersion
            : LATEST_PROTOCOL_VERSION;

        let session;
        try {
          session = await sessionStore.create({
            protocolVersion: clientProto,
            connectionName: conn.name,
            baseUrl: conn.baseUrl,
          });
        } catch (err) {
          if (err instanceof SessionCapacityError) {
            return {
              status: 503,
              body: jsonRpcError(id, -32000, err.message),
            };
          }
          throw err;
        }

        return {
          status: 200,
          headers: {
            'Mcp-Session-Id': session.id,
          },
          body: {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: clientProto,
              capabilities: {
                tools: {},
              },
              serverInfo: {
                name: MCP_SERVER_NAME,
                version: MCP_SERVER_VERSION,
              },
            },
          },
        };
      }

      // 2. All non-initialize messages MUST carry a valid Mcp-Session-Id
      if (!input.sessionId) {
        return {
          status: 400,
          body: jsonRpcError(id, -32600, 'Missing Mcp-Session-Id header'),
        };
      }

      const session = await sessionStore.get(input.sessionId);
      if (!session) {
        return {
          status: 404,
          body: jsonRpcError(id, -32001, 'MCP session not found or expired'),
        };
      }

      // Notifications (no id) -> 202 Accepted, exempt from X-Jira-PAT
      if (!hasId) {
        return { status: 202 };
      }

      // ping -> exempt from X-Jira-PAT
      if (rpc.method === 'ping') {
        return {
          status: 200,
          body: { jsonrpc: '2.0', id, result: {} },
        };
      }

      // tools/list -> exempt from X-Jira-PAT
      if (rpc.method === 'tools/list') {
        return {
          status: 200,
          body: {
            jsonrpc: '2.0',
            id,
            result: {
              tools: selectedTools.map((t) => ({
                name: t.name,
                description: t.description,
                inputSchema: t.inputSchema,
              })),
            },
          },
        };
      }

      // tools/call -> requires X-Jira-PAT in non-loopback mode
      if (rpc.method === 'tools/call') {
        let credential: JiraCredential | undefined;

        if (!config.isLoopback) {
          const pat = input.jiraPatHeader?.trim();
          if (!pat) {
            return {
              status: 400,
              body: jsonRpcError(
                id,
                -32602,
                'X-Jira-PAT header is required for tools/call in server mode',
                { code: 'validation' },
              ),
            };
          }
          credential = {
            type: 'pat',
            token: pat,
            boundBaseUrl: session.baseUrl,
          };
        } else {
          // Loopback mode ignores client X-Jira-PAT and uses server-configured PAT
          const loopbackPat = config.loopbackPats.get(session.connectionName.toLowerCase());
          if (loopbackPat) {
            credential = {
              type: 'pat',
              token: loopbackPat,
              boundBaseUrl: session.baseUrl,
            };
          }
        }

        if (!isPlainObject(rpc.params) || typeof rpc.params.name !== 'string') {
          return {
            status: 200,
            body: jsonRpcError(id, -32602, 'Invalid params for tools/call: name is required'),
          };
        }

        const toolName = rpc.params.name;
        const tool = selectedToolMap.get(toolName);
        if (!tool) {
          return {
            status: 200,
            body: jsonRpcError(id, -32602, `Unknown or disabled tool "${toolName}"`),
          };
        }

        const toolArgs = rpc.params.arguments === undefined ? {} : rpc.params.arguments;
        const coreCtx: CoreContext = {
          connectionName: session.connectionName,
          ...(credential !== undefined ? { credential } : {}),
        };

        const toolResult = await tool.execute(toolArgs, coreCtx);
        return {
          status: 200,
          body: {
            jsonrpc: '2.0',
            id,
            result: formatToolResultForMcp(toolResult),
          },
        };
      }

      return {
        status: 200,
        body: jsonRpcError(id, -32601, `Method not found: ${rpc.method}`),
      };
    },
  };
}
