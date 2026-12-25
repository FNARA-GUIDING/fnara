import { isDeepStrictEqual } from 'node:util';
import type { GuideTranslations, Language, TranslatedLine } from '@fnara/contracts';
import { textAt, textsOf } from '@fnara/contracts/schemas';
import type { Queryable } from '../database.js';
import { ApiError } from '../http/api-error.js';
import type { ContentKind } from './items.js';

/** Language code to texts, as in a version. */
export type Texts = Record<string, Record<string, string>>;
type Lines = Record<string, TranslatedLine>;

/** For `content_items i`: the texts to publish, as a version keeps them. Without empty texts and languages. */
export const TRANSLATED = `(
  select coalesce(jsonb_object_agg(t.language, l.texts), '{}')
  from content_translations t, lateral (
    select jsonb_object_agg(key, value -> 'text') as texts from jsonb_each(t.texts) where value ->> 'text' ~ '\\S'
  ) l
  where t.project_id = i.project_id and t.item_id = i.id and l.texts is not null
)`;

/** For `content_items i`: such texts, in the languages that people can get. The main one is in the draft, and a removed one is not shown. */
export const IN_USE = (translations: string) => `(
  select coalesce(jsonb_object_agg(u.key, u.value), '{}')
  from jsonb_each(${translations}) u join project_languages l on l.project_id = i.project_id and l.code = u.key and not l.is_main
  where u.value <> '{}'
)`;

/** For `content_items i` and its live version. */
export const TRANSLATIONS_WAIT = (live: string) => `${IN_USE(TRANSLATED)} <> ${IN_USE(`${live}.translations`)}`;

/** A body in the place it has in a release, so that the keys of its texts lead there. */
const ROOTS: Record<ContentKind, (item: { id: string }) => object> = {
  guide: (item) => ({ flows: [item] }),
  article: (item) => ({ articles: { items: [item] } }),
  update: (item) => ({ updates: [item] }),
};

export async function loadTranslations(db: Queryable, projectId: string, id: string): Promise<GuideTranslations> {
  const [main] = await db.query<Language>('select code, direction from project_languages where project_id = $1 and is_main', [projectId]);
  return { main: main!, languages: await loadLanguages(db, projectId, id) };
}

/** Without the main one. */
const loadLanguages = (db: Queryable, projectId: string, id: string) =>
  db.query<GuideTranslations['languages'][number]>(
    `select l.code, l.direction, coalesce(t.texts, '{}') as lines
     from project_languages l left join content_translations t on t.project_id = l.project_id and t.language = l.code and t.item_id = $2
     where l.project_id = $1 and not l.is_main order by l.position, l.code`,
    [projectId, id],
  );

/** Until the transaction ends, no language is removed. */
const keepLanguages = (tx: Queryable, projectId: string) => tx.query('select from project_languages where project_id = $1 order by code for key share', [projectId]);

/** On an item that is locked. The lines that are not named stay. */
export async function saveLines(tx: Queryable, projectId: string, kind: ContentKind, id: string, language: string, changed: Lines): Promise<void> {
  // Keeps the language until the transaction ends.
  const [known] = await tx.query('select from project_languages where project_id = $1 and code = $2 and not is_main for key share', [projectId, language]);
  if (!known) throw new ApiError('not_found', 'This is not a language to translate to. A teammate may have changed the languages of the workspace.');
  const [item] = await tx.query<{ draft: object; lines: Lines | null }>(
    // The cover of an update is part of its draft, but in columns.
    `select i.draft || case when p.cover_asset_id is null then '{}' else jsonb_build_object('cover', jsonb_build_object('alt', p.cover_alt)) end as draft, t.texts as lines
     from content_items i left join product_updates p on p.id = i.id left join content_translations t on t.item_id = i.id and t.language = $3
     where i.project_id = $1 and i.id = $2`,
    [projectId, id, language],
  );
  const inDraft = new Set(textsOf(ROOTS[kind]({ ...item!.draft, id }), '').map(([key]) => key.slice(1)));
  const lines = { ...item!.lines };
  for (const [key, { text, source }] of Object.entries(changed)) {
    if (!/\S/.test(text)) delete lines[key];
    // A teammate may have deleted what is being translated.
    else if (inDraft.has(key)) lines[key] = { text, source };
  }
  await replaceLines(tx, projectId, id, language, lines);
}

/** For a copy with the same draft. The id of the item is part of each key. */
export async function copyTranslations(tx: Queryable, projectId: string, from: string, to: string): Promise<void> {
  await keepLanguages(tx, projectId);
  await tx.query(
    `insert into content_translations (project_id, item_id, language, texts)
     select t.project_id, $3::uuid, t.language, l.texts
     from content_translations t, lateral (select jsonb_object_agg(replace(key, t.item_id::text, $3::uuid::text), value) as texts from jsonb_each(t.texts)) l
     where t.project_id = $1 and t.item_id = $2 and l.texts is not null`,
    [projectId, from, to],
  );
}

/** Puts the live texts back, on an item that is locked. A line that is the same keeps what it was translated from. */
export async function discardTranslations(tx: Queryable, projectId: string, kind: ContentKind, id: string): Promise<void> {
  await keepLanguages(tx, projectId);
  const [live] = await tx.query<{ body: object; translations: Texts }>(
    `select v.body, ${IN_USE('v.translations')} as translations from content_items i join content_versions v on v.id = i.live_version_id where i.project_id = $1 and i.id = $2`,
    [projectId, id],
  );
  const root = ROOTS[kind]({ ...live!.body, id });
  for (const { code, lines } of await loadLanguages(tx, projectId, id)) {
    const before = Object.entries(live!.translations[code] ?? {}).map(([key, text]): [string, TranslatedLine] => {
      const line = Object.hasOwn(lines, key) ? lines[key] : undefined;
      return [key, line?.text === text ? line : { text, source: textAt(root, key) ?? '' }];
    });
    await replaceLines(tx, projectId, id, code, Object.fromEntries(before));
  }
}

async function replaceLines(tx: Queryable, projectId: string, id: string, language: string, lines: Lines): Promise<void> {
  if (Object.keys(lines).length === 0) {
    await tx.query('delete from content_translations where project_id = $1 and item_id = $2 and language = $3', [projectId, id, language]);
    return;
  }
  await tx.query(
    `insert into content_translations (project_id, item_id, language, texts) values ($1, $2, $3, $4)
     on conflict (item_id, language) do update set texts = excluded.texts, updated_at = now()`,
    [projectId, id, language, JSON.stringify(lines)],
  );
}

const NAMES = new Intl.DisplayNames('en', { type: 'language' });

/** Which languages have other texts, as a sentence. */
export function changedLanguages(before: Texts, after: Texts): string[] {
  const codes = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((code) => !isDeepStrictEqual(before[code] ?? {}, after[code] ?? {}));
  return codes.length > 0 ? [`Changed the translation: ${codes.map(nameOf).sort().join(', ')}`] : [];
}

/** The code itself when it is not a real one. */
function nameOf(code: string): string {
  try {
    return NAMES.of(code) ?? code;
  } catch {
    return code;
  }
}
