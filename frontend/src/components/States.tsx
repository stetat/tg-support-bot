/** Loading, empty and error surfaces, kept together so they stay consistent. */

export function Skeletons() {
  return (
    <div className="flex flex-col gap-2 p-2" aria-hidden>
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="h-20 animate-pulse rounded-xl"
          style={{ background: 'var(--card)' }}
        />
      ))}
    </div>
  );
}

export function Centered({
  title,
  detail,
  children,
}: {
  title: string;
  detail?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-2 p-6 text-center">
      <p className="text-sm font-semibold">{title}</p>
      {detail && (
        <p className="max-w-xs text-sm" style={{ color: 'var(--hint)' }}>
          {detail}
        </p>
      )}
      {children}
    </div>
  );
}
