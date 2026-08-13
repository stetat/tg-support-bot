import { Router } from 'express';

import { allowlist } from '../auth/operators.js';
import { prisma } from '../db.js';
import { resolveOperator } from '../middleware/operator.js';

export const operatorsRouter = Router();

/**
 * Who a chat can be handed to.
 *
 * Behind a session for the same reason reading chats is: this is the roster of
 * a support team, not public information.
 *
 * Rows come from the table rather than OPERATOR_IDS directly, because the name
 * lives here and a picker showing bare Telegram ids would be useless. In
 * practice the two agree — the seed upserts the whole allowlist every time the
 * api container starts.
 *
 * The caller is included. Hiding yourself is the interface's job; an endpoint
 * that quietly means "everyone except you" would surprise its next caller.
 */
operatorsRouter.get('/', resolveOperator, async (_req, res, next) => {
  try {
    const allowed = allowlist();

    const operators = await prisma.operator.findMany({
      where: { telegramId: { in: allowed } },
      orderBy: { name: 'asc' },
    });

    res.json({
      operators: operators.map((operator) => ({
        id: operator.id,
        telegramId: operator.telegramId.toString(),
        name: operator.name,
      })),
    });
  } catch (error) {
    next(error);
  }
});
