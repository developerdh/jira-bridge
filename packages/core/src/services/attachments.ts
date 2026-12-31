import { readFile, realpath, stat } from 'node:fs/promises';
import { basename, extname, sep } from 'node:path';
import type {
  Attachment,
  AttachmentInput,
  AttachmentSecurityOptions,
  PreparedAttachment,
} from '../dto/types.js';
import { JiraBridgeError } from '../errors/index.js';

export const MAX_ATTACHMENTS_PER_CALL = 10;
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024; // 20 MiB
export const MAX_ATTACHMENT_FILENAME_LENGTH = 255;
export const ATTACHMENT_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;

/** Validates a Jira attachment ID, rejecting empty strings and path-traversal characters. */
export function assertValidAttachmentId(id: string): string {
  if (typeof id !== 'string') {
    throw new JiraBridgeError('validation', 'attachmentId must be a non-empty string');
  }
  const trimmed = id.trim();
  if (!ATTACHMENT_ID_REGEX.test(trimmed)) {
    throw new JiraBridgeError(
      'validation',
      'attachmentId must match ^[A-Za-z0-9_-]{1,64}$',
    );
  }
  return trimmed;
}

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const MIME_TYPE_RE = /^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,63}\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,63}$/;
const STRICT_BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.zip': 'application/zip',
  '.gz': 'application/gzip',
  '.tar': 'application/x-tar',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.mp4': 'video/mp4',
};

const INLINE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

/**
 * Validates and cleans an attachment filename, rejecting path separators,
 * traversal segments (`.` / `..`), control characters, or oversized names.
 */
export function sanitizeAttachmentFilename(raw: string): string {
  if (typeof raw !== 'string') {
    throw new JiraBridgeError('validation', 'Attachment filename must be a non-empty string');
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_ATTACHMENT_FILENAME_LENGTH) {
    throw new JiraBridgeError(
      'validation',
      `Attachment filename must be 1..${MAX_ATTACHMENT_FILENAME_LENGTH} characters`,
    );
  }
  if (CONTROL_CHAR_RE.test(trimmed)) {
    throw new JiraBridgeError('validation', 'Attachment filename must not contain control characters');
  }
  if (trimmed === '.' || trimmed === '..' || trimmed.includes('/') || trimmed.includes('\\')) {
    throw new JiraBridgeError(
      'validation',
      'Attachment filename must not contain path separators or traversal segments',
    );
  }
  return trimmed;
}

