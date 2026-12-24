import { describe, expect, it } from 'vitest';
import fixture from '../../fixtures/release.json' with { type: 'json' };
import type { Flow, FlowType, Release } from '../index.js';
import { releaseSchema, themeSchema } from './index.js';

/** Changes a copy of the fixture and returns the paths of the problems. */
function problems(change: (release: Release) => void): string[] {
  const release = JSON.parse(JSON.stringify(fixture)) as Release;
  change(release);
  return releaseSchema.safeParse(release).error?.issues.map((i) => i.path.join('.')) ?? [];
}

function get<T extends FlowType>(release: Release, type: T): Extract<Flow, { type: T }> {
  return release.flows.find((f) => f.type === type) as Extract<Flow, { type: T }>;
}

const dropTexts = (r: Release) => r.languages.translations.forEach((t) => { t.texts = {}; });
const step = (r: Release, i: number) => get(r, 'tour').content.steps[i]!;

describe('release', () => {
  it('refuses another schema version', () => {
    expect(problems((r) => Object.assign(r, { schemaVersion: 2 }))).toEqual(['schemaVersion']);
  });

  it('refuses fields that are not in the contract, at any depth', () => {
    expect(problems((r) => Object.assign(r, { drafts: [] }))).toHaveLength(1);
    expect(problems((r) => Object.assign(r.flows[0]!, { internalNote: 'x' }))).toHaveLength(1);
    expect(problems((r) => Object.assign(step(r, 0), { editedBy: 'someone@example.com' }))).toHaveLength(1);
  });

  it('refuses repeated ids', () => {
    expect(problems((r) => r.flows.push(r.flows[0]!))).toEqual(['flows']);
    expect(problems((r) => get(r, 'tour').content.steps.push(step(r, 0)))).toEqual(['flows.0.content.steps']);
  });

  it('refuses links to flows that are not live', () => {
    const paths = problems((r) => { r.flows = r.flows.filter((f) => f.type !== 'tour'); dropTexts(r); });
    expect(paths).toEqual([
      'flows.0.content.items.0.action.flowId',
      'flows.0.content.items.0.doneWhen.flowId',
      'flows.5.content.sections.0.items.0.flowId',
      'updates.0.blocks.1.action.flowId',
    ]);
  });

  it('refuses a checklist section that shows another type', () => {
    expect(problems((r) => Object.assign(get(r, 'resource_center').content.sections[1]!, { flowId: 'welcome-tour' }))).toEqual([
      'flows.6.content.sections.1.flowId',
    ]);
  });

  it('refuses a second resource center', () => {
    expect(problems((r) => r.flows.push({ ...get(r, 'resource_center'), id: 'other' }))).toEqual(['flows']);
  });

  it('refuses a translation without a text to translate, or of an address', () => {
    const translate = (key: string) => problems((r) => { r.languages.translations[0]!.texts = { [key]: 'x' }; });
    expect(translate('flows.welcome-tour.content.steps.hello.blocks.title.text')).toEqual([]);
    expect(translate('flows.gone.content.title')).toHaveLength(1);
    expect(translate('flows.welcome-tour.content.steps.0.blocks.title.text')).toHaveLength(1);
    expect(translate('flows.welcome-tour.content.steps.hello.blocks.intro.url')).toHaveLength(1);
    expect(translate('flows.welcome-tour.content')).toHaveLength(1);
  });

  it('refuses a __proto__ key in the texts', () => {
    expect(problems((r) => { r.languages.translations[0]!.texts = JSON.parse('{ "__proto__": "x" }'); })).toEqual([
      'languages.translations.0.texts',
    ]);
  });

  it('refuses a language that is there twice', () => {
    expect(problems((r) => { r.languages.translations[0]!.code = 'en'; })).toContain('languages.translations');
    expect(problems((r) => { r.languages.translations[0]!.code = 'EN'; })).toContain('languages.translations');
  });

  it('checks the article index', () => {
    expect(problems((r) => { r.articles.items[0]!.collectionId = 'gone'; })).toEqual(['articles.items.0.collectionId']);
    expect(problems((r) => { r.articles.items[1]!.files = {}; })).toEqual(['articles.items.1.files']);
    expect(problems((r) => { r.articles.items[1]!.files.de = 'https://cdn.example.com/x'; })).toEqual(['articles.items.1.files.de']);
    expect(problems((r) => { r.articles.searchFiles = {}; })).toEqual(['articles.searchFiles']);
    expect(problems((r) => { r.articles.collections[0]!.parentId = 'projects'; })).toHaveLength(2);
  });

  it('refuses a font that could end the style rule', () => {
    expect(problems((r) => { r.theme.fontFamily = 'Inter; } body { display: none'; })).toEqual(['theme.fontFamily']);
  });

  it('checks the list of fonts', () => {
    const ok = (fontFamily: string) => themeSchema.safeParse({ accentColor: '#112233', fontFamily, radius: 8 }).success;
    for (const fonts of ['Inter', 'Open Sans, sans-serif', `"Exo 2", 'Noto Sans',-apple-system`]) expect(ok(fonts)).toBe(true);
    for (const fonts of ['"Inter', `"Inter', serif`, ' ', '" "', ',,,', 'Inter,', 'Exo 2']) expect(ok(fonts)).toBe(false);
  });
});

