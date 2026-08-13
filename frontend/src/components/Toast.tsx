import { useEffect } from 'react';

/** Long enough to read, short enough not to sit on a narrow screen. */
const VISIBLE_MS = 3000;

/**
 * Conflicts are normal outcomes, not operator mistakes — losing a race for a
 * chat should update the screen without throwing anyone out of it. Hence a
 * toast rather than an error surface.
 *
 * `onDone` must keep a stable identity across renders. It sits in the effect's
 * dependencies, so a fresh function each render restarts the timer, and the
 * banner outlives anything it was meant to announce — which is exactly how it
 * behaved until #14.
 */
export function Toast({ text, onDone }: { text: string; onDone: () => void }) {
  useEffect(() => {
    // Keyed on the text: a new message restarts the countdown rather than
    // inheriting what was left of the previous one.
    const timer = setTimeout(onDone, VISIBLE_MS);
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
