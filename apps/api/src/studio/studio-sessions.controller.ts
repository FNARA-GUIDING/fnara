import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import type { SetStudioElement, StartStudio, StudioGuide, StudioSession, StudioSessionRequest } from '@fnara/contracts';
import { setStudioElementSchema, startStudioSchema, studioSessionRequestSchema } from '@fnara/contracts/schemas';
import type { Request } from 'express';
import { Public } from '../access/access.js';
import { SdkProjectId } from '../sdk/sdk-access.js';
import { StudioSessions } from './studio-sessions.service.js';

/** The SDK guard has checked the key, the website and the limits. */
@Public()
@Controller('sdk/studio')
export class StudioSessionsController {
  constructor(private readonly sessions: StudioSessions) {}

  @Post('start')
  @HttpCode(200)
  start(@SdkProjectId() projectId: string, @Req() request: Request, @Body({ schema: startStudioSchema }) { token }: StartStudio): Promise<StudioSession> {
    return this.sessions.start({ projectId, origin: request.get('origin')! }, token, request.ip);
  }

  @Post('guide')
  @HttpCode(200)
  guide(@SdkProjectId() projectId: string, @Req() request: Request, @Body({ schema: studioSessionRequestSchema }) { session }: StudioSessionRequest): Promise<StudioGuide> {
    return this.sessions.read({ projectId, origin: request.get('origin')! }, session);
  }

  @Post('element')
  @HttpCode(200)
  element(@SdkProjectId() projectId: string, @Req() request: Request, @Body({ schema: setStudioElementSchema }) { session, element }: SetStudioElement): Promise<StudioGuide> {
    return this.sessions.setElement({ projectId, origin: request.get('origin')! }, session, element);
  }

  @Post('end')
  @HttpCode(204)
  end(@SdkProjectId() projectId: string, @Req() request: Request, @Body({ schema: studioSessionRequestSchema }) { session }: StudioSessionRequest): Promise<void> {
    return this.sessions.end({ projectId, origin: request.get('origin')! }, session);
  }
}
