import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ENV, type Env } from './env.js';
import { ApiError } from './http/api-error.js';

/** `uploads` is private. The others are public: only checked files go there. */
export type Bucket = 'uploads' | 'assets' | 'releases';

export interface StoredFile {
  /** The whole path. */
  name: string;
  created_at: string;
}
const PAGE = 500;
const YEAR_SECONDS = 31_536_000;

interface WriteOptions {
  /** How long browsers and the CDN keep the file. */
  maxAgeSeconds?: number;
  /** False: refused when there is a file already. */
  replace?: boolean;
  timeoutMs?: number;
}

/** Supabase Storage, as the server. */
@Injectable()
export class Storage implements OnApplicationBootstrap {
  private readonly url: string;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.url = `${env.SUPABASE_URL}/storage/v1`;
  }

  /** Without the key of the server, nothing here works. */
  get available(): boolean {
    return this.env.SUPABASE_SERVICE_ROLE_KEY !== undefined;
  }

  onApplicationBootstrap(): void {
    if (!this.available) new Logger('Storage').warn('SUPABASE_SERVICE_ROLE_KEY is not set: pictures cannot be uploaded, and nothing can be published');
  }

  publicUrl(bucket: 'assets' | 'releases', key: string): string {
    return `${this.url}/object/public/${bucket}/${key}`;
  }

  /** An address that takes one file, once. It cannot be used to read. */
  async uploadUrl(bucket: Bucket, key: string): Promise<string> {
    const { url } = JSON.parse(String(await this.send('POST', `/object/upload/sign/${bucket}/${key}`, '{}'))) as { url: string };
    return this.url + url;
  }

  /** Undefined when there is no such file. */
  async read(bucket: Bucket, key: string): Promise<Buffer | undefined> {
    return this.send('GET', `/object/${bucket}/${key}`, undefined, { allowMissing: true });
  }

  async write(
    bucket: Bucket,
    key: string,
    body: Buffer,
    type: string,
    { maxAgeSeconds = YEAR_SECONDS, replace = true, timeoutMs }: WriteOptions = {},
  ): Promise<void> {
    await this.send('POST', `/object/${bucket}/${key}`, new Uint8Array(body), {
      headers: { 'content-type': type, 'cache-control': `max-age=${maxAgeSeconds}`, 'x-upsert': String(replace) },
      timeoutMs,
    });
  }

  async remove(bucket: Bucket, keys: string[]): Promise<void> {
    if (keys.length > 0) await this.send('DELETE', `/object/${bucket}`, JSON.stringify({ prefixes: keys }));
  }

  /** Removes every file whose path starts with `folder/`. */
  async removeFolder(bucket: Bucket, folder: string): Promise<void> {
    await this.removeWhere(bucket, `${folder}/`, () => true);
  }

  async removeOlderThan(bucket: Bucket, date: Date): Promise<void> {
    await this.removeWhere(bucket, '', (file) => new Date(file.created_at) < date);
  }

  private async removeWhere(bucket: Bucket, prefix: string, matches: (file: StoredFile) => boolean): Promise<void> {
    let files: StoredFile[];
    do {
      files = (await this.list(bucket, prefix)).filter(matches);
      await this.remove(bucket, files.map((file) => file.name));
    } while (files.length === PAGE);
  }

  /** The oldest files first, one page of them. */
  async list(bucket: Bucket, prefix: string): Promise<StoredFile[]> {
    const body = JSON.stringify({ prefix, limit: PAGE, with_delimiter: false, sortBy: { column: 'created_at', order: 'asc' } });
    return (JSON.parse(String(await this.send('POST', `/object/list-v2/${bucket}`, body))) as { objects: StoredFile[] }).objects;
  }

  /** The body of the answer. Undefined when the file is missing and `allowMissing` is set. */
  private async send(
    method: string,
    path: string,
    body?: string | Uint8Array<ArrayBuffer>,
    { headers, allowMissing = false, timeoutMs = 30_000 }: { headers?: Record<string, string>; allowMissing?: boolean; timeoutMs?: number } = {},
  ): Promise<Buffer | undefined> {
    const key = this.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!key) throw new ApiError('unavailable', undefined, { cause: new Error('SUPABASE_SERVICE_ROLE_KEY is not set') });
    let response: Response;
    let answer: Buffer;
    try {
      response = await fetch(this.url + path, {
        method,
        body,
        headers: { 'content-type': 'application/json', ...headers, apikey: key, authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      // Storage can still stop halfway through the body.
      answer = Buffer.from(await response.arrayBuffer());
    } catch (cause) {
      throw new ApiError('unavailable', undefined, { cause });
    }
    if (response.ok) return answer;
    const text = answer.toString();
    // Storage answers 400 for a missing file, with the real status in the body.
    if (allowMissing && (response.status === 404 || /"statusCode":\s*"404"/.test(text))) return undefined;
    throw new ApiError('unavailable', undefined, { cause: new Error(`Storage answered ${response.status} to ${method} ${path}: ${text.slice(0, 300)}`) });
  }
}
