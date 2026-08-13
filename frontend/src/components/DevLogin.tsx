import { useState } from 'react';

/**
 * Browser-tab entry point. initData only exists inside Telegram, so without
 * this the app cannot be opened during development or driven as two operators
 * in two tabs. The server still refuses unless DEV_AUTH=1, so this form is
 * inert against a normally configured API.
 */
export function DevLogin({
  onSubmit,
  pending,
  error,
}: {
  onSubmit: (telegramId: string) => void;
  pending: boolean;
  error: string | null;
}) {
  const [value, setValue] = useState('');

  return (
    <form
      className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center"
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = value.trim();
        if (trimmed) {
          onSubmit(trimmed);
        }
      }}
    >
      <p className="text-sm font-semibold">Open this from Telegram</p>
      <p className="max-w-xs text-sm" style={{ color: 'var(--hint)' }}>
        There is no Telegram session in a plain browser tab. For local work, sign
        in with an operator id from OPERATOR_IDS.
      </p>

      <input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        inputMode="numeric"
        placeholder="Telegram user id"
        aria-label="Telegram user id"
        className="w-56 rounded-lg px-3 py-2 text-center text-sm outline-none"
        style={{ background: 'var(--card)', color: 'var(--text)' }}
      />

      <button
        type="submit"
        disabled={pending || !value.trim()}
        className="w-56 rounded-lg px-3 py-2 text-sm font-medium disabled:opacity-50"
        style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
      >
        {pending ? 'Signing in…' : 'Sign in'}
      </button>

      {error && (
        <p className="max-w-xs text-sm" style={{ color: 'var(--danger)' }}>
          {error}
        </p>
      )}
    </form>
  );
}
