import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { PageReaction, ProductUpdate, PublicUpdatesPage } from '@fnara/contracts';
import { languageCodeSchema, pageReactionSchema, updatesPageSlugSchema } from '@fnara/contracts/schemas';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Public } from '../access/access.js';
import { Database } from '../database.js';
import { ENV, type Env } from '../env.js';
import { ApiError } from '../http/api-error.js';
import { loadSettings } from '../releases/live-content.js';
import { keepProject } from '../releases/release-requests.js';
import { RateLimits } from '../sdk/rate-limits.js';
import { Remembered } from '../sdk/remembered.js';
import { Storage } from '../storage.js';
import { loadLiveUpdates } from './live-updates.js';
import { feedOf, languageOf, type PageContent, pageAnswer, updateAnswer } from './public-page.js';
import { saveReaction } from './reactions.js';

const MAX_UPDATES = 1_000;
/** Together with the 30 seconds of `Remembered`, a change is there within a minute. */
const CACHE = 'public, max-age=30';

const Slug = () => Param('slug', { schema: updatesPageSlugSchema });
const languageSchema = z.strictObject({ language: languageCodeSchema.optional() });
type LanguageQuery = z.infer<typeof languageSchema>;

/** The public updates page. No sign-in, and hardly any work for the database however many people read it. */
@Public()
@Controller('v1/updates-pages/:slug')
export class PublicPageController {
  private readonly pages = new Remembered((slug) => this.load(slug));
  private readonly pictureUrl = (key: string) => this.storage.publicUrl('assets', key);

  constructor(
    private readonly db: Database,
    private readonly storage: Storage,
    private readonly limits: RateLimits,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get()
  async page(@Slug() slug: string, @Query({ schema: languageSchema }) query: LanguageQuery, @Res({ passthrough: true }) response: Response): Promise<PublicUpdatesPage> {
    const page = await this.read(slug);
    const language = languageOf(page, query.language);
    response.set('cache-control', CACHE);
    return pageAnswer(page, language, this.pictureUrl);
  }

  /** The newest 30, as RSS. */
  @Get('feed.xml')
  async feed(@Slug() slug: string, @Query({ schema: languageSchema }) query: LanguageQuery, @Res({ passthrough: true }) response: Response): Promise<string> {
    const page = await this.read(slug);
    const language = languageOf(page, query.language);
    response.set({ 'cache-control': CACHE, 'content-type': 'application/rss+xml; charset=utf-8' });
    // The first origin is the address of the dashboard, which shows the page.
    return feedOf(page, language, this.pictureUrl, `${this.env.API_CORS_ORIGINS[0] ?? ''}/updates/${slug}`);
  }

  @Get('updates/:updateId')
  async one(
    @Slug() slug: string,
    @Param('updateId', { schema: z.guid().toLowerCase() }) id: string,
    @Query({ schema: languageSchema }) query: LanguageQuery,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ProductUpdate> {
    const page = await this.read(slug);
    const update = updateAnswer(page, id, languageOf(page, query.language), this.pictureUrl);
    if (!update) throw noUpdate();
    response.set('cache-control', CACHE);
    return update;
  }

  @Post('updates/:updateId/reaction')
  @HttpCode(204)
  async react(
    @Slug() slug: string,
    @Param('updateId', { schema: z.guid().toLowerCase() }) id: string,
    @Body({ schema: pageReactionSchema }) { visitorId, reaction }: PageReaction,
    @Req() request: Request,
  ): Promise<void> {
    const { projectId } = await this.read(slug);
    // Counted apart from the customer's site, so nobody can use up the limits of its people here.
    if (!this.limits.allow(`page ${projectId}`, request.ip, { type: 'anonymous', id: visitorId })) throw new ApiError('too_many_requests');
    const saved = await this.db.transaction(async (tx) => {
      await keepProject(tx, projectId);
      return saveReaction(tx, projectId, id, { visitor_id: visitorId }, reaction);
    });
    if (!saved) throw noUpdate();
  }

  private async read(slug: string): Promise<PageContent> {
    const page = await this.pages.get(slug);
    if (!page) throw new ApiError('not_found', 'This page does not exist, or it is turned off.');
    return page;
  }

  private async load(slug: string): Promise<PageContent | undefined> {
    const [page] = await this.db.query<{ projectId: string; title: string }>('select project_id as "projectId", title from updates_pages where slug = $1 and enabled', [slug]);
    if (!page) return undefined;
    const { theme, languages } = await loadSettings(this.db, page.projectId);
    return {
      ...page,
      theme,
      languages: languages.sort((a, b) => Number(b.isMain) - Number(a.isMain)).map(({ code, direction }) => ({ code, direction })),
      updates: await loadLiveUpdates(this.db, page.projectId, MAX_UPDATES),
    };
  }
}

const noUpdate = () => new ApiError('not_found', 'This update does not exist. It may have been taken off the page.');
