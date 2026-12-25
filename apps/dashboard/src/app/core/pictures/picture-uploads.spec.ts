import { TestBed } from '@angular/core/testing';
import { Api } from '../api/api';
import { PictureUploads } from './picture-uploads';

/** Stands in for the browser's request, so the test says how far it got and how it ends. */
class FakeRequest {
  static last: FakeRequest;
  readonly upload: { onprogress?: (event: { loaded: number; total: number }) => void } = {};
  status = 0;
  aborted = false;
  sent: unknown;
  onload?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  onloadend?: () => void;
  constructor() {
    FakeRequest.last = this;
  }
  open(): void {}
  setRequestHeader(): void {}
  send(body: unknown): void {
    this.sent = body;
  }
  abort(): void {
    this.aborted = true;
    this.onabort?.();
  }
  end(status: number): void {
    this.status = status;
    this.onload?.();
    this.onloadend?.();
  }
}

describe('PictureUploads', () => {
  const file = new File(['x'], 'boat.png', { type: 'image/png' });

  const send = async () => {
    vi.stubGlobal('XMLHttpRequest', FakeRequest);
    const post = vi.fn().mockResolvedValue({ id: 'asset-1', uploadUrl: 'https://storage.example/asset-1' });
    TestBed.configureTestingModule({ providers: [{ provide: Api, useValue: { post } }] });
    const cancel = new AbortController();
    const onProgress = vi.fn();
    const sent = TestBed.inject(PictureUploads).send('/assets', file, { signal: cancel.signal, onProgress });
    await expect.poll(() => FakeRequest.last?.sent).toBe(file);
    return { sent, cancel, onProgress, request: FakeRequest.last };
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    FakeRequest.last = undefined!;
  });

  it('tells how much has gone, and gives the id when storage has it', async () => {
    const { sent, onProgress, request } = await send();
    request.upload.onprogress!({ loaded: 1, total: 4 });
    expect(onProgress).toHaveBeenCalledWith(25);
    request.end(200);
    expect(await sent).toBe('asset-1');
  });

  it('gives up after a minute without progress, not after a minute of sending', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { sent, request } = await send();
    const failed = expect(sent).rejects.toMatchObject({ code: 'unreachable' });
    await vi.advanceTimersByTimeAsync(50_000);
    request.upload.onprogress!({ loaded: 1, total: 4 });
    await vi.advanceTimersByTimeAsync(50_000);
    expect(request.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(request.aborted).toBe(true);
    await failed;
    vi.useRealTimers();
  });

  it('rejects when storage refuses the file', async () => {
    const { sent, request } = await send();
    request.end(400);
    await expect(sent).rejects.toMatchObject({ code: 'unreachable' });
  });

  it('sends no file when it is given up while it asks where to', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeRequest);
    let answer!: (upload: unknown) => void;
    const post = vi.fn().mockReturnValue(new Promise((resolve) => (answer = resolve)));
    TestBed.configureTestingModule({ providers: [{ provide: Api, useValue: { post } }] });
    const cancel = new AbortController();
    const sent = TestBed.inject(PictureUploads).send('/assets', file, { signal: cancel.signal, onProgress: () => {} });
    cancel.abort();
    answer({ id: 'asset-1', uploadUrl: 'https://storage.example/asset-1' });
    await expect(sent).rejects.toThrow();
    expect(FakeRequest.last).toBeUndefined();
  });

  it('stops sending when it is given up', async () => {
    const { sent, cancel, request } = await send();
    cancel.abort();
    expect(request.aborted).toBe(true);
    await expect(sent).rejects.toThrow();
  });
});
