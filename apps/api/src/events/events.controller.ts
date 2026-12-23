import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import type { EventBatchAnswer, IdentifyAnswer, IdentifyRequest, SdkEvent } from '@fnara/contracts';
import { eventBatchEnvelopeSchema, identifyRequestSchema, sdkEventSchema } from '@fnara/contracts/schemas';
import type { z } from 'zod';
import { Public } from '../access/access.js';
import { ApiError } from '../http/api-error.js';
import { ProjectKeys } from '../keys/project-keys.js';
import { SdkProjectId } from '../sdk/sdk-access.js';
import { EventWriter } from './event-writer.js';
import { People } from './people.js';
import { isSigned } from './signature.js';

/** Events wait in the browser while a site cannot reach us, so old ones are normal. */
const MAX_AGE_MS = 7 * 24 * 3_600_000;
const MAX_AHEAD_MS = 3_600_000;

@Public()
@Controller('sdk')
export class EventsController {
  constructor(
    private readonly keys: ProjectKeys,
    private readonly writer: EventWriter,
    private readonly people: People,
  ) {}

  /** Answers before anything is stored, so a slow database never makes a page wait. */
  @Post('events')
  @HttpCode(202)
  async events(@SdkProjectId() projectId: string, @Body({ schema: eventBatchEnvelopeSchema }) batch: z.infer<typeof eventBatchEnvelopeSchema>): Promise<EventBatchAnswer> {
    await this.checkSignature(projectId, batch.person);
    const events = batch.events.map((event) => sdkEventSchema.safeParse(event).data).filter((event) => event !== undefined && hasGoodClock(event));
    this.writer.add(events.map((event) => ({ projectId, person: batch.person, event: event! })));
    return { accepted: events.length, refused: batch.events.length - events.length };
  }

  @Post('identify')
  @HttpCode(200)
  async identify(@SdkProjectId() projectId: string, @Body({ schema: identifyRequestSchema }) request: IdentifyRequest): Promise<IdentifyAnswer> {
    await this.checkSignature(projectId, request.person);
    // What the person did a moment ago may still be waiting.
    await this.writer.flushSoon();
    return { progress: await this.people.identify(projectId, request.person.id, request.anonymousId, request.traits) };
  }

  /** With a signing secret, a known person needs a signature. Without one, anybody could pretend to be them. */
  private async checkSignature(projectId: string, person: z.infer<typeof eventBatchEnvelopeSchema>['person']): Promise<void> {
    if (person.type === 'anonymous') return;
    const secrets = await this.keys.signingSecrets(projectId);
    if (secrets.length && !isSigned(person.id, person.hash, secrets)) {
      throw new ApiError('forbidden', 'This person is not signed. Make the hash on your server with the signing secret of the workspace.');
    }
  }
}

const hasGoodClock = ({ at }: SdkEvent) => at >= Date.now() - MAX_AGE_MS && at <= Date.now() + MAX_AHEAD_MS;
