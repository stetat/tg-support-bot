import type { NextFunction, Request, Response } from 'express';

import { unauthorized } from '../errors.js';

/** Guards routes only the bot calls. */
export function requireInternalKey(req: Request, _res: Response, next: NextFunction): void {
  const expected = process.env.INTERNAL_API_KEY ?? '';
  if (!expected) {
    next(unauthorized('INTERNAL_API_KEY is not configured on the server'));
    return;
  }

  if (req.header('x-internal-key') !== expected) {
    next(unauthorized('Invalid internal API key'));
    return;
  }

  next();
}
