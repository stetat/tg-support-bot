import { useEffect } from 'react';

/**
 * Conflicts are normal outcomes, not operator mistakes — losing a race for a
 * chat should update the screen without throwing anyone out of it. Hence a
 * toast rather than an error surface.
 */
export function Toast({ text, onDone }: { text: string; onDone: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onDone, 4000);
    return () => clearTimeout(timer);
  }, [text, onDone]);

  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-20 z-20 mx-auto max-w-sm rounded-xl px-4 py-3 text-center text-sm shadow-lg"
      style={{ background: 'var(--text)', color: 'var(--bg)' }}
    >
      {text}
    </div>
  );
}
