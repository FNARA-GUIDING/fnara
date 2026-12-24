import { z } from 'zod';
import { text } from './common.js';

export const searchRequestSchema = z.object({ text: text(200).trim() });
