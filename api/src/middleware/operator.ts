import type { NextFunction, Request, Response } from 'express';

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

function allowlist(): bigint[] {
  return (process.env.OPERATOR_IDS ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => BigInt(part));
}

/**
 * Identifies the acting operator.
 *
 * Reads the X-Operator-Id header for now. The mini app ticket swaps this body
 * for a JWT lookup — routes stay untouched because they only read req.operator.
 */
export async function resolveOperator(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const raw = req.header('x-operator-id')?.trim();
    if (!raw) {
      throw unauthorized('X-Operator-Id header is missing');
    }

    let telegramId: bigint;
    try {
      telegramId = BigInt(raw);
    } catch {
      throw unauthorized('X-Operator-Id must be a Telegram user id');
    }

    if (!allowlist().includes(telegramId)) {
      throw forbidden('This Telegram id is not on the operator allowlist');
    }

    const operator = await prisma.operator.findUnique({ where: { telegramId } });
    if (!operator) {
      throw forbidden('Operator is allowlisted but missing from the database — run the seed');
    }

    req.operator = { id: operator.id, telegramId: operator.telegramId, name: operator.name };
    next();
  } catch (error) {
    next(error);
  }
}
