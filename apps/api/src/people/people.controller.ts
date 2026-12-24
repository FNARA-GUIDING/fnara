import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import type { AttributeDefinition, PeopleFilters, PeoplePage, PeopleQuery, PersonCheck, PersonCheckQuery, PersonProfile } from '@fnara/contracts';
import { peopleFiltersSchema, peopleQuerySchema, personCheckQuerySchema } from '@fnara/contracts/schemas';
import type { Response } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { CurrentProjectId } from '../access/access.js';
import { PeopleService } from './people.service.js';
import { PersonCheckService } from './person-check.service.js';

const Id = (name: string) => Param(name, { schema: z.guid().toLowerCase() });

@Controller('v1/projects/:projectId/people')
export class PeopleController {
  constructor(
    private readonly people: PeopleService,
    private readonly checks: PersonCheckService,
  ) {}

  @Post('search')
  @HttpCode(200)
  search(@CurrentProjectId() projectId: string, @Body({ schema: peopleQuerySchema }) query: PeopleQuery): Promise<PeoplePage> {
    return this.people.list(projectId, query);
  }

  /** The same people as `search`, all of them, as CSV. */
  @Post('export')
  @HttpCode(200)
  async export(@CurrentProjectId() projectId: string, @Body({ schema: peopleFiltersSchema }) filters: PeopleFilters, @Res() response: Response): Promise<void> {
    const parts = await this.people.export(projectId, filters);
    response.set({ 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="people.csv"' });
    try {
      // On an error halfway this cuts the connection, so that nobody takes half a file for all of it.
      await pipeline(Readable.from(parts), response);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error;
      // The person stopped the download.
    }
  }

  @Get('attributes')
  attributes(@CurrentProjectId() projectId: string): Promise<AttributeDefinition[]> {
    return this.people.attributes(projectId);
  }

  @Get(':personId')
  profile(@CurrentProjectId() projectId: string, @Id('personId') id: string): Promise<PersonProfile> {
    return this.people.profile(projectId, id);
  }

  @Delete(':personId')
  @HttpCode(204)
  delete(@CurrentProjectId() projectId: string, @Id('personId') id: string): Promise<void> {
    return this.people.delete(projectId, id);
  }

  @Get(':personId/guides/:guideId/check')
  check(
    @CurrentProjectId() projectId: string,
    @Id('personId') id: string,
    @Id('guideId') guideId: string,
    @Query({ schema: personCheckQuerySchema }) { url }: PersonCheckQuery,
  ): Promise<PersonCheck> {
    return this.checks.check(projectId, id, guideId, url);
  }

  @Post(':personId/guides/:guideId/reset')
  @HttpCode(204)
  reset(@CurrentProjectId() projectId: string, @Id('personId') id: string, @Id('guideId') guideId: string): Promise<void> {
    return this.people.resetGuide(projectId, id, guideId);
  }
}
