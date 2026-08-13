import { useEffect, useState } from 'react';

import { ApiError, listOperators } from '../lib/api';
import type { Operator, Session } from '../types';

/**
 * Picks who to hand the chat to.
 *
 * A sheet rather than another control in the header: the mini app viewport is
 * narrow and the header already carries three buttons. The roster arrives with
 * the caller in it, so the current operator is filtered out here — that is an
 * interface decision, not the endpoint's.
 */
export function TransferSheet({
  session,
  pending,
  onPick,
  onClose,
}: {
  session: Session;
  pending: boolean;
  onPick: (operatorId: number) => void;
  onClose: () => void;
}) {
  const [operators, setOperators] = useState<Operator[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listOperators(session)
      .then((result) => {
        if (!cancelled) {
          setOperators(result.operators.filter((o) => o.id !== session.operator.id));
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(cause instanceof ApiError ? cause.message : 'Could not load operators');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [session]);

  return (
    <div
      className="fixed inset-0 z-30 flex items-end justify-center"
      style={{ background: 'rgba(0,0,0,0.4)' }}
      onClick={onClose}
      role="presentation"
    >
      <div
        className="w-full max-w-lg rounded-t-2xl p-4"
        style={{ background: 'var(--bg)' }}
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-label="Transfer this chat"
      >
        <h2 className="mb-3 text-sm font-semibold">Transfer to</h2>

        {error && (
          <p className="py-4 text-center text-sm" style={{ color: 'var(--danger)' }}>
            {error}
          </p>
        )}

        {!error && operators === null && (
          <p className="py-4 text-center text-sm" style={{ color: 'var(--hint)' }}>
            Loading…
          </p>
        )}

        {!error && operators?.length === 0 && (
          <p className="py-4 text-center text-sm" style={{ color: 'var(--hint)' }}>
            There is nobody else on the operator list.
          </p>
        )}

        <div className="flex flex-col gap-2">
          {operators?.map((operator) => (
            <button
              key={operator.id}
              type="button"
              disabled={pending}
              onClick={() => onPick(operator.id)}
              className="rounded-xl px-3 py-3 text-left text-sm disabled:opacity-50"
              style={{ background: 'var(--card)' }}
            >
              {operator.name}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-3 w-full rounded-xl px-3 py-3 text-sm font-medium"
          style={{ background: 'var(--card)' }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
