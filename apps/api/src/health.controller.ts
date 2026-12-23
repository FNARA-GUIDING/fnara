import { Controller, Get } from '@nestjs/common';
import { Public } from './access/access.js';

/** Says that the process answers. It does not ask the database. */
@Public()
@Controller('health')
export class HealthController {
  @Get()
  check(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
