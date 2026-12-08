import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../../config/env.js';

/**
 * Keeps every GeM bid PDF after its first download, so it is never fetched from GeM again.
 * Uses Supabase Storage (private bucket) when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set,
 * otherwise a folder on disk.
 */
export interface PdfStore {
  readonly kind: 'supabase' | 'disk' | 'memory';
  get(key: string): Promise<Buffer | null>;
  put(key: string, data: Buffer, contentType?: string): Promise<void>;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIR = path.resolve(__dirname, '../../../.pdf-cache');

export class DiskPdfStore implements PdfStore {
  readonly kind = 'disk' as const;
  constructor(private dir: string = env.PDF_CACHE_DIR || DEFAULT_DIR) {}
  private file(key: string) {
    return path.join(this.dir, key.replace(/[^A-Za-z0-9._/-]/g, '_'));
  }
  async get(key: string) {
    try {
      return await readFile(this.file(key));
    } catch {
      return null;
    }
  }
  async put(key: string, data: Buffer) {
    const f = this.file(key);
    await mkdir(path.dirname(f), { recursive: true });
    await writeFile(f, data);
  }
}

export class SupabasePdfStore implements PdfStore {
  readonly kind = 'supabase' as const;
  private bucketReady = false;
  constructor(
    private baseUrl: string,
    private serviceKey: string,
    private bucket: string = env.PDF_CACHE_BUCKET,
    private fetcher: typeof fetch = fetch,
  ) {}
  private headers(extra: Record<string, string> = {}) {
    return { apikey: this.serviceKey, Authorization: `Bearer ${this.serviceKey}`, ...extra };
  }
  private objectUrl(key: string) {
    return `${this.baseUrl}/storage/v1/object/${this.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`;
  }
  async get(key: string) {
    const res = await this.fetcher(this.objectUrl(key), { headers: this.headers() });
    if (res.status === 400 || res.status === 404) return null;
    if (!res.ok) throw new Error(`Storage read HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
  private async ensureBucket() {
    if (this.bucketReady) return;
    const res = await this.fetcher(`${this.baseUrl}/storage/v1/bucket`, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id: this.bucket, name: this.bucket, public: false }),
    });
    // 200 created, 409/400 = already exists
    if (res.ok || res.status === 409 || res.status === 400) this.bucketReady = true;
  }
  async put(key: string, data: Buffer, contentType = 'application/pdf') {
    const send = () =>
      this.fetcher(this.objectUrl(key), {
        method: 'POST',
        headers: this.headers({ 'Content-Type': contentType, 'x-upsert': 'true' }),
        body: new Uint8Array(data),
      });
    let res = await send();
    if (!res.ok) {
      await this.ensureBucket();
      res = await send();
    }
    if (!res.ok) throw new Error(`Storage write HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
}

export class MemoryPdfStore implements PdfStore {
  readonly kind = 'memory' as const;
  readonly items = new Map<string, Buffer>();
  async get(key: string) {
    return this.items.get(key) ?? null;
  }
  async put(key: string, data: Buffer) {
    this.items.set(key, data);
  }
}

/** Falls back to disk if Supabase Storage fails, so a storage hiccup never forces a GeM download. */
class FallbackStore implements PdfStore {
  constructor(private primary: PdfStore, private backup: PdfStore) {}
  get kind() {
    return this.primary.kind;
  }
  async get(key: string) {
    try {
      const hit = await this.primary.get(key);
      if (hit) return hit;
    } catch (err) {
      console.warn(`[pdf-cache] ${this.primary.kind} read failed: ${(err as Error).message}`);
    }
    return this.backup.get(key);
  }
  async put(key: string, data: Buffer, contentType?: string) {
    try {
      await this.primary.put(key, data, contentType);
    } catch (err) {
      console.warn(`[pdf-cache] ${this.primary.kind} write failed, keeping on disk: ${(err as Error).message}`);
      await this.backup.put(key, data, contentType);
    }
  }
}

let store: PdfStore | null = null;

export function getPdfStore(): PdfStore {
  if (store) return store;
  const disk = new DiskPdfStore();
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const origin = new URL(env.SUPABASE_URL).origin;
      store = new FallbackStore(new SupabasePdfStore(origin, env.SUPABASE_SERVICE_ROLE_KEY), disk);
      return store;
    } catch {
      /* bad URL: use disk */
    }
  }
  store = disk;
  return store;
}

export function setPdfStoreForTest(s: PdfStore | null) {
  store = s;
}

export const pdfKey = (bidId: string) => `gem/${bidId}.pdf`;
/** Marker for a bid whose GeM document is empty (common for RAs) so it is not retried. */
export const emptyKey = (bidId: string) => `gem/${bidId}.empty`;
