import { Injectable, inject } from '@angular/core';
import type { Picture, PictureUpload } from '@fnara/contracts';
import { Api, unreachable } from '../api/api';
import { ApiFailure } from '../api/api-failure';

/** Before asking for a place to upload to counts as not reaching the server. */
const START_TIMEOUT_MS = 15_000;
/** A check of a large picture takes a while. After this long it counts as not reaching the server. */
const CHECK_TIMEOUT_MS = 60_000;
/** An upload that sends nothing, and gets no answer, for this long is given up. */
const STALLED_MS = 60_000;

/**
 * Puts a picture of a workspace into storage, in two steps: `send` the file, then `check` it. `assets` is the address of
 * the workspace's pictures in the API: `current.apiPath('/assets')`.
 */
@Injectable({ providedIn: 'root' })
export class PictureUploads {
  private readonly api = inject(Api);

  /**
   * Sends the file and gives the id to check it with. `onProgress` hears how much has gone, from 0 to 100. The file has
   * to be one that `newPictureSchema` takes. `signal` gives up: then this rejects.
   */
  async send(assets: string, file: File, { signal, onProgress }: { signal: AbortSignal; onProgress: (percent: number) => void }): Promise<string> {
    const { id, uploadUrl } = await this.api.post<PictureUpload>(assets, { type: file.type, size: file.size }, { timeout: START_TIMEOUT_MS });
    signal.throwIfAborted();
    await put(uploadUrl, file, signal, onProgress);
    return id;
  }

  /** Only a file that passes gets an address. Safe to repeat. */
  check(assets: string, id: string): Promise<Picture> {
    // A timer of its own, not `timeout` of the call: a test can move this one.
    let timer: ReturnType<typeof setTimeout>;
    const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(unreachable()), CHECK_TIMEOUT_MS)));
    return Promise.race([this.api.post<Picture>(`${assets}/${id}/check`), late]).finally(() => clearTimeout(timer));
  }
}

/** `XMLHttpRequest`, because `fetch` does not tell how much it has sent. */
function put(url: string, file: File, signal: AbortSignal, onProgress: (percent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const fail = () => reject(new ApiFailure({ code: 'unreachable', message: 'The file could not be sent. Check your connection and try again.', fields: [] }));
    const giveUp = () => request.abort();
    let stalled: ReturnType<typeof setTimeout>;
    const wait = () => {
      clearTimeout(stalled);
      stalled = setTimeout(giveUp, STALLED_MS);
    };
    request.upload.onprogress = ({ loaded, total }) => {
      wait();
      if (total) onProgress(Math.round((loaded / total) * 100));
    };
    request.onload = () => (request.status >= 200 && request.status < 300 ? resolve() : fail());
    request.onerror = request.onabort = fail;
    request.onloadend = () => {
      clearTimeout(stalled);
      signal.removeEventListener('abort', giveUp);
    };
    request.open('PUT', url);
    request.setRequestHeader('content-type', file.type);
    signal.addEventListener('abort', giveUp);
    request.send(file);
    wait();
  });
}
