export interface RedactOptions {
  knownSecrets?: readonly string[];
}

const PEM_PRIVATE_KEY_RE =
  /-----BEGIN (?:(?:RSA|EC|OPENSSH|DSA|PGP|ENCRYPTED) )?PRIVATE KEY-----[\s\S]{16,16384}?-----END (?:(?:RSA|EC|OPENSSH|DSA|PGP|ENCRYPTED) )?PRIVATE KEY-----/g;

const AUTH_HEADER_RE =
  /\b(Authorization\s*:\s*(?:Bearer|Basic|Token)\s+)([^\s'"`<>]+)/gi;

const JWT_RE =
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{10,}\b/g;

const URI_PASSWORD_RE =
  /\b((?:mysql|postgresql|postgres|mongodb(?:\+srv)?|redis|rediss|amqp|amqps|ftp|ftps|https?):\/\/[^/\s:@"'<>]+:)([^/\s@"'<>]+)(@)/gi;

const JDBC_PASSWORD_RE =
  /(\bjdbc:[^\s"'<>]*?[;?&](?:password|pwd)=)([^;&\s"'<>]+)/gi;

const PLATFORM_SECRET_RULES: ReadonlyArray<{ re: RegExp; tag: string }> = [
  { re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, tag: '[REDACTED:AWS_KEY]' },
  { re: /\bLTAI[0-9A-Za-z]{16,24}\b/g, tag: '[REDACTED:ALIYUN_KEY]' },
  {
    re: /\b(?:gh[pousr]_[A-Za-z0-9_]{30,}|github_pat_[A-Za-z0-9_]{22,})\b/g,
    tag: '[REDACTED:GITHUB_TOKEN]',
  },
  { re: /\bglpat-[A-Za-z0-9_-]{20,}\b/g, tag: '[REDACTED:GITLAB_TOKEN]' },
  {
    re: /\bsk-(?:proj-|ant-api\d+-)?[A-Za-z0-9_-]{20,}\b/g,
    tag: '[REDACTED:API_KEY]',
  },
  { re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, tag: '[REDACTED:TOKEN]' },
];

// High-confidence EN/ZH key-value secrets (excludes generic "key" or slash pairs to avoid false positives)
const KV_SECRET_RE =
  /((?:\b(?:password|passwd|pwd|client_secret|app_secret|api_key|apikey|access_key|access_secret|private_key|secret_key|secret)\b|(?:密码|口令|密钥|秘钥))\s*[:：=]\s*)(?:(["'])([^"'\r\n]{1,256})\2|([\x21-\x7E]{2,256}))/gi;

// Stricter token key-value rule: requires ASCII value length >= 8
const KV_TOKEN_RE =
  /((?:\b(?:access_token|refresh_token|auth_token|api_token|token)\b|令牌)\s*[:：=]\s*)(?:(["'])([^"'\r\n]{8,256})\2|([\x21-\x7E]{8,256}))/gi;

const TRAILING_PUNCT_RE = /([,;)\]}'\"`>!?。；，、）]+)$/;

const PLACEHOLDER_LITERALS = new Set([
  'null',
  'undefined',
  'none',
  'nil',
  'n/a',
  'na',
  'empty',
  'true',
  'false',
  'yes',
  'no',
  'xxx',
  'xxxx',
  'xxxxx',
  'placeholder',
  'changeme',
  'your_password',
  'your_token',
  'your_api_key',
  'your_secret',
  '无',
  '空',
  '未设置',
  '见附件',
  '略',
  '待补充',
  '暂无',
]);

function isPlaceholderValue(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('[REDACTED:')) return true;
  if (/^\*{2,}$/.test(trimmed) || /^\.{3,}$/.test(trimmed) || /^x{3,}$/i.test(trimmed)) {
    return true;
  }
  if (
    /^\$\{[^}]+\}$/.test(trimmed) ||
    /^\{\{[^}]+\}\}$/.test(trimmed) ||
    /^<[^>]+>$/.test(trimmed) ||
    /^%[A-Z0-9_]+%$/i.test(trimmed) ||
    /^\$[A-Z_][A-Z0-9_]*$/.test(trimmed)
  ) {
    return true;
  }
  return PLACEHOLDER_LITERALS.has(trimmed.toLowerCase());
}

function replaceKnownSecrets(text: string, knownSecrets?: readonly string[]): string {
  if (!knownSecrets || knownSecrets.length === 0) return text;
  let out = text;
  for (const secret of knownSecrets) {
    if (typeof secret === 'string' && secret.length >= 6) {
      out = out.split(secret).join('[REDACTED:JIRA_PAT]');
    }
  }
  return out;
}

function redactKeyValueMatch(
  full: string,
  prefix: string,
  quote: string | undefined,
  quotedVal: string | undefined,
  bareVal: string | undefined,
  tag: string,
  minLen: number,
): string {
  if (quote && quotedVal !== undefined) {
    if (quotedVal.trim().length < minLen || isPlaceholderValue(quotedVal)) {
      return full;
    }
    return `${prefix}${quote}${tag}${quote}`;
  }
  if (bareVal !== undefined) {
    if (isPlaceholderValue(bareVal)) {
      return full;
    }
    const trailingMatch = bareVal.match(TRAILING_PUNCT_RE);
    const trailing = trailingMatch ? trailingMatch[1] : '';
    const coreVal = trailing ? bareVal.slice(0, bareVal.length - trailing.length) : bareVal;
    if (coreVal.length < minLen || isPlaceholderValue(coreVal)) {
      return full;
    }
    return `${prefix}${tag}${trailing}`;
  }
  return full;
}

/**
 * Redacts high-confidence sensitive credentials/secrets from free-form text
 * intended for LLM / MCP tool outputs while minimizing false positives.
 */
export function redactSensitiveText(text: string, options?: RedactOptions): string {
  if (!text || typeof text !== 'string') return text;

  let out = replaceKnownSecrets(text, options?.knownSecrets);

  out = out.replace(PEM_PRIVATE_KEY_RE, '[REDACTED:PRIVATE_KEY]');
  out = out.replace(AUTH_HEADER_RE, '$1[REDACTED:TOKEN]');
  out = out.replace(JWT_RE, '[REDACTED:JWT]');
  out = out.replace(URI_PASSWORD_RE, '$1[REDACTED:PASSWORD]$3');
  out = out.replace(JDBC_PASSWORD_RE, '$1[REDACTED:PASSWORD]');

  for (const rule of PLATFORM_SECRET_RULES) {
    out = out.replace(rule.re, rule.tag);
  }

  out = out.replace(
    KV_SECRET_RE,
    (
      full: string,
      prefix: string,
      quote: string | undefined,
      quotedVal: string | undefined,
      bareVal: string | undefined,
    ) => {
      const isPwd = /password|passwd|pwd|密码|口令/i.test(prefix);
      return redactKeyValueMatch(
        full,
        prefix,
        quote,
        quotedVal,
        bareVal,
        isPwd ? '[REDACTED:PASSWORD]' : '[REDACTED:SECRET]',
        2,
      );
    },
  );

  out = out.replace(
    KV_TOKEN_RE,
    (
      full: string,
      prefix: string,
      quote: string | undefined,
      quotedVal: string | undefined,
      bareVal: string | undefined,
    ) => redactKeyValueMatch(full, prefix, quote, quotedVal, bareVal, '[REDACTED:TOKEN]', 8),
  );

  return out;
}

function redactUrlOnly(url: string, options?: RedactOptions): string {
  let out = replaceKnownSecrets(url, options?.knownSecrets);
  out = out.replace(URI_PASSWORD_RE, '$1[REDACTED:PASSWORD]$3');
  return out;
}

const SKIP_METADATA_KEYS = new Set([
  'id',
  'key',
  'created',
  'updated',
  'statusCategory',
  'statusCategoryKey',
  'mimeType',
  'schemaType',
  'schemaItems',
  'schemaSystem',
  'descriptionFormat',
  'bodyFormat',
  'projectKey',
  'issueTypeId',
  'transitionId',
  'direction',
]);

/**
 * Recursively redacts sensitive text inside structured tool output DTOs,
 * skipping immutable metadata fields and preserving normal attachment URLs.
 */
export function redactToolValue<T>(value: T, options?: RedactOptions): T {
  if (typeof value === 'string') {
    return redactSensitiveText(value, options) as unknown as T;
  }
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactToolValue(item, options)) as unknown as T;
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SKIP_METADATA_KEYS.has(k)) {
      out[k] = v;
    } else if (k === 'content' && typeof v === 'string') {
      out[k] = redactUrlOnly(v, options);
    } else {
      out[k] = redactToolValue(v, options);
    }
  }
  return out as T;
}
