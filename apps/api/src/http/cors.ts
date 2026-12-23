import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request } from 'express';
import { REQUEST_ID_HEADER } from './request-context.js';

type CorsDelegate = Extract<Parameters<NestExpressApplication['enableCors']>[0], (...args: never[]) => unknown>;

/** Whether this website may call `/sdk/*`. */
export type WebsiteCheck = (origin: string, request: Request) => boolean | Promise<boolean>;
export const WEBSITE_CHECK = Symbol('WEBSITE_CHECK');

/** Until websites are looked up in `allowed_origins`, none may. */
export const refuseEveryWebsite: WebsiteCheck = () => false;

/** The dashboard for `/v1`, customers' websites for `/sdk`, nobody for the rest. */
export function corsPolicies(dashboardOrigins: string[], mayCallSdk: WebsiteCheck): CorsDelegate {
  const allowedOrigins = async (request: Request): Promise<string[] | false> => {
    const origin = request.get('origin');
    // Express ignores case in paths, so these do too.
    if (/^\/v1(\/|$)/i.test(request.path)) return dashboardOrigins;
    if (/^\/sdk(\/|$)/i.test(request.path)) return origin && (await mayCallSdk(origin, request)) ? [origin] : [];
    return false;
  };
  return (request: Request, done) => {
    allowedOrigins(request).then(
      (origin) => done(null, { origin, exposedHeaders: REQUEST_ID_HEADER }),
      (error: Error) => done(error, { origin: false }),
    );
  };
}
