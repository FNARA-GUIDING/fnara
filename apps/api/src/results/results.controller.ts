import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import type { GuideResults, Overview, ResultsQuery, SurveyReplies, SurveyRepliesQuery } from '@fnara/contracts';
import { resultsQuerySchema, surveyRepliesQuerySchema } from '@fnara/contracts/schemas';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentProjectId } from '../access/access.js';
import { sendCsv } from '../http/csv.js';
import { ResultsService } from './results.service.js';
import { SurveyRepliesService } from './survey-replies.js';

const GuideId = () => Param('guideId', { schema: z.guid() });

@Controller('v1/projects/:projectId')
export class ResultsController {
  constructor(
    private readonly results: ResultsService,
    private readonly replies: SurveyRepliesService,
  ) {}

  @Get('overview')
  overview(@CurrentProjectId() projectId: string, @Query({ schema: resultsQuerySchema }) { days }: ResultsQuery): Promise<Overview> {
    return this.results.overview(projectId, days);
  }

  @Get('guides/:guideId/results')
  guide(@CurrentProjectId() projectId: string, @GuideId() id: string, @Query({ schema: resultsQuerySchema }) { days }: ResultsQuery): Promise<GuideResults> {
    return this.results.guide(projectId, id, days);
  }

  /** Surveys only, like the file. */
  @Get('guides/:guideId/replies')
  page(@CurrentProjectId() projectId: string, @GuideId() id: string, @Query({ schema: surveyRepliesQuerySchema }) { after }: SurveyRepliesQuery): Promise<SurveyReplies> {
    return this.replies.page(projectId, id, after);
  }

  @Get('guides/:guideId/replies.csv')
  async csv(@CurrentProjectId() projectId: string, @GuideId() id: string, @Res() response: Response): Promise<void> {
    await sendCsv(response, 'replies.csv', await this.replies.csv(projectId, id));
  }
}
