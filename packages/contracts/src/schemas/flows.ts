import { z } from 'zod';
import { blocksSchema, hasButton, hasWayOn, openPageActionSchema, startFlowActionSchema, tourBlocksSchema } from './blocks.js';
import { eventNameSchema, idSchema, linkUrlSchema, listOf, text } from './common.js';
import { elementTargetSchema } from './element.js';
import { targetingSchema } from './targeting.js';

export const sizeSchema = z.enum(['small', 'medium', 'large']);
export const sideSchema = z.enum(['top', 'right', 'bottom', 'left']);
export const cornerSchema = z.enum(['bottom-left', 'bottom-right']);

export const stepAdvanceSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('button') }),
  z.strictObject({ type: z.literal('click') }),
  z.strictObject({ type: z.literal('hover') }),
  z.strictObject({ type: z.literal('input'), minLength: z.number().int().min(1).max(500) }),
]);

export const tourStepSchema = z
  .strictObject({
    id: idSchema,
    blocks: tourBlocksSchema,
    element: elementTargetSchema.optional(),
    placement: z.enum(['auto', ...sideSchema.options, 'center']),
    size: sizeSchema,
    dim: z.boolean(),
    advance: stepAdvanceSchema,
    onMissing: z.enum(['wait', 'skip', 'center']),
    reveal: z.strictObject({ action: z.enum(['hover', 'click']), element: elementTargetSchema }).optional(),
    skipWhen: z.strictObject({ is: z.enum(['present', 'absent']), element: elementTargetSchema }).optional(),
  })
  .refine((s) => s.element || (s.placement === 'center' && s.advance.type === 'button'), {
    path: ['element'],
    message: 'Only a centered step that moves on with a button can do without an element',
  })
  .refine((s) => s.advance.type !== 'button' || hasWayOn(s.blocks), {
    path: ['blocks'],
    message: 'Add a button that goes to the next step or ends the tour. One that opens a new tab, an email or a phone call is not enough',
  })
  .refine((s) => s.advance.type === 'button' || s.onMissing !== 'center' || hasWayOn(s.blocks), {
    path: ['blocks'],
    message: 'Add a button that goes to the next step or ends the tour, for when the element is missing',
  });

export const tourContentSchema = z.strictObject({
  steps: listOf(tourStepSchema, 1, 50),
  showProgress: z.boolean(),
  showBack: z.boolean(),
});

export const checklistItemSchema = z.strictObject({
  id: idSchema,
  title: text(200),
  text: text(1000).optional(),
  action: z.discriminatedUnion('type', [z.strictObject({ type: z.literal('none') }), openPageActionSchema, startFlowActionSchema]),
  doneWhen: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('item_clicked') }),
    z.strictObject({ type: z.literal('event'), name: eventNameSchema }),
    z.strictObject({ type: z.literal('flow_completed'), flowId: idSchema }),
    z.strictObject({ type: z.literal('element_clicked'), element: elementTargetSchema }),
  ]),
});

export const checklistContentSchema = z.strictObject({
  title: text(200),
  text: text(1000).optional(),
  corner: cornerSchema,
  items: listOf(checklistItemSchema, 1, 30),
  finishedMessage: text(500),
});

export const announcementContentSchema = z.discriminatedUnion('format', [
  z
    .strictObject({ format: z.literal('modal'), size: sizeSchema, dismissible: z.boolean(), blocks: blocksSchema })
    .refine((m) => m.dismissible || hasButton(m.blocks, 'done', 'close', 'start_flow'), {
      path: ['dismissible'],
      message: 'A message that cannot be closed needs a button that ends it',
    }),
  z.strictObject({
    format: z.literal('banner'),
    position: z.enum(['top', 'bottom']),
    mode: z.enum(['over', 'push']),
    color: z.enum(['brand', 'info', 'success', 'warning', 'danger']),
    dismissible: z.boolean(),
    blocks: blocksSchema,
  }),
]);

export const hotspotSchema = z.strictObject({
  id: idSchema,
  element: elementTargetSchema,
  style: z.enum(['dot', 'icon']),
  side: sideSchema,
  openOn: z.enum(['hover', 'click']),
  keepAfterOpen: z.boolean(),
  blocks: blocksSchema,
});