/** Infers a safe MIME type from filename extension, defaulting to application/octet-stream. */
export function inferAttachmentMimeType(filename: string): string {
  const ext = extname(filename).toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

/** Validates an explicit MIME type hint against header-injection and malformed formats. */
export function validateMimeType(raw: string): string {
  if (typeof raw !== 'string') {
    throw new JiraBridgeError('validation', 'Attachment mimeType must be a string');
  }
  const trimmed = raw.trim().toLowerCase();
  if (!MIME_TYPE_RE.test(trimmed)) {
    throw new JiraBridgeError(
      'validation',
      `Invalid attachment mimeType "${trimmed.slice(0, 64)}"`,
    );
  }
  return trimmed;
}

/**
 * Decodes a strict Base64 payload while checking decoded byte size before allocation.
 */
export function decodeAttachmentBase64(raw: string, maxBytes = MAX_ATTACHMENT_BYTES): Uint8Array {
  if (typeof raw !== 'string') {
    throw new JiraBridgeError('validation', 'Attachment contentBase64 must be a string');
  }
  const cleaned = raw.replace(/[\r\n\t ]+/g, '');
  if (!cleaned || cleaned.length % 4 !== 0 || !STRICT_BASE64_RE.test(cleaned)) {
    throw new JiraBridgeError('validation', 'Attachment contentBase64 is not valid base64');
  }
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  const estimatedBytes = Math.floor((cleaned.length * 3) / 4) - padding;
  if (estimatedBytes > maxBytes) {
    throw new JiraBridgeError(
      'validation',
      `Attachment exceeds maximum size of ${maxBytes} bytes`,
      { size: estimatedBytes, maxBytes },
    );
  }
  const buf = Buffer.from(cleaned, 'base64');
  if (buf.byteLength > maxBytes) {
    throw new JiraBridgeError(
      'validation',
      `Attachment exceeds maximum size of ${maxBytes} bytes`,
      { size: buf.byteLength, maxBytes },
    );
  }
  const out = new Uint8Array(buf.byteLength);
  out.set(buf);
  return out;
}

function isPathWithinRoot(resolvedFile: string, resolvedRoot: string): boolean {
  const isWin = process.platform === 'win32';
  const fileNorm = isWin ? resolvedFile.toLowerCase() : resolvedFile;
  const rootNorm = isWin ? resolvedRoot.toLowerCase() : resolvedRoot;
  const prefix = rootNorm.endsWith(sep) ? rootNorm : `${rootNorm}${sep}`;
  return fileNorm.startsWith(prefix);
}

/**
 * Appends Jira Wiki attachment references (`!img.png!` for common images, `[^file.log]` otherwise)
 * for any uploaded attachment not already referenced in `text`.
 */
export function appendAttachmentReferences(
  text: string,
  uploaded: readonly Attachment[],
  enabled = true,
): string {
  if (!enabled || uploaded.length === 0) return text;
  const refs: string[] = [];
  for (const att of uploaded) {
    const name = att.filename.trim();
    if (!name) continue;
    if (
      text.includes(`[^${name}]`) ||
      text.includes(`!${name}!`) ||
      text.includes(`!${name}|`)
    ) {
      continue;
    }
    const mime = (att.mimeType || inferAttachmentMimeType(name)).toLowerCase();
    const useImageSyntax = INLINE_IMAGE_MIMES.has(mime) && !name.includes('!');
    refs.push(useImageSyntax ? `!${name}!` : `[^${name}]`);
  }
  if (refs.length === 0) return text;
  return `${text}\n\n${refs.join('\n')}`;
}

/**
 * Pre-validates and loads all attachment inputs into memory before any Jira HTTP request.
 * Enforces file count limits, regular-file checks, size limits, optional root directory
 * confinement (via realpath), and remote-mode `disallowLocalFilePaths`.
 */
export async function prepareAttachments(
  inputs: readonly AttachmentInput[],
  policy?: AttachmentSecurityOptions,
): Promise<PreparedAttachment[]> {
  const maxFiles = policy?.maxFilesPerCall ?? MAX_ATTACHMENTS_PER_CALL;
  const maxBytes = policy?.maxFileBytes ?? MAX_ATTACHMENT_BYTES;

  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new JiraBridgeError('validation', 'attachments must be a non-empty array');
  }
  if (inputs.length > maxFiles) {
    throw new JiraBridgeError(
      'validation',
      `attachments supports at most ${maxFiles} files per call`,
      { count: inputs.length, maxFiles },
    );
  }

  let resolvedRoots: string[] | undefined;
  if (policy?.allowedFileRoots && policy.allowedFileRoots.length > 0) {
    resolvedRoots = [];
    for (const root of policy.allowedFileRoots) {
      try {
        resolvedRoots.push(await realpath(root));
      } catch {
        // Ignore unresolvable root entry
      }
    }
  }

  const prepared: PreparedAttachment[] = [];
  for (let i = 0; i < inputs.length; i++) {
    const item = inputs[i];
    if (!item || typeof item !== 'object') {
      throw new JiraBridgeError('validation', `attachments[${i}] must be an object`);
    }
    const hasPath = item.filePath !== undefined;
    const hasBase64 = item.contentBase64 !== undefined;
    if (hasPath === hasBase64) {
      throw new JiraBridgeError(
        'validation',
        `attachments[${i}] must provide exactly one of filePath or contentBase64`,
      );
    }

    let filename: string;
    let data: Uint8Array;

    if (hasPath) {
      if (policy?.disallowLocalFilePaths) {
        throw new JiraBridgeError(
          'validation',
          'Local filePath uploads are disabled in remote server mode; provide contentBase64 and filename instead',
        );
      }
      if (typeof item.filePath !== 'string' || item.filePath.trim().length === 0 || item.filePath.includes('\0')) {
        throw new JiraBridgeError('validation', `attachments[${i}].filePath must be a valid non-empty path`);
      }

      let resolvedPath: string;
      let fileStat: Awaited<ReturnType<typeof stat>>;
      try {
        resolvedPath = await realpath(item.filePath);
        fileStat = await stat(resolvedPath);
      } catch {
        throw new JiraBridgeError(
          'validation',
          `Attachment file not found or unreadable at index ${i}`,
        );
      }

      if (!fileStat.isFile()) {
        throw new JiraBridgeError(
          'validation',
          `Attachment path at index ${i} must point to a regular file`,
        );
      }

      if (resolvedRoots !== undefined) {
        const inside = resolvedRoots.some((root) => isPathWithinRoot(resolvedPath, root));
        if (!inside) {
          throw new JiraBridgeError(
            'validation',
            `Attachment path at index ${i} is outside allowed directories`,
          );
        }
      }

      if (fileStat.size > maxBytes) {
        throw new JiraBridgeError(
          'validation',
          `Attachment at index ${i} exceeds maximum size of ${maxBytes} bytes`,
          { size: fileStat.size, maxBytes },
        );
      }

      filename = sanitizeAttachmentFilename(item.filename ?? basename(resolvedPath));
      const buf = await readFile(resolvedPath);
      if (buf.byteLength > maxBytes) {
        throw new JiraBridgeError(
          'validation',
          `Attachment at index ${i} exceeds maximum size of ${maxBytes} bytes`,
          { size: buf.byteLength, maxBytes },
        );
      }
      data = new Uint8Array(buf.byteLength);
      data.set(buf);
    } else {
      if (typeof item.filename !== 'string' || item.filename.trim().length === 0) {
        throw new JiraBridgeError(
          'validation',
          `attachments[${i}].filename is required when using contentBase64`,
        );
      }
      filename = sanitizeAttachmentFilename(item.filename);
      data = decodeAttachmentBase64(item.contentBase64!, maxBytes);
    }

    const mimeType =
      item.mimeType !== undefined
        ? validateMimeType(item.mimeType)
        : inferAttachmentMimeType(filename);

    prepared.push({ filename, mimeType, data });
  }

  return prepared;
}
