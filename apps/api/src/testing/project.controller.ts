import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Database } from '../database.js';
import { OwnerOnly, Public } from '../access/access.js';

const guideSchema = z.object({ name: z.string().min(1), steps: z.array(z.object({ title: z.string() })) });

/** Routes like the ones that later features add. */
@Controller('v1/projects/:projectId')
export class ProjectController {
  constructor(private readonly db: Database) {}

  @OwnerOnly()
  @Post('owners')
  owners() {
    return { ok: true };
  }

  @Public()
  @Get('public')
  notReallyPublic() {
    return { ok: true };
  }

  @Post('guides')
  create(@Body({ schema: guideSchema }) guide: z.infer<typeof guideSchema>) {
    return guide;
  }

  @Get('guides')
  list(@Query('page', { schema: z.coerce.number().int() }) page: number) {
    return { page };
  }

  @Get('guides/:guideId')
  one(@Param('guideId', { schema: z.guid() }) guideId: string) {
    return { guideId };
  }

  @Post('text')
  text(@Body({ schema: guideSchema }) { name }: z.infer<typeof guideSchema>) {
    return this.db.query('select $1::text as name', [name]);
  }

  @Post('json')
  json(@Body({ schema: guideSchema }) guide: z.infer<typeof guideSchema>) {
    return this.db.query('select $1::jsonb as guide', [JSON.stringify(guide)]);
  }

  @Post('unchecked')
  unchecked(@Body() body: unknown) {
    return body;
  }
}

/** The project under another name: the check would be skipped. */
@Public()
@Controller(['v1/projects/:id/misnamed', 'v2/projects{/:id}', 'v3/projects/p-:id', 'v4/projects/{*rest}'])
export class MisnamedController {
  @Get()
  open() {
    return { ok: true };
  }
}
