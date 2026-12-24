import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import type { Account, Collection, CreateCollection, DeleteCollection, DeletedCollection, NewOrder, UpdateCollection } from '@fnara/contracts';
import { createCollectionSchema, deleteCollectionSchema, newOrderSchema, updateCollectionSchema } from '@fnara/contracts/schemas';
import { z } from 'zod';
import { CurrentAccount, CurrentProjectId } from '../access/access.js';
import { saveOrder } from '../content/items.js';
import { Database, type Queryable } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { invalidInput } from '../http/input.pipe.js';
import { lockProject } from '../releases/release-requests.js';
import { articlesChanged } from './articles.service.js';

/** As many as a release can hold. */
const MAX_COLLECTIONS = 500;
const COLLECTIONS = `
  select c.id, c.title, c.parent_id as "parentId", (select count(*)::int from articles a where a.project_id = c.project_id and a.collection_id = c.id) as articles
  from collections c where c.project_id = $1`;

const CollectionId = () => Param('collectionId', { schema: z.guid().toLowerCase() });

/** No drafts here: people see a change at once. Every change locks the project first, so two of them cannot make a second level together. */
@Controller('v1/projects/:projectId/collections')
export class CollectionsController {
  constructor(private readonly db: Database) {}

  @Get()
  list(@CurrentProjectId() projectId: string): Promise<Collection[]> {
    return this.db.query<Collection>(`${COLLECTIONS} order by c.position, c.created_at, c.id`, [projectId]);
  }

  @Post()
  create(@CurrentProjectId() projectId: string, @Body({ schema: createCollectionSchema }) { title, parentId = null }: CreateCollection): Promise<Collection> {
    return this.db.transaction(async (tx) => {
      await lockProject(tx, projectId);
      await checkParent(tx, projectId, parentId);
      const [added] = await tx.query<{ id: string }>(
        `insert into collections (project_id, title, parent_id, position)
         select $1, $2, $3, coalesce(max(position), 0) + 1 from collections where project_id = $1 having count(*) < ${MAX_COLLECTIONS} returning id`,
        [projectId, title, parentId],
      );
      if (!added) throw new ApiError('conflict', `There are ${MAX_COLLECTIONS} collections already. Delete one first.`);
      return one(tx, projectId, added.id);
    });
  }

  @Put('order')
  @HttpCode(204)
  order(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @Body({ schema: newOrderSchema }) { ids }: NewOrder): Promise<void> {
    return this.db.transaction(async (tx) => {
      await lockProject(tx, projectId);
      await saveOrder(tx, 'collections', projectId, ids);
      await articlesChanged(tx, projectId, me.id);
    });
  }

  @Patch(':collectionId')
  update(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @CollectionId() id: string,
    @Body({ schema: updateCollectionSchema }) { title, parentId }: UpdateCollection,
  ): Promise<Collection> {
    return this.db.transaction(async (tx) => {
      await lockProject(tx, projectId);
      const collection = await one(tx, projectId, id);
      if (parentId) {
        await checkParent(tx, projectId, parentId, id);
        const inside = await tx.query('select id from collections where project_id = $1 and parent_id = $2 limit 1', [projectId, id]);
        if (inside.length > 0) throw invalidInput([{ path: ['parentId'], message: 'This collection has collections inside it, so it cannot go into another one.' }]);
      }
      await tx.query('update collections set title = $3, parent_id = $4 where project_id = $1 and id = $2', [
        projectId,
        id,
        title ?? collection.title,
        parentId === undefined ? collection.parentId : parentId,
      ]);
      await articlesChanged(tx, projectId, me.id);
      return one(tx, projectId, id);
    });
  }

  @Delete(':collectionId')
  delete(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @CollectionId() id: string,
    @Query({ schema: deleteCollectionSchema }) { articles }: DeleteCollection,
  ): Promise<DeletedCollection> {
    return this.db.transactionWithRetry(async (tx) => {
      await lockProject(tx, projectId);
      const { title, parentId, articles: count } = await one(tx, projectId, id);
      const parent = parentId === null ? null : await one(tx, projectId, parentId);
      const movedTo = parent && { id: parent.id, title: parent.title };
      if (count > 0 && !articles) {
        const [holds, them] = count === 1 ? ['1 article', 'it'] : [`${count} articles`, 'them'];
        throw new ApiError('conflict', `"${title}" holds ${holds}. Keep ${them} (moved to ${movedTo ? `"${movedTo.title}"` : 'no collection'}), or delete ${them} too.`);
      }
      // First, while the articles that people see are still there. The release is built after all of this.
      await articlesChanged(tx, projectId, me.id);
      if (articles === 'delete') {
        // In the order of `identify` and `saveEvents`, which hold several articles too.
        await tx.query('select id from articles where project_id = $1 and collection_id = $2 order by id for update', [projectId, id]);
        await tx.query('delete from content_items i using articles a where i.project_id = $1 and a.project_id = $1 and a.id = i.id and a.collection_id = $2', [projectId, id]);
      } else {
        // After those that are there, in the same order.
        await tx.query(
          `update articles set collection_id = $3,
             position = position + (select coalesce(max(position), 0) from articles where project_id = $1 and collection_id is not distinct from $3)
           where project_id = $1 and collection_id = $2`,
          [projectId, id, parentId],
        );
      }
      await tx.query('delete from collections where project_id = $1 and id = $2', [projectId, id]);
      return articles === 'delete' ? { movedArticles: 0, movedTo: null, deletedArticles: count } : { movedArticles: count, movedTo: count > 0 ? movedTo : null, deletedArticles: 0 };
    });
  }
}

async function one(tx: Queryable, projectId: string, id: string): Promise<Collection> {
  const [collection] = await tx.query<Collection>(`${COLLECTIONS} and c.id = $2`, [projectId, id]);
  if (!collection) throw new ApiError('not_found', 'This collection does not exist. It may have been deleted.');
  return collection;
}

async function checkParent(tx: Queryable, projectId: string, parentId: string | null, id?: string): Promise<void> {
  if (parentId === null) return;
  const [parent] = await tx.query<{ parent_id: string | null }>('select parent_id from collections where project_id = $1 and id = $2', [projectId, parentId]);
  const message = !parent
    ? 'This collection does not exist. It may have been deleted.'
    : parent.parent_id !== null || parentId.toLowerCase() === id
      ? 'Choose a collection from the top level. Collections go one level deep.'
      : undefined;
  if (message) throw invalidInput([{ path: ['parentId'], message }]);
}
