import { JiraBridgeError } from '../errors/index.js';
import { normalizeBaseUrl } from '../ports/index.js';
import { DETAIL_BASE_FIELDS, type FieldCatalogEntry } from '../profile/normalizers.js';

export const DEFAULT_FIELD_CACHE_TTL_MS = 15 * 60 * 1000;

interface CacheRecord {
  entries: FieldCatalogEntry[];
  byId: Map<string, FieldCatalogEntry>;
  expiresAt: number;
}

export class FieldCatalogCache {
  private readonly ttlMs: number;
  private readonly now: () => number;
  private readonly cache = new Map<string, CacheRecord>();
  private readonly inFlight = new Map<string, Promise<CacheRecord>>();

  constructor(options?: { ttlMs?: number; now?: () => number }) {
    this.ttlMs = options?.ttlMs ?? DEFAULT_FIELD_CACHE_TTL_MS;
    this.now = options?.now ?? (() => Date.now());
  }

  async getOrFetch(
    baseUrl: string,
    fetcher: () => Promise<FieldCatalogEntry[]>,
  ): Promise<{ entries: FieldCatalogEntry[]; byId: Map<string, FieldCatalogEntry> }> {
    const key = normalizeBaseUrl(baseUrl);
    const existing = this.cache.get(key);
    if (existing && existing.expiresAt > this.now()) {
      return { entries: existing.entries, byId: existing.byId };
    }

    const pending = this.inFlight.get(key);
    if (pending) {
      const rec = await pending;
      return { entries: rec.entries, byId: rec.byId };
    }

    const promise = (async () => {
      const entries = await fetcher();
      const byId = new Map(entries.map((e) => [e.id, e]));
      const rec: CacheRecord = {
        entries,
        byId,
        expiresAt: this.now() + this.ttlMs,
      };
      this.cache.set(key, rec);
      return rec;
    })();

    this.inFlight.set(key, promise);
    try {
      const rec = await promise;
      return { entries: rec.entries, byId: rec.byId };
    } finally {
      this.inFlight.delete(key);
    }
  }

  async refresh(
    baseUrl: string,
    fetcher: () => Promise<FieldCatalogEntry[]>,
  ): Promise<{ entries: FieldCatalogEntry[]; byId: Map<string, FieldCatalogEntry> }> {
    const key = normalizeBaseUrl(baseUrl);
    const entries = await fetcher();
    const byId = new Map(entries.map((e) => [e.id, e]));
    const rec: CacheRecord = {
      entries,
      byId,
      expiresAt: this.now() + this.ttlMs,
    };
    this.cache.set(key, rec);
    return { entries: rec.entries, byId: rec.byId };
  }
}

export function validateExplicitFields(
  requestedFields: string[],
  catalogById: Map<string, FieldCatalogEntry>,
): string[] {
  if (!Array.isArray(requestedFields)) {
    throw new JiraBridgeError('validation', 'fields must be an array of field IDs');
  }

  const allowed = new Set<string>(DETAIL_BASE_FIELDS);
  for (const id of catalogById.keys()) {
    allowed.add(id);
  }

  const seen = new Set<string>();
  const invalid: string[] = [];

  for (const fieldId of requestedFields) {
    if (typeof fieldId !== 'string' || fieldId.length === 0) {
      throw new JiraBridgeError('validation', 'Each field ID must be a non-empty string');
    }
    if (seen.has(fieldId)) {
      throw new JiraBridgeError('validation', `Duplicate field ID in fields: "${fieldId}"`);
    }
    seen.add(fieldId);
    if (!allowed.has(fieldId)) {
      invalid.push(fieldId);
    }
  }

  if (invalid.length > 0) {
    throw new JiraBridgeError(
      'validation',
      `Unknown or disallowed field ID(s): ${invalid.join(', ')}`,
      { invalidFields: invalid },
    );
  }

  return requestedFields;
}
