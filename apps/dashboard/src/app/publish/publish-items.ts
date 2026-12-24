import type { ArticleSummary, GuideListItem, UpdateSummary } from '@fnara/contracts';
import type { Api } from '../core/api/api';
import { SAVE_TIMEOUT_MS } from '../guides/guide-editor';
import type { CurrentWorkspace } from '../core/workspaces/current-workspace';
import type { ContentKind, PublishItem } from './publish.types';

/** Every guide, article and update of the workspace. */
export async function loadItems(api: Api, current: CurrentWorkspace, signal?: AbortSignal): Promise<PublishItem[]> {
  const options = { signal, timeout: SAVE_TIMEOUT_MS };
  const [guides, articles, updates] = await Promise.all([
    api.get<GuideListItem[]>(current.apiPath('/guides'), options),
    api.get<ArticleSummary[]>(current.apiPath('/articles'), options),
    api.get<UpdateSummary[]>(current.apiPath('/updates'), options),
  ]);
  const item = (kind: ContentKind, { id, stage, hasUnpublishedChanges, savedAt, savedBy }: ArticleSummary | GuideListItem | UpdateSummary, name: string) => ({
    id,
    kind,
    name: name.trim() || `Untitled ${kind}`,
    stage,
    hasUnpublishedChanges,
    savedAt,
    savedBy,
  });
  return [
    ...guides.map((guide) => ({ ...item('guide', guide, guide.name), type: guide.type })),
    ...articles.map((article) => item('article', article, article.title)),
    ...updates.map((update) => item('update', update, update.title)),
  ];
}

/** Live, with changes that people do not see yet. The same ones as the number in the top bar. */
export const isChanged = ({ stage, hasUnpublishedChanges }: PublishItem) => stage === 'published' && hasUnpublishedChanges;

/** The address of one item in the API. */
export const itemPath = (current: CurrentWorkspace, { kind, id }: Pick<PublishItem, 'kind' | 'id'>) => current.apiPath(`/${kind}s/${id}`);
