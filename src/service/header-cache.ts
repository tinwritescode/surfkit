import type { HeaderPair } from "../shared/types.ts";

interface CachedEntry {
  readonly timestamp: number;
  readonly headers: readonly HeaderPair[];
}

export class RequestHeaderCache {
  private readonly entries = new Map<string, CachedEntry>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private lastPrune = 0;

  constructor(options?: { readonly ttlMs?: number; readonly maxEntries?: number }) {
    this.ttlMs = options?.ttlMs ?? 10 * 60 * 1000;
    this.maxEntries = options?.maxEntries ?? 2000;
  }

  set(requestId: string, headers: readonly HeaderPair[], now = Date.now()): void {
    if (headers.length === 0) return;
    if (now - this.lastPrune > 60_000 || this.entries.size >= this.maxEntries) {
      this.prune(now);
    }
    this.entries.set(requestId, { timestamp: now, headers });
  }

  get(requestId: string): readonly HeaderPair[] {
    return this.entries.get(requestId)?.headers ?? [];
  }

  delete(requestId: string): void {
    this.entries.delete(requestId);
  }

  private prune(now: number): void {
    this.lastPrune = now;
    for (const [id, entry] of this.entries) {
      if (now - entry.timestamp > this.ttlMs) {
        this.entries.delete(id);
      }
    }
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }
}
