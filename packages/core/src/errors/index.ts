import type { ErrorCode, JiraBridgeErrorShape, ToolResult } from '../dto/types.js';

export class JiraBridgeError extends Error implements JiraBridgeErrorShape {
  readonly code: ErrorCode;
  readonly detail?: unknown;

  constructor(code: ErrorCode, message: string, detail?: unknown) {
    super(message);
    this.name = 'JiraBridgeError';
    this.code = code;
    if (detail !== undefined) {
      this.detail = detail;
    }
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function sanitizeSecret(text: string, secret?: string): string {
  let out = text.replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]');
  if (secret && secret.length > 0) {
    out = out.split(secret).join('[REDACTED]');
  }
  return out;
}

export function toJiraBridgeError(err: unknown, secret?: string): JiraBridgeError {
  if (err instanceof JiraBridgeError) {
    return err;
  }
  const rawMessage = err instanceof Error ? err.message : String(err);
  const safeCause = sanitizeSecret(rawMessage, secret);
  return new JiraBridgeError('internal', 'An unexpected internal error occurred', {
    cause: safeCause,
  });
}

export function toToolResultError(err: unknown, secret?: string): ToolResult {
  const bridgeErr = toJiraBridgeError(err, secret);
  return {
    ok: false,
    error: {
      code: bridgeErr.code,
      message: bridgeErr.message,
      ...(bridgeErr.detail !== undefined ? { detail: bridgeErr.detail } : {}),
    },
  };
}
