import type {
  CoreContext,
  CorePorts,
  JiraConnectionConfig,
  JiraCredential,
  Logger,
} from '../dto/types.js';
import { JiraBridgeError } from '../errors/index.js';

export const CONNECTION_NAME_REGEX = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;
export const BASE_URL_REGEX = /^https?:\/\/.+/;
export const DEFAULT_TIMEOUT_MS = 30000;
export const MIN_TIMEOUT_MS = 1000;
export const MAX_TIMEOUT_MS = 120000;

export const noopLogger: Logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
};

export function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, '');
}

export function validateConnectionConfig(conn: JiraConnectionConfig): JiraConnectionConfig {
  if (!conn || typeof conn !== 'object') {
    throw new JiraBridgeError('validation', 'Jira connection configuration is required');
  }
  if (typeof conn.name !== 'string' || !CONNECTION_NAME_REGEX.test(conn.name)) {
    throw new JiraBridgeError(
      'validation',
      'Invalid Jira connection name; must match ^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$',
    );
  }
  if (typeof conn.baseUrl !== 'string' || !BASE_URL_REGEX.test(conn.baseUrl)) {
    throw new JiraBridgeError(
      'validation',
      'Invalid Jira connection baseUrl; must start with http:// or https://',
    );
  }
  const timeoutMs = conn.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (
    typeof timeoutMs !== 'number' ||
    !Number.isFinite(timeoutMs) ||
    timeoutMs < MIN_TIMEOUT_MS ||
    timeoutMs > MAX_TIMEOUT_MS
  ) {
    throw new JiraBridgeError(
      'validation',
      `Invalid connection timeoutMs; must be between ${MIN_TIMEOUT_MS} and ${MAX_TIMEOUT_MS}`,
    );
  }
  return {
    ...conn,
    baseUrl: normalizeBaseUrl(conn.baseUrl),
    timeoutMs,
  };
}

export function assertSupportedProfile(conn: JiraConnectionConfig): void {
  const unsupportedDeployment =
    conn.deploymentMode !== undefined && conn.deploymentMode !== 'dc';
  const unsupportedApiVersion =
    conn.apiVersion !== undefined && conn.apiVersion !== 'dc-v8.21';

  if (unsupportedDeployment || unsupportedApiVersion) {
    throw new JiraBridgeError(
      'capability_unavailable',
      `Jira API profile is not implemented (deploymentMode=${conn.deploymentMode ?? 'dc'}, apiVersion=${conn.apiVersion ?? 'dc-v8.21'})`,
      {
        deploymentMode: conn.deploymentMode,
        apiVersion: conn.apiVersion,
      },
    );
  }
}

export interface ResolvedExecutionContext {
  connection: JiraConnectionConfig;
  credential: JiraCredential;
  logger: Logger;
}

async function lookupConnectionByName(
  ports: CorePorts,
  name: string,
): Promise<JiraConnectionConfig | undefined> {
  if (!ports.config) return undefined;
  const direct = await ports.config.getConnection(name);
  if (direct) return direct;
  const all = await ports.config.listConnections();
  const lower = name.toLowerCase();
  return all.find((c) => c.name.toLowerCase() === lower);
}

export async function resolveExecutionContext(
  ports: CorePorts,
  ctx?: CoreContext,
  toolConnectionName?: string,
): Promise<ResolvedExecutionContext> {
  const logger = ports.logger ?? noopLogger;
  const requestedName = toolConnectionName ?? ctx?.connectionName;

  let rawConnection: JiraConnectionConfig | undefined;

  if (requestedName !== undefined) {
    if (
      ctx?.connection &&
      ctx.connection.name.toLowerCase() === requestedName.toLowerCase()
    ) {
      rawConnection = ctx.connection;
    } else if (ports.config) {
      rawConnection = await lookupConnectionByName(ports, requestedName);
      if (!rawConnection) {
        throw new JiraBridgeError(
          'validation',
          `Unknown Jira connection "${requestedName}"`,
        );
      }
    } else if (ctx?.connection) {
      throw new JiraBridgeError(
        'validation',
        `Requested connection "${requestedName}" does not match provided direct connection`,
      );
    } else {
      throw new JiraBridgeError(
        'capability_unavailable',
        'No Jira ConfigStore or direct connection is available',
      );
    }
  } else if (ctx?.connection) {
    rawConnection = ctx.connection;
  } else if (ports.config) {
    const defaultName = await ports.config.getDefaultConnectionName();
    if (!defaultName) {
      throw new JiraBridgeError(
        'capability_unavailable',
        'No default Jira connection is configured',
      );
    }
    rawConnection = await lookupConnectionByName(ports, defaultName);
    if (!rawConnection) {
      throw new JiraBridgeError(
        'validation',
        `Default Jira connection "${defaultName}" was not found`,
      );
    }
  } else {
    throw new JiraBridgeError(
      'capability_unavailable',
      'No Jira connection configuration is available',
    );
  }

  const connection = validateConnectionConfig(rawConnection);

  // Check profile availability before requesting credentials or sending HTTP (Task 2.3)
  assertSupportedProfile(connection);

  let credential: JiraCredential | undefined;
  if (ctx?.credential) {
    credential = ctx.credential;
  } else if (ports.credentials) {
    credential = await ports.credentials.resolve(connection.name, ctx?.requestScope);
  }

  if (!credential || credential.type !== 'pat' || !credential.token) {
    throw new JiraBridgeError(
      'capability_unavailable',
      'Jira credentials are unavailable',
    );
  }

  if (credential.boundBaseUrl !== undefined) {
    const normalizedBound = normalizeBaseUrl(credential.boundBaseUrl);
    if (normalizedBound !== connection.baseUrl) {
      throw new JiraBridgeError(
        'validation',
        'Credential boundBaseUrl does not match selected Jira connection baseUrl',
        {
          expectedBaseUrl: normalizedBound,
          selectedBaseUrl: connection.baseUrl,
        },
      );
    }
  }

  return { connection, credential, logger };
}
