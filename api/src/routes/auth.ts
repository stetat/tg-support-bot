import { Router } from 'express';
import { z } from 'zod';

import { verifyInitData } from '../auth/init-data.js';
import { lookupOperator } from '../auth/operators.js';
import { signOperatorToken, TOKEN_TTL_SECONDS } from '../auth/token.js';
import { badRequest, forbidden, unauthorized } from '../errors.js';
import { validateBody } from '../middleware/validate.js';

const validateSchema = z.object({
  initData: z.string().min(1),
});

const devSchema = z.object({
  telegramId: z.union([z.string(), z.number()]).transform((value) => BigInt(value)),
});

/** Explicit opt-in, off unless the env says otherwise. */
function devAuthEnabled(): boolean {
  return (process.env.DEV_AUTH ?? '').trim() === '1';
}

export const authRouter = Router();

authRouter.post('/validate', validateBody(validateSchema), async (req, res, next) => {
  try {
    const { initData } = req.body as z.output<typeof validateSchema>;

    const verified = verifyInitData(initData, (process.env.BOT_TOKEN ?? '').trim());
    if (!verified.ok) {
      throw unauthorized(verified.reason);
    }

    const name = verified.user.firstName ?? verified.user.username ?? null;
    const lookup = await lookupOperator(verified.user.id, name);
    if (!lookup.ok) {
      throw forbidden(lookup.reason);
    }

    const token = signOperatorToken({
      operatorId: lookup.operator.id,
      telegramId: lookup.operator.telegramId.toString(),
      name: lookup.operator.name,
    });

    res.json({
      token,
      expiresIn: TOKEN_TTL_SECONDS,
      operator: {
        id: lookup.operator.id,
        telegramId: lookup.operator.telegramId.toString(),
        name: lookup.operator.name,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Development door: mints a token for an allowlisted id without initData.
 *
 * initData only exists inside Telegram, so without this the mini app cannot be
 * developed in a browser and two operators cannot be tested in two tabs. It is
 * a separate route behind a separate flag rather than a fallback inside
 * resolveOperator — a way around auth should be visible in the config, not
 * buried in the code that enforces it.
 */
authRouter.post('/dev', validateBody(devSchema), async (req, res, next) => {
  try {
    if (!devAuthEnabled()) {
      throw badRequest('dev_auth_disabled', 'Set DEV_AUTH=1 to use the development login');
    }

    const { telegramId } = req.body as z.output<typeof devSchema>;

    const lookup = await lookupOperator(telegramId);
    if (!lookup.ok) {
      throw forbidden(lookup.reason);
    }

    const token = signOperatorToken({
      operatorId: lookup.operator.id,
      telegramId: lookup.operator.telegramId.toString(),
      name: lookup.operator.name,
    });

    console.warn(`auth: dev login issued for ${telegramId}`);

    res.json({
      token,
      expiresIn: TOKEN_TTL_SECONDS,
      operator: {
        id: lookup.operator.id,
        telegramId: lookup.operator.telegramId.toString(),
        name: lookup.operator.name,
      },
    });
  } catch (error) {
    next(error);
  }
});
