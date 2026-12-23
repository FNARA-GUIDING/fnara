import { z } from 'zod';
import { httpUrlSchema, text } from './common.js';

export const memberRoleSchema = z.enum(['owner', 'editor']);

/** Also the subject of an email, so it stays on one line. */
const nameSchema = text(100)
  .regex(/^\P{Cc}*$/u, 'Use one line, without control characters')
  .trim();

/** Zod checks the parsed host, where `%2A` is `*` too. */
const websiteSchema = httpUrlSchema.pipe(z.url({ hostname: /^[^*]+$/, error: 'Use the full address of your app, without "*"' }));

export const newWorkspaceSchema = z.object({ name: nameSchema, website: websiteSchema });
export const workspaceChangeSchema = z.object({ name: nameSchema });
export const memberChangeSchema = z.object({ role: memberRoleSchema });
export const newInvitationSchema = z.object({ email: z.email('Use an email address').max(254).toLowerCase(), role: memberRoleSchema });
export const invitationAnswerSchema = z.object({ token: z.string().min(1).max(200) });
