import { Injectable } from '@nestjs/common';
import type { Release, ReleasePointer } from '@fnara/contracts';
import { Storage } from '../storage.js';

/** Together with a build, well under a minute. More than 60 is too slow for a pause. */
const POINTER_SECONDS = 30;
/** Written while the project is locked, and others wait at most 5 seconds for that lock. */
const POINTER_TIMEOUT_MS = 4_000;

const json = (value: unknown) => Buffer.from(JSON.stringify(value));

@Injectable()
export class ReleaseFiles {
  constructor(private readonly storage: Storage) {}

  /** The address that every site of the project has in its snippet. It never changes. */
  pointerUrl(projectId: string): string {
    return this.storage.publicUrl('releases', pointerKey(projectId));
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
