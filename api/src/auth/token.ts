/**
 * Operator session tokens.
 *
 * On a library by choice: the failure modes here are algorithm confusion and
 * silently unenforced expiry, and a hand-rolled verifier is likelier to get
 * those wrong than jsonwebtoken is. The initData HMAC is the opposite case and
 * stays hand-written in ./init-data.ts.
 */

import jwt from 'jsonwebtoken';

/** Short on purpose: the allowlist is only consulted when a token is minted,
 *  so this is how long a removed operator keeps working. */
export const TOKEN_TTL_SECONDS = 12 * 60 * 60;

export type OperatorClaims = {
  operatorId: number;
  telegramId: string;
  name: string;
};

export type VerifyResult =
  | { ok: true; claims: OperatorClaims }
  | { ok: false; reason: string };

function secret(): string {
  return (process.env.JWT_SECRET ?? '').trim();
}

export function signOperatorToken(claims: OperatorClaims): string {
  const key = secret();
  if (!key) {
    throw new Error('JWT_SECRET is not configured on the server');
  }

  return jwt.sign(claims, key, {
    algorithm: 'HS256',
    expiresIn: TOKEN_TTL_SECONDS,
  });
}

export function verifyOperatorToken(token: string): VerifyResult {
  const key = secret();
  if (!key) {
    return { ok: false, reason: 'JWT_SECRET is not configured on the server' };
  }

  try {
    // Pinning the algorithm is the point: without it a token could arrive
    // signed with "none" and be taken at face value.
    const payload = jwt.verify(token, key, { algorithms: ['HS256'] });

    if (typeof payload === 'string') {
      return { ok: false, reason: 'Token payload is not an object' };
    }

    const { operatorId, telegramId, name } = payload as Partial<OperatorClaims>;
    if (typeof operatorId !== 'number' || typeof telegramId !== 'string') {
      return { ok: false, reason: 'Token is missing operator claims' };
    }

    return {
      ok: true,
      claims: { operatorId, telegramId, name: typeof name === 'string' ? name : '' },
    };
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      return { ok: false, reason: 'Session has expired' };
    }
    return { ok: false, reason: 'Token is not valid' };
  }
}
