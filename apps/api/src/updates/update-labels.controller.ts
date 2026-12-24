import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import type { Account, NewOrder, SaveUpdateLabel, UpdateLabel } from '@fnara/contracts';
import { newOrderSchema, saveUpdateLabelSchema } from '@fnara/contracts/schemas';
import { DatabaseError } from 'pg';
import { z } from 'zod';
import { CurrentAccount, CurrentProjectId } from '../access/access.js';
import { saveOrder } from '../content/items.js';
import { Database, type Queryable } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { lockProject, requestRelease } from '../releases/release-requests.js';

const LabelId = () => Param('labelId', { schema: z.guid() });

/** No drafts here: updates that are live show a change at once. */
@Controller('v1/projects/:projectId/update-labels')
export class UpdateLabelsController {
  constructor(private readonly db: Database) {}

  @Get()
  list(@CurrentProjectId() projectId: string): Promise<UpdateLabel[]> {
    return this.db.query<UpdateLabel>('select id, text, color from update_labels where project_id = $1 order by position, id', [projectId]);
  }

  @Post()
  create(@CurrentProjectId() projectId: string, @Body({ schema: saveUpdateLabelSchema }) { text, color }: SaveUpdateLabel): Promise<UpdateLabel> {
    return save(
      this.db,
      `insert into update_labels (project_id, text, color, position)
       select $1, $2, $3, coalesce(max(position), 0) + 1 from update_labels where project_id = $1 returning id, text, color`,
      [projectId, text, color],
    );
  }

  @Put('order')
  @HttpCode(204)
  order(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @Body({ schema: newOrderSchema }) { ids }: NewOrder): Promise<void> {
    return this.change(projectId, me, ids, (tx) => saveOrder(tx, 'update_labels', projectId, ids));
  }

  @Patch(':labelId')
  update(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @LabelId() id: string,
    @Body({ schema: saveUpdateLabelSchema }) { text, color }: SaveUpdateLabel,
  ): Promise<UpdateLabel> {
    return this.change(projectId, me, [id], (tx) =>
      save(tx, 'update update_labels set text = $2, color = $3 where project_id = $1 and id = $4 returning id, text, color', [projectId, text, color, id]),
    );
  }

  /** Updates that have it lose it. */
  @Delete(':labelId')
  @HttpCode(204)
  delete(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @LabelId() id: string): Promise<void> {
    return this.change(projectId, me, [id], async (tx) => {
      const deleted = await tx.query('delete from update_labels where project_id = $1 and id = $2 returning id', [projectId, id]);
      if (deleted.length === 0) throw noLabel();
    });
  }

  /** Asks for a release when a live update has one of these labels. */
  private change<T>(projectId: string, me: Account, ids: string[], work: (tx: Queryable) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await lockProject(tx, projectId);
      const live = await tx.query(
        `select i.id from content_items i join content_versions v on v.id = i.live_version_id
         where i.project_id = $1 and i.kind = 'update' and i.stage = 'published' and v.body -> 'labelIds' ?| $2::text[] limit 1`,
        [projectId, ids.map((id) => id.toLowerCase())],
      );
      const result = await work(tx);
      if (live.length > 0) await requestRelease(tx, projectId, me.id);
      return result;
    });
  }
}

async function save(db: Queryable, statement: string, values: unknown[]): Promise<UpdateLabel> {
  const [label] = await db.query<UpdateLabel>(statement, values).catch((cause: unknown) => {
    const taken = cause instanceof DatabaseError && cause.constraint === 'update_labels_project_id_text_key';
    throw taken ? new ApiError('conflict', 'There is already a label with this name. Choose another one.', { cause }) : cause;
  });
  if (!label) throw noLabel();
  return label;
}

const noLabel = () => new ApiError('not_found', 'This label does not exist. It may have been deleted.');
