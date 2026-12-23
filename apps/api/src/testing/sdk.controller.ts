import { Controller, Post } from '@nestjs/common';
import { Public } from '../access/access.js';
import { SdkProjectId } from '../sdk/sdk-access.js';

/** A route like the ones that receive events. */
@Public()
@Controller('sdk')
export class SdkController {
  /** The projects that got something, in order. */
  readonly stored: string[] = [];

  @Post('events')
  events(@SdkProjectId() projectId: string) {
    this.stored.push(projectId);
    return { projectId };
  }
}