export const hotspotContentSchema = z.strictObject({ hotspots: listOf(hotspotSchema, 1, 30) });

const question = { id: idSchema, title: text(300), text: text(1000).optional(), required: z.boolean() };
const scaleLabels = { lowLabel: text(60).optional(), highLabel: text(60).optional() };

export const npsQuestionSchema = z.strictObject({ ...question, ...scaleLabels, type: z.literal('nps') });

export const ratingQuestionSchema = z.strictObject({
  ...question,
  ...scaleLabels,
  type: z.literal('rating'),
  points: z.literal([3, 4, 5, 7, 10]),
});

export const choiceQuestionSchema = z.strictObject({
  ...question,
  type: z.enum(['single_choice', 'multiple_choice']),
  options: listOf(z.strictObject({ id: idSchema, label: text(200) }), 2, 20),
});

export const textQuestionSchema = z.strictObject({ ...question, type: z.literal('text') });

export const surveyQuestionSchema = z.discriminatedUnion('type', [
  npsQuestionSchema,
  ratingQuestionSchema,
  choiceQuestionSchema,
  textQuestionSchema,
]);

export const surveyContentSchema = z.strictObject({
  questions: listOf(surveyQuestionSchema, 1, 20),
  thankYou: text(1000),
});

export const contactActionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('email'), address: z.email() }),
  z.strictObject({ type: z.literal('link'), url: linkUrlSchema }),
  z.strictObject({ type: z.literal('event'), name: eventNameSchema }),
]);

const section = { id: idSchema, title: text(120) };
const sectionItem = { id: idSchema, title: text(120), text: text(300).optional() };

export const resourceSectionSchema = z.discriminatedUnion('type', [
  z.strictObject({
    ...section,
    type: z.literal('flows'),
    items: listOf(z.strictObject({ ...sectionItem, flowId: idSchema }), 1, 30),
  }),
  z.strictObject({ ...section, type: z.literal('checklist'), flowId: idSchema }),
  z.strictObject({ ...section, type: z.literal('articles') }),
  z.strictObject({ ...section, type: z.literal('updates') }),
  z.strictObject({
    ...section,
    type: z.literal('links'),
    items: listOf(z.strictObject({ ...sectionItem, url: linkUrlSchema, newTab: z.boolean() }), 1, 30),
  }),
  z.strictObject({
    ...section,
    type: z.literal('contact'),
    text: text(500).optional(),
    buttonLabel: text(60),
    action: contactActionSchema,
  }),
]);

export const resourceCenterContentSchema = z.strictObject({
  title: text(120),
  subtitle: text(300).optional(),
  search: z.boolean(),
  tabs: z.boolean(),
  button: z.strictObject({ label: text(40), corner: cornerSchema }),
  sections: listOf(resourceSectionSchema, 1, 20),
});

const flow = { id: idSchema, version: z.number().int().positive(), targeting: targetingSchema };

export const tourFlowSchema = z.strictObject({ ...flow, type: z.literal('tour'), content: tourContentSchema });
export const checklistFlowSchema = z.strictObject({ ...flow, type: z.literal('checklist'), content: checklistContentSchema });
export const announcementFlowSchema = z.strictObject({ ...flow, type: z.literal('announcement'), content: announcementContentSchema });
export const hotspotFlowSchema = z.strictObject({ ...flow, type: z.literal('hotspot'), content: hotspotContentSchema });
export const surveyFlowSchema = z.strictObject({ ...flow, type: z.literal('survey'), content: surveyContentSchema });
export const resourceCenterFlowSchema = z.strictObject({
  ...flow,
  type: z.literal('resource_center'),
  content: resourceCenterContentSchema,
});

export const flowSchema = z.discriminatedUnion('type', [
  tourFlowSchema,
  checklistFlowSchema,
  announcementFlowSchema,
  hotspotFlowSchema,
  surveyFlowSchema,
  resourceCenterFlowSchema,
]);

export const flowTypeSchema = z.enum(['tour', 'checklist', 'announcement', 'hotspot', 'survey', 'resource_center']);
