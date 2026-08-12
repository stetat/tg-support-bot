import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodTypeAny, z } from 'zod';

import { badRequest } from '../errors.js';

/** Replaces req.body with the parsed value, so handlers get typed data. */
export function validateBody<T extends ZodTypeAny>(schema: T): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(badRequest('invalid_body', 'Request body is invalid', result.error.flatten()));
      return;
    }
    req.body = result.data as z.infer<T>;
    next();
  };
}

/** Numeric :id path params, rejected before they reach Prisma. */
export function parseId(raw: string, what: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw badRequest('invalid_id', `${what} id must be a positive integer`);
  }
  return id;
}
