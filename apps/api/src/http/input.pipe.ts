import { type ArgumentMetadata, Injectable, StandardSchemaValidationPipe } from '@nestjs/common';
import { z } from 'zod';
import { ApiError } from './api-error.js';

z.config({ customError: (issue) => (issue.code === 'invalid_type' && issue.input === undefined ? 'This is required' : undefined) });

/** For a check that needs more than a schema. A path starts at the top of the body. */
export function invalidInput(issues: readonly { path?: readonly (PropertyKey | { key: PropertyKey })[]; message: string }[]): ApiError {
  return new ApiError('invalid_input', undefined, {
    fields: issues.map(({ path = [], message }) => ({
      path: path.map((part) => String(typeof part === 'object' ? part.key : part)).join('.'),
      message,
    })),
  });
}

/**
 * Checks what comes in against the schema of the parameter: `@Body({ schema })`, `@Query({ schema })`,
 * `@Param('id', { schema })`. A parameter without a schema fails every request, so it cannot be forgotten.
 */
@Injectable()
export class InputPipe extends StandardSchemaValidationPipe {
  constructor() {
    super({ exceptionFactory: (issues) => invalidInput(issues) });
  }

  override async transform<T>(value: T, metadata: ArgumentMetadata): Promise<T> {
    if (metadata.type !== 'custom' && !metadata.schema) throw new Error(`A ${metadata.type} parameter has no schema`);
    try {
      return await super.transform(value, metadata);
    } catch (error) {
      // `@Query('page', ...)`: the schema does not know the name.
      if (error instanceof ApiError && metadata.data) {
        for (const field of error.fields) field.path = field.path ? `${metadata.data}.${field.path}` : metadata.data;
      }
      throw error;
    }
  }
}
