import type { NextFunction, Request, Response } from 'express';

import { verifyOperatorToken } from '../auth/token.js';
import { prisma } from '../db.js';
import { forbidden, unauthorized } from '../errors.js';

export interface OperatorContext {
  id: number;
  telegramId: bigint;
  name: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    operator?: OperatorContext;
  }
}

/**
 * Identifies the acting operator from the session token.
 *
 * Routes only ever read req.operator, which is why swapping the X-Operator-Id
 * header from #3 for a JWT touched nothing but this file. The allowlist is
 * checked when the token is minted (see auth/operators.ts), so a removed
 * operator keeps working until their token expires — the TTL is short for
 * exactly that reason.
 */
export async function resolveOperator(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const header = req.header('authorization')?.trim() ?? '';
    const [scheme, token] = header.split(/\s+/);

    if (!header || scheme?.toLowerCase() !== 'bearer' || !token) {
      throw unauthorized('Authorization: Bearer <token> is missing');
    }

    const verified = verifyOperatorToken(token);
    if (!verified.ok) {
      throw unauthorized(verified.reason);
    }

    const operator = await prisma.operator.findUnique({
      where: { id: verified.claims.operatorId },
    });

    if (!operator) {
      // The token outlived its row — a reset database, most likely.
      throw forbidden('Operator from the session no longer exists');
    }

    req.operator = { id: operator.id, telegramId: operator.telegramId, name: operator.name };
    next();
  } catch (error) {
    next(error);
  }
}
