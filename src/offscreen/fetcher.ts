export interface FetchTaskItem {
  readonly url: string;
  readonly byteRange?: { readonly start: number; readonly end: number };
}

export async function fetchBytesWithRetry(
  url: string,
  options: {
    readonly signal: AbortSignal;
    readonly byteRange?: { readonly start: number; readonly end: number };
    readonly retries?: number;
  },
): Promise<Uint8Array> {
  const maxRetries = options.retries ?? 3;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (options.signal.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    try {
      const headers: Record<string, string> = {};
      if (options.byteRange) {
        headers["Range"] = `bytes=${options.byteRange.start}-${options.byteRange.end}`;
      }
      const res = await fetch(url, {
        credentials: "include",
        headers,
        signal: options.signal,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} fetching segment`);
      }
      const buf = await res.arrayBuffer();
      return new Uint8Array(buf);
    } catch (err) {
      if (options.signal.aborted) throw err;
      lastError = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export async function runConcurrentPool<T, R>(params: {
  readonly items: readonly T[];
  readonly concurrency: number;
  readonly signal: AbortSignal;
  readonly worker: (item: T, index: number) => Promise<R>;
}): Promise<R[]> {
  const results = new Array<R>(params.items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (true) {
      if (params.signal.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      const idx = nextIndex++;
      if (idx >= params.items.length) return;
      results[idx] = await params.worker(params.items[idx]!, idx);
    }
  }

  const workerCount = Math.max(1, Math.min(params.concurrency, params.items.length));
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}
