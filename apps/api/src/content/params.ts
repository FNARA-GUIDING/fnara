import { z } from 'zod';

/** Parts of an address that articles and updates share. */
export const versionNumberSchema = z.coerce.number().int().positive().max(2_147_483_647);
export const stageActionSchema = z.enum(['pause', 'resume', 'unpublish', 'archive', 'unarchive']);