describe('flows', () => {
  it('a step without an element must be centered and move on with a button', () => {
    expect(problems((r) => { delete step(r, 1).element; })).toEqual(['flows.0.content.steps.1.element']);
    expect(problems((r) => { step(r, 0).advance = { type: 'click' }; })).toEqual(['flows.0.content.steps.0.element']);
  });

  it('a step that moves on with a button needs one', () => {
    expect(problems((r) => { step(r, 0).blocks = step(r, 0).blocks.filter((b) => b.type !== 'button'); dropTexts(r); })).toEqual([
      'flows.0.content.steps.0.blocks',
    ]);
  });

  it('a button that opens a new tab does not move a step on', () => {
    const blocks = (newTab: boolean) => problems((r) => {
      step(r, 0).blocks = [{ type: 'button', id: 'b', label: 'Docs', style: 'primary', action: { type: 'open_page', url: '/docs', newTab } }];
      dropTexts(r);
    });
    expect(blocks(true)).toEqual(['flows.0.content.steps.0.blocks']);
    expect(blocks(false)).toEqual([]);
  });

  it('a step shown in the center when its element is missing needs a button', () => {
    const center = (type: 'done' | undefined) => problems((r) => {
      Object.assign(step(r, 1), { advance: { type: 'click' }, onMissing: 'center' });
      step(r, 1).blocks = [{ type: 'text', id: 't', text: 'Click it' }];
      if (type) step(r, 1).blocks.push({ type: 'button', id: 'b', label: 'Go', style: 'primary', action: { type } });
      dropTexts(r);
    });
    expect(center(undefined)).toEqual(['flows.0.content.steps.1.blocks']);
    expect(center('done')).toEqual([]);
  });

  it('a checklist item cannot wait for its own checklist or a resource center', () => {
    const waitFor = (type: FlowType) => problems((r) => {
      get(r, 'checklist').content.items[0]!.doneWhen = { type: 'flow_completed', flowId: get(r, type).id };
    });
    expect(waitFor('survey')).toEqual([]);
    expect(waitFor('checklist')).toEqual(['flows.1.content.items.0.doneWhen.flowId']);
    expect(waitFor('resource_center')).toEqual(['flows.1.content.items.0.doneWhen.flowId']);
  });

  it('a banner may stay without a way to close it', () => {
    expect(problems((r) => {
      const banner = r.flows.find((f) => f.type === 'announcement' && f.content.format === 'banner') as Extract<Flow, { type: 'announcement' }>;
      banner.content.dismissible = false;
      banner.content.blocks = [{ type: 'text', id: 't', text: 'We are down' }];
      dropTexts(r);
    })).toEqual([]);
  });

  it('a message always has a way out', () => {
    expect(problems((r) => { get(r, 'announcement').content.dismissible = false; })).toEqual([]);
    expect(problems((r) => { const c = get(r, 'announcement').content; c.dismissible = false; c.blocks = c.blocks.slice(0, 2); })).toEqual([
      'flows.2.content.dismissible',
    ]);
  });

  it('a survey needs 1 to 20 questions and known rating points', () => {
    const questions = (n: number) => problems((r) => {
      get(r, 'survey').content.questions = Array.from({ length: n }, (_, i) => ({ id: `q${i}`, type: 'text', title: 'Why?', required: false }));
      dropTexts(r);
    });
    expect(questions(20)).toEqual([]);
    expect(questions(0)).toHaveLength(1);
    expect(questions(21)).toHaveLength(1);
    expect(problems((r) => Object.assign(get(r, 'survey').content.questions[1]!, { points: 6 }))).toHaveLength(1);
  });
});
