import type { ItemProblems, PublishProblem } from '@fnara/contracts';
import { articleFileSchema, issueWording, releaseSchema } from '@fnara/contracts/schemas';
import { articleFile, type ArticleVersion } from '../articles/article-files.js';
import { assemble, type LiveContent } from './release-builder.js';

/** What is wrong between everything that is live together. `changed`: the ones to blame when it is not about one guide. */
export function contentProblems(content: LiveContent, changed: string[]): ItemProblems[] {
  const { guides, updates, articles } = content;
  const all = [
    ...guides.map((guide) => ({ ...guide, texts: `flows.${guide.id}.` })),
    ...updates.map((update) => ({ ...update, texts: `updates.${update.id}.` })),
    ...articles.map((article) => ({ ...article, texts: `articles.items.${article.id}.` })),
  ];
  const items = new Map<string, ItemProblems>();
  const add = ({ id, name }: { id: string; name: string }, path: PropertyKey[], message: string) => {
    if (!items.has(id)) items.set(id, { itemId: id, name, problems: [] });
    items.get(id)!.problems.push({ path: path.join('.'), message });
  };

  const centers = guides.filter(({ type }) => type === 'resource_center');
  for (const center of centers.filter(({ id }) => changed.includes(id))) {
    const other = centers.find((one) => one !== center);
    if (other) add(center, [], `Only one resource center can be live, and "${other.name}" is one too. Pause one of them.`);
  }

  // The number is not known yet, and any will do.
  const release = assemble(content, 1);
  const live = new Set(guides.map(({ id }) => id));
  for (const issue of releaseSchema.safeParse(release).error?.issues ?? []) {
    const { path } = issue;
    // The builder takes out links to paused guides. Each draft was checked for the others.
    if (path.at(-1) === 'flowId' && !live.has(valueAt(release, path) as string)) continue;
    const [top, index] = path;
    if (top === 'flows' && typeof index === 'number') add(guides[index]!, path.slice(2), issueWording(issue));
    else if (top === 'updates' && typeof index === 'number') add(updates[index]!, path.slice(2), issueWording(issue));
    else if (top === 'articles' && index === 'items' && typeof path[2] === 'number') add(articles[path[2]]!, path.slice(3), issueWording(issue));
    // `languages.translations.0.texts.flows.<id>.content...`
    else if (top === 'languages') all.filter(({ texts }) => String(path[4]).startsWith(texts)).forEach((item) => add(item, [], `A translation is wrong: ${issueWording(issue)}`));
    else if (centers.length < 2) all.filter(({ id }) => changed.includes(id)).forEach((item) => add(item, [], issueWording(issue)));
  }
  return [...items.values()];
}

/** What is wrong with the files that this version of an article gives, one for each language. */
export function articleProblems({ itemId, body, translations }: ArticleVersion): PublishProblem[] {
  const inFile = (texts?: Record<string, string>) => articleFileSchema.safeParse(articleFile(itemId, body, texts)).error?.issues ?? [];
  return [
    ...inFile().map((issue) => ({ path: issue.path.join('.'), message: issueWording(issue) })),
    ...Object.values(translations).flatMap(inFile).map((issue) => ({ path: issue.path.join('.'), message: `A translation is wrong: ${issueWording(issue)}` })),
  ];
}

const valueAt = (value: unknown, path: PropertyKey[]) => path.reduce((inside, key) => (inside as Record<PropertyKey, unknown> | undefined)?.[key], value);
