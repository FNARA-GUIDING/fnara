import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

export const REQUEST_ID_HEADER = 'X-Request-Id';
const WELL_FORMED = /^[A-Za-z0-9_-]{8,64}$/;

/** Added to every line logged during the request. */
export interface RequestContext {
  requestId: string;
  accountId?: string;
  projectId?: string;
}

export const requestContext = new AsyncLocalStorage<RequestContext>();
const logger = new Logger('Request');

export function withRequestContext(request: Request, response: Response, next: NextFunction): void {
  const given = request.get(REQUEST_ID_HEADER);
  const context: RequestContext = { requestId: given && WELL_FORMED.test(given) ? given : randomUUID() };
  response.setHeader(REQUEST_ID_HEADER, context.requestId);

  const start = performance.now();
  response.on('close', () =>
    requestContext.run(context, () =>
      // The route's pattern: a path or a query can hold a secret.
      logger.log(response.writableFinished ? 'Answered' : 'Caller left', {
        method: request.method,
        route: (request.route as { path?: string } | undefined)?.path ?? 'none',
        status: response.statusCode,
        ms: Math.round(performance.now() - start),
      }),
    ),
  );
  requestContext.run(context, next);
}
