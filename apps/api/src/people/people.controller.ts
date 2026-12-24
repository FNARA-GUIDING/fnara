import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import type { AttributeDefinition, EventDefinition, PeopleFilters, PeoplePage, PeopleQuery, PersonCheck, PersonCheckQuery, PersonProfile } from '@fnara/contracts';
import { peopleFiltersSchema, peopleQuerySchema, personCheckQuerySchema } from '@fnara/contracts/schemas';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentProjectId } from '../access/access.js';
import { sendCsv } from '../http/csv.js';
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
    await sendCsv(response, 'people.csv', await this.people.export(projectId, filters));
  }

  @Get('attributes')
  attributes(@CurrentProjectId() projectId: string): Promise<AttributeDefinition[]> {
    return this.people.attributes(projectId);
  }

  @Get('events')
  events(@CurrentProjectId() projectId: string): Promise<EventDefinition[]> {
    return this.people.events(projectId);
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
