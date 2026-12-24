import { z } from 'zod';
import { text } from './common.js';
import { originSchema } from './websites.js';

export const memberRoleSchema = z.enum(['owner', 'editor']);

/** Also the subject of an email, so it stays on one line. */
const nameSchema = text(100)
  .regex(/^\P{Cc}*$/u, 'Use one line, without control characters')
  .trim();

/** The address of one app. A wildcard can be allowed later. */
const firstWebsiteSchema = originSchema.refine((origin) => !origin.includes('*'), 'Use the full address of your app, without "*"');

export const newWorkspaceSchema = z.object({ name: nameSchema, website: firstWebsiteSchema });
export const workspaceChangeSchema = z.object({ name: nameSchema });
export const memberChangeSchema = z.object({ role: memberRoleSchema });
export const newInvitationSchema = z.object({ email: z.email('Use an email address').max(254).toLowerCase(), role: memberRoleSchema });
export const invitationAnswerSchema = z.object({ token: z.string().min(1).max(200) });
