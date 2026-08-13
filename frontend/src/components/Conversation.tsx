import { useCallback, useEffect, useRef, useState } from 'react';

import {
  ApiError,
  actOnChat,
  getChat,
  sendMessage,
  transferChat,
  type ChatAction,
} from '../lib/api';
import { subscribe } from '../lib/realtime';
import { useBackButton } from '../lib/telegram';
import type { ChatWithMessages, Message, Session } from '../types';
import { Centered, Skeletons } from './States';
import { TransferSheet } from './TransferSheet';

function displayName(chat: ChatWithMessages): string {
  if (chat.firstName) {
    return chat.firstName;
  }
  if (chat.username) {
    return `@${chat.username}`;
  }
  return `User ${chat.telegramUserId}`;
}

function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * Appends a message unless it is already there.
 *
 * Both the send response and the broadcast carry the operator's own message,
 * and the socket regularly wins that race, so neither path may append blindly.
 * Keying on id also covers the refetch after a reconnect.
 */
function withMessage(chat: ChatWithMessages, message: Message): ChatWithMessages {
  if (chat.messages.some((existing) => existing.id === message.id)) {
    return chat;
  }
  return { ...chat, messages: [...chat.messages, message] };
}

function Bubble({ message, currentOperatorId }: { message: Message; currentOperatorId: number }) {
  const fromUser = message.senderType === 'USER';

  // Authorship is only claimed when it is known. A reply written before the
  // column existed carries no operator, and labelling it would repeat the lie
  // fixed in #5 — here in a chat that may have changed hands several times.
  const author = message.operator
    ? message.operator.id === currentOperatorId
      ? 'You'
      : message.operator.name
    : null;

  return (
    <div className={`flex ${fromUser ? 'justify-start' : 'justify-end'}`}>
      <div
        className="max-w-[80%] rounded-2xl px-3 py-2"
        style={{
          background: fromUser ? 'var(--card)' : 'var(--accent)',
          color: fromUser ? 'var(--text)' : 'var(--accent-text)',
        }}
      >
        {author && <p className="text-xs font-semibold opacity-80">{author}</p>}
        <p className="whitespace-pre-wrap break-words text-sm">{message.text}</p>
        <div className="mt-0.5 flex items-center justify-end gap-1">
          {message.deliveryStatus === 'FAILED' && (
            <span className="text-xs font-medium" title={message.deliveryError ?? undefined}>
              not delivered
            </span>
          )}
          {message.deliveryStatus === 'PENDING' && (
            <span className="text-xs opacity-70">sending…</span>
          )}
          <time className="text-xs opacity-70">{clockTime(message.createdAt)}</time>
        </div>
      </div>
    </div>
  );
}

