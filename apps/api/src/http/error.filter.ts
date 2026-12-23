import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { DatabaseError } from 'pg';
import { ApiError, errorForStatus } from './api-error.js';

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('Error');

  catch(error: unknown, host: ArgumentsHost): void {
    const answer = toApiError(error);
    if (answer.status >= 500) this.logger.error(error);
    // A word of ours or of jose, never a part of the token.
    if (answer.status === 401) this.logger.log('Not signed in', { reason: answer.cause });

    const response = host.switchToHttp().getResponse<Response>();
    if (response.headersSent) response.destroy();
    else response.status(answer.status).json(answer.body);
  }
}

function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof HttpException) return errorForStatus(error.getStatus());
  // Express and its body parser.
  if (error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number') return errorForStatus(error.statusCode);
  // A NUL character, which Postgres cannot store: in text, and in JSON.
  if (error instanceof DatabaseError && (error.code === '22021' || error.code === '22P05')) return errorForStatus(400);
  return new ApiError('internal');
}
