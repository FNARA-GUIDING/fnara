import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { Picture, PictureType, PictureUpload, NewPicture } from '@fnara/contracts';
import { Database } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { Storage } from '../storage.js';
import { type CheckedPicture, checkPicture, PictureRefused } from './picture.js';

interface AssetRow {
  id: string;
  storage_key: string;
  mime_type: PictureType;
  size: number;
  width: number | null;
  height: number | null;
  variants: { width: number; key: string }[];
  checked_at: Date | null;
}
const COLUMNS = 'id, storage_key, mime_type, size, width, height, variants, checked_at';

@Injectable()
export class AssetsService {
  private readonly logger = new Logger('Assets');
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly db: Database,
    private readonly storage: Storage,
  ) {}

  async start(projectId: string, accountId: string, { type, size }: NewPicture): Promise<PictureUpload> {
    const id = randomUUID();
    const key = `${projectId}/${id}`;
    const uploadUrl = await this.storage.uploadUrl('uploads', key);
    await this.db.query('insert into assets (id, project_id, storage_key, mime_type, size, uploaded_by) values ($1, $2, $3, $4, $5, $6)', [id, projectId, key, type, size, accountId]);
    return { id, uploadUrl };
  }

  /** One at a time: a large picture takes a few hundred megabytes of memory. */
  check(projectId: string, id: string): Promise<Picture> {
    const result = this.last.then(() => this.checkNow(projectId, id));
    this.last = result.catch(() => undefined);
    return result;
  }

  private async checkNow(projectId: string, id: string): Promise<Picture> {
    const [asset] = await this.db.query<AssetRow>(`select ${COLUMNS} from assets where project_id = $1 and id = $2`, [projectId, id]);
    if (!asset) throw new ApiError('not_found');
    if (asset.checked_at) return this.toPicture(asset);

    const upload = asset.storage_key;
    const file = await this.storage.read('uploads', upload);
    if (!file) throw new ApiError('conflict', 'The file has not arrived yet. Upload it first.');

    let picture: CheckedPicture;
    try {
      picture = await checkPicture(file);
    } catch (error) {
      if (!(error instanceof PictureRefused)) throw error;
      await this.storage.remove('uploads', [upload]);
      await this.db.query('delete from assets where project_id = $1 and id = $2 and checked_at is null', [projectId, id]);
      throw new ApiError('invalid_input', error.message, { cause: error, fields: [{ path: 'file', message: error.message }] });
    }

    // The bytes that were checked, not the upload: that one could have changed since.
    const folder = `${projectId}/${id}`;
    const key = `${folder}/picture.${picture.extension}`;
    const variants = picture.variants.map(({ width }) => ({ width, key: `${folder}/${width}.webp` }));
    await this.storage.write('assets', key, picture.data, picture.type);
    for (const [i, { data }] of picture.variants.entries()) await this.storage.write('assets', variants[i]!.key, data, 'image/webp');

    const [saved] = await this.db.query<AssetRow>(
      `update assets set storage_key = $3, mime_type = $4, size = $5, width = $6, height = $7, variants = $8, checked_at = now(), last_used_at = now()
       where project_id = $1 and id = $2 returning ${COLUMNS}`,
      [projectId, id, key, picture.type, picture.data.length, picture.width, picture.height, JSON.stringify(variants)],
    );
    if (!saved) {
      // Cleaned up in the meantime, or the project was deleted.
      await this.storage.removeFolder('assets', folder);
      throw new ApiError('not_found');
    }
    // Clean-up removes it later when this fails.
    await this.storage.remove('uploads', [upload]).catch((error: unknown) => this.logger.warn(error));
    return this.toPicture(saved);
  }

  private toPicture({ id, storage_key, mime_type, size, width, height, variants }: AssetRow): Picture {
    const url = (key: string) => this.storage.publicUrl('assets', key);
    return { id, url: url(storage_key), type: mime_type, size, width, height, variants: variants.map((v) => ({ width: v.width, url: url(v.key) })) };
  }
}
