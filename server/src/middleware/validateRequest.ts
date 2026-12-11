import { NextFunction, Request, Response } from 'express';
import { z, ZodSchema } from 'zod';
import { BadRequestError } from '../utils/errors';

export const objectIdSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, 'Must be a valid 24-character MongoDB ObjectId.');

export interface ValidationSchemas {
  body?: ZodSchema;
  query?: ZodSchema;
  params?: ZodSchema;
}

function containsMongoOperator(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some(containsMongoOperator);
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (key.startsWith('$') || key.includes('.')) {
        return true;
      }
      if (containsMongoOperator(val)) {
        return true;
      }
    }
  }
  return false;
}

export function validateRequest(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (
      containsMongoOperator(req.body) ||
      containsMongoOperator(req.query) ||
      containsMongoOperator(req.params)
    ) {
      next(new BadRequestError('Disallowed query operator keys in request input.'));
      return;
    }

    const fieldErrors: Array<{ location: string; path: string; message: string }> = [];

    const check = (location: 'body' | 'query' | 'params', schema?: ZodSchema) => {
      if (!schema) return;
      const result = schema.safeParse(req[location]);
      if (!result.success) {
        for (const issue of result.error.issues) {
          fieldErrors.push({
            location,
            path: issue.path.join('.') || location,
            message: issue.message,
          });
        }
      } else {
        (req as unknown as Record<string, unknown>)[location] = result.data;
      }
    };

    check('params', schemas.params);
    check('query', schemas.query);
    check('body', schemas.body);

    if (fieldErrors.length > 0) {
      next(new BadRequestError('Request validation failed.', fieldErrors));
      return;
    }

    next();
  };
}
