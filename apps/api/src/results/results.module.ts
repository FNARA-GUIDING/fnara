import { Module } from '@nestjs/common';
import { ResultsController } from './results.controller.js';
import { ResultsService } from './results.service.js';
import { DEFAULT_SUMMARIZE_EVERY_MS, SUMMARIZE_EVERY_MS, Summarizer } from './summarizer.js';
import { SurveyRepliesService } from './survey-replies.js';

@Module({
  controllers: [ResultsController],
  providers: [{ provide: SUMMARIZE_EVERY_MS, useValue: DEFAULT_SUMMARIZE_EVERY_MS }, ResultsService, Summarizer, SurveyRepliesService],
})
export class ResultsModule {}
