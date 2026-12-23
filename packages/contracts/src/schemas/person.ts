import { z } from 'zod';
import { recordOf, text } from './common.js';

export const traitNameSchema = text(100);
export const traitValueSchema = z.union([z.string().max(1000), z.number(), z.boolean(), z.null()]);

export const traitsSchema = recordOf(traitNameSchema, traitValueSchema).refine(
  (traits) => Object.keys(traits).length <= 100,
  'At most 100 traits',
);
