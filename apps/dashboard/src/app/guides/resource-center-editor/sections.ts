import type { ContactAction, GuideSummary, ResourceSection } from '@fnara/contracts';
import { resourceSectionSchema } from '@fnara/contracts/schemas';
import { newId } from '../../core/new-id';
import type { IconName } from '../../ui/icon/icons';
import { linkProblem } from '../guide-link/link-problem';
import type { PartKind } from '../part-list/part-list';

export type SectionOf<T extends ResourceSection['type']> = Extract<ResourceSection, { type: T }>;
export type GuideItem = SectionOf<'flows'>['items'][number];
export type LinkItem = SectionOf<'links'>['items'][number];

/** The most that `resourceCenterContentSchema` takes. */
export const MAX_SECTIONS = 20;
/** That `resourceSectionSchema` takes in one section. */
export const MAX_SECTION_ITEMS = 30;

/** `title`: what a new one is called. */
export const SECTION_TYPES: Record<ResourceSection['type'], { label: string; icon: IconName; title: string }> = {
  flows: { label: 'Guides', icon: 'guides', title: 'Guides' },
  checklist: { label: 'Checklist', icon: 'checklist', title: 'Get started' },
  articles: { label: 'Articles', icon: 'book', title: 'Articles' },
  updates: { label: "What's new", icon: 'megaphone', title: "What's new" },
  links: { label: 'Links', icon: 'window', title: 'Links' },
  contact: { label: 'Contact', icon: 'lifeBuoy', title: 'Contact us' },
};

export const newGuideItem = (): GuideItem => ({ id: newId(), flowId: '', title: '' });
export const newLinkItem = (): LinkItem => ({ id: newId(), title: '', url: '', newTab: true });
export const newContactAction = (type: ContactAction['type']): ContactAction => (type === 'email' ? { type, address: '' } : type === 'link' ? { type, url: '' } : { type, name: '' });

export function newSection(type: ResourceSection['type']): ResourceSection {
  const base = { id: newId(), title: SECTION_TYPES[type].title };
  switch (type) {
    case 'flows':
      return { ...base, type, items: [newGuideItem()] };
    case 'links':
      return { ...base, type, items: [newLinkItem()] };
    case 'checklist':
      return { ...base, type, flowId: '' };
    case 'contact':
      return { ...base, type, buttonLabel: 'Write to us', action: newContactAction('email') };
    default:
      return { ...base, type };
  }
}

export const SECTION_KINDS: PartKind<ResourceSection>[] = (Object.keys(SECTION_TYPES) as ResourceSection['type'][]).map((type) => ({
  label: SECTION_TYPES[type].label,
  icon: SECTION_TYPES[type].icon,
  make: () => newSection(type),
}));

export function copySection(section: ResourceSection): ResourceSection {
  const copy = { ...structuredClone(section), id: newId() };
  return 'items' in copy ? ({ ...copy, items: copy.items.map((item) => ({ ...item, id: newId() })) } as ResourceSection) : copy;
}

/** An old draft can have a section that lacks a part. Its lists start empty. */
export function complete<T extends ResourceSection>(section: T): T {
  const whole = { ...newSection(section.type), title: '' };
  return { ...whole, ...('items' in whole && { items: [] }), ...section };
}

export const sectionName = ({ title, type }: ResourceSection): string => title?.trim() || SECTION_TYPES[type].label;

/** In a few words, what stops it from being published, or from being shown. Without `guides`, links to guides are not checked. */
export function sectionProblem(asSaved: ResourceSection, guides?: Pick<GuideSummary, 'id' | 'name' | 'stage'>[]): string | undefined {
  const section = complete(asSaved);
  const issues = resourceSectionSchema.safeParse(section).error?.issues ?? [];
  const isAbout = (field: string) => issues.some(({ path }) => path[0] === field);
  if (isAbout('title')) return 'Title is empty';
  if ('items' in section && !section.items.length) return section.type === 'flows' ? 'Needs a guide' : 'Needs a link';
  if (section.type === 'links' && isAbout('items')) return 'A link is not finished';
  if (section.type === 'contact' && issues.length) return isAbout('buttonLabel') ? 'Button has no text' : 'No way to reach you yet';
  const links = section.type === 'flows' ? section.items.map(({ flowId }) => flowId) : section.type === 'checklist' ? [section.flowId] : [];
  // One that is only empty needs no list of guides.
  const problems = links.map((id) => (!id || guides ? linkProblem(id, guides ?? []) : undefined)).filter((problem) => problem !== undefined);
  const worst = problems.find(({ allowed }) => !allowed);
  if (worst) return worst.short;
  if (issues.length) return section.type === 'flows' ? 'A guide has no title' : 'Not finished';
  return problems[0]?.short;
}
