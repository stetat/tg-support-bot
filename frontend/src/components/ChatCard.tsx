import type { Chat } from '../types';

const STATUS_LABEL: Record<Chat['status'], string> = {
  OPEN: 'Open',
  IN_PROGRESS: 'In progress',
  CLOSED: 'Closed',
};

/** Telegram's palette has no status colours, so these are fixed and chosen to
 *  stay legible on both the light and dark themes it ships. */
const STATUS_STYLE: Record<Chat['status'], string> = {
  OPEN: 'bg-emerald-500/15 text-emerald-600',
  IN_PROGRESS: 'bg-amber-500/15 text-amber-600',
  CLOSED: 'bg-neutral-500/15 text-neutral-500',
};

function displayName(chat: Chat): string {
  if (chat.firstName) {
    return chat.firstName;
  }
  if (chat.username) {
    return `@${chat.username}`;
  }
  return `User ${chat.telegramUserId}`;
}

function relativeTime(iso: string): string {
  const seconds = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) {
    return 'just now';
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  return `${Math.floor(hours / 24)}d ago`;
}

export function ChatCard({
  chat,
  currentOperatorId,
  onOpen,
}: {
  chat: Chat;
  currentOperatorId: number;
  onOpen: () => void;
}) {
  // "You" has to mean the signed-in operator. Keying it off senderType alone
  // labels a colleague's reply as your own, which is worst exactly where it
  // matters: someone else's chat in the Closed tab.
  const mine = chat.operator?.id === currentOperatorId;

  return (
    <article
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
      className="flex cursor-pointer flex-col gap-1 rounded-xl p-3 text-left"
      style={{ background: 'var(--card)' }}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="truncate text-sm font-semibold">{displayName(chat)}</h2>
        <time className="shrink-0 text-xs" style={{ color: 'var(--hint)' }}>
          {relativeTime(chat.updatedAt)}
        </time>
      </div>

      <p className="line-clamp-2 text-sm" style={{ color: 'var(--hint)' }}>
        {chat.lastMessage ? (
          <>
            {chat.lastMessage.senderType === 'OPERATOR' && mine && <span>You: </span>}
            {chat.lastMessage.text}
          </>
        ) : (
          'No messages yet'
        )}
      </p>

      <div className="mt-1 flex items-center gap-2">
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[chat.status]}`}
        >
          {STATUS_LABEL[chat.status]}
        </span>
        {chat.operator && (
          <span className="truncate text-xs" style={{ color: 'var(--hint)' }}>
            {chat.operator.name}
          </span>
        )}
      </div>
    </article>
  );
}