export function Conversation({
  chatId,
  session,
  onBack,
  onToast,
}: {
  chatId: number;
  session: Session;
  onBack: () => void;
  onToast: (text: string) => void;
}) {
  const [chat, setChat] = useState<ChatWithMessages | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [transferring, setTransferring] = useState(false);

  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => useBackButton(onBack), [onBack]);

  const load = useCallback(() => {
    getChat(chatId, session)
      .then((result) => {
        setChat(result.chat);
        setError(null);
      })
      .catch((cause: unknown) => {
        setError(cause instanceof ApiError ? cause.message : 'Could not load the chat');
      });
  }, [chatId, session]);

  useEffect(load, [load]);

  useEffect(
    () =>
      subscribe({
        onMessageNew: (id, message) => {
          if (id !== chatId) {
            return;
          }
          setChat((current) => (current ? withMessage(current, message) : current));
        },
        onChatUpdated: (updated) => {
          if (updated.id !== chatId) {
            return;
          }
          setChat((current) =>
            current
              ? { ...current, status: updated.status, operator: updated.operator }
              : current,
          );
        },
        onReconnect: load,
      }),
    [chatId, load],
  );

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'auto' });
  }, [chat?.messages.length]);

  const act = (action: ChatAction) => {
    setBusy(true);
    actOnChat(chatId, action, session)
      .then((result) => {
        // Header only: this response carries no messages, and replacing the
        // whole object would wipe the conversation off the screen.
        setChat((current) =>
          current ? { ...current, status: result.chat.status, operator: result.chat.operator } : current,
        );
      })
      .catch((cause: unknown) => {
        if (cause instanceof ApiError) {
          onToast(cause.message);
          // Someone else moved the chat — our view is stale, so refetch.
          load();
        } else {
          onToast('Something went wrong');
        }
      })
      .finally(() => setBusy(false));
  };

  const handOver = (operatorId: number) => {
    setBusy(true);
    transferChat(chatId, operatorId, session)
      .then((result) => {
        // Header only, like the other transitions: this response carries no
        // messages and assigning it would blank the conversation.
        setTransferring(false);
        setChat((current) =>
          current
            ? { ...current, status: result.chat.status, operator: result.chat.operator }
            : current,
        );
        onToast(`Handed to ${result.chat.operator?.name ?? 'another operator'}`);
      })
      .catch((cause: unknown) => {
        setTransferring(false);
        if (cause instanceof ApiError) {
          onToast(cause.message);
          load();
        } else {
          onToast('Could not transfer the chat');
        }
      })
      .finally(() => setBusy(false));
  };

  const send = () => {
    const text = draft.trim();
    if (!text || busy) {
      return;
    }

    setBusy(true);
    sendMessage(chatId, text, session)
      .then((result) => {
        // Accepted, not yet delivered. The verdict arrives as message:delivery
        // and is handled a level up, where it survives leaving this screen.
        setDraft('');
        setChat((current) => (current ? withMessage(current, result.message) : current));
      })
      .catch((cause: unknown) => {
        if (cause instanceof ApiError) {
          onToast(cause.message);
          load();
        } else {
          onToast('Could not send the message');
        }
      })
      .finally(() => setBusy(false));
  };

  if (error) {
    return <Centered title="Could not load the chat" detail={error} />;
  }

  if (!chat) {
    return <Skeletons />;
  }

  const mine = chat.operator?.id === session.operator.id;
  const canWrite = chat.status === 'IN_PROGRESS' && mine;

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-lg flex-col">
      <header
        className="sticky top-0 z-10 flex items-center gap-2 p-3"
        style={{ background: 'var(--bg)' }}
      >
        <button
          type="button"
          onClick={onBack}
          className="rounded-lg px-2 py-1 text-sm"
          style={{ background: 'var(--card)' }}
        >
          Back
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-semibold">{displayName(chat)}</h1>
          <p className="truncate text-xs" style={{ color: 'var(--hint)' }}>
            {chat.status === 'IN_PROGRESS' && chat.operator
              ? `In progress · ${chat.operator.name}`
              : chat.status === 'CLOSED'
                ? 'Closed'
                : 'Open'}
          </p>
        </div>

        <div className="flex shrink-0 gap-1">
          {chat.status === 'OPEN' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => act('claim')}
              className="rounded-lg px-3 py-1.5 text-sm font-medium disabled:opacity-50"
              style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              Take
            </button>
          )}
          {canWrite && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => setTransferring(true)}
                className="rounded-lg px-3 py-1.5 text-sm disabled:opacity-50"
                style={{ background: 'var(--card)' }}
              >
                Transfer
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => act('release')}
                className="rounded-lg px-3 py-1.5 text-sm disabled:opacity-50"
                style={{ background: 'var(--card)' }}
              >
                Release
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => act('close')}
                className="rounded-lg px-3 py-1.5 text-sm font-medium disabled:opacity-50"
                style={{ background: 'var(--card)', color: 'var(--danger)' }}
              >
                Close
              </button>
            </>
          )}
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-2 p-3">
        {chat.messages.length === 0 && (
          <p className="text-center text-sm" style={{ color: 'var(--hint)' }}>
            No messages yet
          </p>
        )}
        {chat.messages.map((message) => (
          <Bubble
            key={message.id}
            message={message}
            currentOperatorId={session.operator.id}
          />
        ))}
        <div ref={bottom} />
      </div>

      <footer className="sticky bottom-0 p-3" style={{ background: 'var(--bg)' }}>
        {canWrite ? (
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Write a reply"
              aria-label="Reply"
              maxLength={4096}
              className="min-w-0 flex-1 rounded-lg px-3 py-2 text-sm outline-none"
              style={{ background: 'var(--card)', color: 'var(--text)' }}
            />
            <button
              type="submit"
              disabled={busy || !draft.trim()}
              className="rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50"
              style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              Send
            </button>
          </form>
        ) : (
          <p className="text-center text-sm" style={{ color: 'var(--hint)' }}>
            {chat.status === 'CLOSED'
              ? 'This chat is closed and read-only.'
              : chat.status === 'OPEN'
                ? 'Take this chat to reply.'
                : `Handled by ${chat.operator?.name ?? 'another operator'}.`}
          </p>
        )}
      </footer>

      {transferring && (
        <TransferSheet
          session={session}
          pending={busy}
          onPick={handOver}
          onClose={() => setTransferring(false)}
        />
      )}
    </div>
  );
}
