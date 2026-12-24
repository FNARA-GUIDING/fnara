import { Injectable } from '@nestjs/common';
import type { ArticleIndex, Release, ReleasePointer } from '@fnara/contracts';
import { Database } from '../database.js';
import { Storage } from '../storage.js';

/** Together with a build, well under a minute. More than 60 is too slow for a pause. */
const POINTER_SECONDS = 30;
/** Written while the project is locked, and others wait at most 5 seconds for that lock. */
const POINTER_TIMEOUT_MS = 4_000;

const json = (value: unknown) => Buffer.from(JSON.stringify(value));

@Injectable()
export class ReleaseFiles {
  constructor(
    private readonly storage: Storage,
    private readonly db: Database,
  ) {}

  /** The address that every site of the project has in its snippet. It never changes. */
  pointerUrl(projectId: string): string {
    return this.storage.publicUrl('releases', pointerKey(projectId));
  }

  /** The address of a file of this project. */
  url(projectId: string, path: string): string {
    return this.storage.publicUrl('releases', `${projectId}/${path}`);
  }

  pictureUrl(key: string): string {
    return this.storage.publicUrl('assets', key);
  }

  /** For a file whose name says what is in it, so writing it twice does no harm. */
  async write(projectId: string, path: string, file: object): Promise<void> {
    await this.storage.write('releases', `${projectId}/${path}`, json(file), 'application/json');
  }

  /** What the release that people get now says about articles. */
  async liveArticles(projectId: string): Promise<ArticleIndex | undefined> {
    const [live] = await this.db.query<{ key: string }>('select r.storage_key as key from projects p join releases r on r.id = p.live_release_id where p.id = $1', [projectId]);
    const file = live && (await this.storage.read('releases', live.key));
    return file && (JSON.parse(String(file)) as Release).articles;
  }

  /** Each attempt gets a name of its own, because a file that was read once is kept for a year. */
  async upload(projectId: string, attempt: number, release: Release): Promise<string> {
    const key = `${projectId}/${release.number}-${attempt}.json`;
    await this.storage.write('releases', key, json(release), 'application/json', { replace: false });
    return key;
  }

  /** From now on, people get this release. */
  async pointTo(projectId: string, number: number, key: string): Promise<void> {
    const pointer: ReleasePointer = { release: number, url: this.storage.publicUrl('releases', key) };
    await this.storage.write('releases', pointerKey(projectId), json(pointer), 'application/json', {
      maxAgeSeconds: POINTER_SECONDS,
      timeoutMs: POINTER_TIMEOUT_MS,
    });
  }

  /** Undefined when there is no such file. */
  async read(key: string): Promise<Release | undefined> {
    const file = await this.storage.read('releases', key);
    return file && (JSON.parse(file.toString()) as Release);
  }

  async remove(key: string): Promise<void> {
    await this.storage.remove('releases', [key]);
  }
}

const pointerKey = (projectId: string) => `${projectId.toLowerCase()}/pointer.json`;
