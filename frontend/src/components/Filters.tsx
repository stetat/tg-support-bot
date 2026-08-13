import type { Filter } from '../types';

const TABS: { key: Filter; label: string }[] = [
  { key: 'open', label: 'Open' },
  { key: 'mine', label: 'My chats' },
  { key: 'closed', label: 'Closed' },
];

export function Filters({
  active,
  onChange,
}: {
  active: Filter;
  onChange: (filter: Filter) => void;
}) {
  return (
    <nav
      className="sticky top-0 z-10 flex gap-1 p-2"
      style={{ background: 'var(--bg)' }}
      aria-label="Chat filters"
    >
      {TABS.map((tab) => {
        const selected = tab.key === active;
        return (
          <button
            key={tab.key}
            type="button"
            onClick={() => onChange(tab.key)}
            aria-current={selected ? 'page' : undefined}
            className="flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-colors"
            style={{
              background: selected ? 'var(--accent)' : 'var(--card)',
              color: selected ? 'var(--accent-text)' : 'var(--text)',
            }}
          >
            {tab.label}
          </button>
        );
      })}
    </nav>
  );
}
