import type { Block, FlowType, GuideDraft, ResultPart } from '@fnara/contracts';

/** The steps, items, hotspots, questions or sections of a guide, in order. A draft may have parts without a text. */
export function partsOf(type: FlowType, draft: GuideDraft): ResultPart[] {
  switch (type) {
    case 'tour':
      return named('Step', contentOf<'tour'>(draft).steps, ({ blocks }) => firstText(blocks));
    case 'hotspot':
      return named('Hotspot', contentOf<'hotspot'>(draft).hotspots, ({ blocks }) => firstText(blocks));
    case 'checklist':
      return named('Item', contentOf<'checklist'>(draft).items, ({ title }) => title);
    case 'survey':
      return named('Question', contentOf<'survey'>(draft).questions, ({ title }) => title);
    case 'resource_center':
      return named('Section', contentOf<'resource_center'>(draft).sections, ({ title }) => title);
    case 'announcement':
      return [];
  }
}

export const contentOf = <T extends FlowType>(draft: GuideDraft) => (draft as unknown as GuideDraft<T>).content;

export function named<T extends { id: string }>(kind: string, parts: T[], textOf: (part: T) => string | undefined): ResultPart[] {
  return parts.map((part, i) => ({ id: part.id, name: textOf(part)?.trim() || `${kind} ${i + 1}` }));
}

function firstText(blocks: Block[]): string | undefined {
  const texts = blocks.flatMap((block) => (block.type === 'heading' || block.type === 'text' ? [block] : [])).filter(({ text }) => /\S/.test(text));
  return (texts.find(({ type }) => type === 'heading') ?? texts[0])?.text;
}
