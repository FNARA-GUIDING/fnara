import { z } from 'zod';
import type { Block } from '../blocks.js';
import { httpUrlSchema, idSchema, linkUrlSchema, listOf, text } from './common.js';

export const openPageActionSchema = z.strictObject({ type: z.literal('open_page'), url: linkUrlSchema, newTab: z.boolean() });
export const startFlowActionSchema = z.strictObject({ type: z.literal('start_flow'), flowId: idSchema });

export const buttonActionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('next') }),
  z.strictObject({ type: z.literal('done') }),
  z.strictObject({ type: z.literal('close') }),
  openPageActionSchema,
  startFlowActionSchema,
]);

// `videoseries` and `live_stream` look like video ids but are playlist and channel embeds.
const VIDEO_ID = '(?!videoseries|live_stream)[\\w-]{11}';
const YOUTUBE = new RegExp(
  '^https://(?:' +
    `(?:www\\.|m\\.)?youtube\\.com/watch\\?(?:[^#\\s]*&)?v=${VIDEO_ID}(?:[&#]\\S*)?` +
    `|(?:(?:www\\.|m\\.)?youtube\\.com/(?:embed|shorts|live)|(?:www\\.)?youtube-nocookie\\.com/embed|youtu\\.be)/${VIDEO_ID}/?(?:[?#]\\S*)?` +
    ')$',
);

export const youtubeUrlSchema = z.string().max(500).regex(YOUTUBE, 'Use the address of a YouTube video');

export const blockSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('heading'), id: idSchema, text: text(200) }),
  z.strictObject({ type: z.literal('text'), id: idSchema, text: text(4000) }),
  z.strictObject({ type: z.literal('image'), id: idSchema, url: httpUrlSchema, alt: z.string().max(200) }),
  z.strictObject({ type: z.literal('video'), id: idSchema, url: youtubeUrlSchema }),
  z.strictObject({
    type: z.literal('button'),
    id: idSchema,
    label: text(60),
    style: z.enum(['primary', 'secondary']),
    action: buttonActionSchema,
  }),
  z.strictObject({ type: z.literal('divider'), id: idSchema }),
]);

export const tourBlocksSchema = listOf(blockSchema, 1, 20);

export const hasButton = (blocks: Block[], ...types: string[]) =>
  blocks.some((b) => b.type === 'button' && types.includes(b.action.type));

/** A button that opens a page in place of this one. `mailto:` and `tel:` open another app and leave the page as it is. */
export const leavesPage = (blocks: Block[]) =>
  blocks.some((b) => b.type === 'button' && b.action.type === 'open_page' && !b.action.newTab && !/^(?:mailto|tel):/i.test(b.action.url));

/** A button that goes on, ends the flow or leaves the page. */
export const hasWayOn = (blocks: Block[]) => hasButton(blocks, 'next', 'done', 'close', 'start_flow') || leavesPage(blocks);

/** Blocks outside a tour, where there is no next step. */
export const blocksSchema = tourBlocksSchema.refine((blocks) => !hasButton(blocks, 'next'), 'Only tours have a next step');
