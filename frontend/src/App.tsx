import { useCallback, useEffect, useState } from 'react';

import { ChatCard } from './components/ChatCard';
import { Conversation } from './components/Conversation';
import { DevLogin } from './components/DevLogin';
import { Filters } from './components/Filters';
import { Centered, Skeletons } from './components/States';
import { Toast } from './components/Toast';
import { ApiError, devLogin, listChats, validateInitData } from './lib/api';
import { connectRealtime, subscribe } from './lib/realtime';
import { initData, initTelegram } from './lib/telegram';
import type { Chat, Filter, Session } from './types';

type AuthState =
  | { phase: 'checking' }
  | { phase: 'anonymous'; error: string | null }
  | { phase: 'rejected'; message: string }
  | { phase: 'ready'; session: Session };

export default function App() {
  const [auth, setAuth] = useState<AuthState>({ phase: 'checking' });
  const [signingIn, setSigningIn] = useState(false);

  const [filter, setFilter] = useState<Filter>('open');
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  const [openChatId, setOpenChatId] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Ids of replies Telegram refused. Lives here, not in the conversation: the
  // outcome lands seconds after sending, by which time the operator may well
  // have gone back to the list, and state inside that screen would be gone.
  // Still not persisted — a reload forgets it, as noted in #6.
  const [undelivered, setUndelivered] = useState<number[]>([]);

  // Bumped whenever the server says something moved. Refetching beats patching
  // the array in place because a chat's filter membership changes with its
  // status: claiming one has to remove it from Open, and re-deriving that per
  // event is exactly what asking the server does, only with more code.
  const [listStamp, setListStamp] = useState(0);

  // Telegram hands us initData on every open, so there is nothing to persist:
  // a reload simply authenticates again.
  useEffect(() => {
    initTelegram();
    const data = initData();

    if (!data) {
      setAuth({ phase: 'anonymous', error: null });
      return;
    }

    let cancelled = false;
    validateInitData(data)
      .then((result) => {
        if (!cancelled) {
          setAuth({ phase: 'ready', session: { token: result.token, operator: result.operator } });
        }
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        const message =
          error instanceof ApiError ? error.message : 'Could not verify your Telegram session';
        setAuth({ phase: 'rejected', message });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const signInAsDev = useCallback((telegramId: string) => {
    setSigningIn(true);
    devLogin(telegramId)
      .then((result) => {
        setAuth({ phase: 'ready', session: { token: result.token, operator: result.operator } });
      })
      .catch((error: unknown) => {
        const message = error instanceof ApiError ? error.message : 'Sign in failed';
        setAuth({ phase: 'anonymous', error: message });
      })
      .finally(() => setSigningIn(false));
  }, []);

  const session = auth.phase === 'ready' ? auth.session : null;

  useEffect(() => {
    if (!session) {
      return;
    }

    let cancelled = false;
    setChats(null);
    setListError(null);

    listChats(filter, session)
      .then((result) => {
        if (!cancelled) {
          setChats(result.chats);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        setListError(error instanceof ApiError ? error.message : 'Could not load chats');
      });

    return () => {
      cancelled = true;
    };
  }, [filter, session, listStamp]);

  const leaveConversation = useCallback(() => {
    setOpenChatId(null);
  }, []);

  // One socket for the whole session; screens subscribe to it.
  useEffect(() => {
    if (!session) {
      return;
    }
    return connectRealtime(session);
  }, [session]);

  useEffect(() => {
    const refresh = () => setListStamp((stamp) => stamp + 1);
    return subscribe({
      onChatNew: refresh,
      onChatUpdated: refresh,
      onMessageNew: refresh,
      onReconnect: refresh,
      onMessageDelivery: (messageId, delivered) => {
        if (delivered) {
          return;
        }
        setUndelivered((ids) => (ids.includes(messageId) ? ids : [...ids, messageId]));
        setToast('A reply did not reach Telegram — the user may have blocked the bot');
      },
    });
  }, []);

  if (auth.phase === 'checking') {
    return <Skeletons />;
  }

  if (auth.phase === 'anonymous') {
    return <DevLogin onSubmit={signInAsDev} pending={signingIn} error={auth.error} />;
  }

  if (auth.phase === 'rejected') {
    return <Centered title="You cannot open this app" detail={auth.message} />;
  }

  // Rendered on both screens: a failed delivery is announced seconds later, and
  // the operator is as likely to be back in the list by then.
  const toastNode = toast && <Toast text={toast} onDone={() => setToast(null)} />;

  if (openChatId !== null) {
    return (
      <>
        <Conversation
          chatId={openChatId}
          session={auth.session}
          undelivered={undelivered}
          onBack={leaveConversation}
          onToast={setToast}
        />
        {toastNode}
      </>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-lg flex-col">
      {toastNode}
      <Filters active={filter} onChange={setFilter} />

      {listError && <Centered title="Could not load chats" detail={listError} />}

      {!listError && chats === null && <Skeletons />}

      {!listError && chats?.length === 0 && (
        <Centered
          title="Nothing here yet"
          detail={
            filter === 'open'
              ? 'New conversations will show up as soon as someone writes to the bot.'
              : filter === 'mine'
                ? 'Chats you take will appear here.'
                : 'Closed conversations will be kept here.'
          }
        />
      )}

      {!listError && chats && chats.length > 0 && (
        <div className="flex flex-col gap-2 p-2">
          {chats.map((chat) => (
            <ChatCard
              key={chat.id}
              chat={chat}
              currentOperatorId={auth.session.operator.id}
              onOpen={() => setOpenChatId(chat.id)}
            />
          ))}
        </div>
      )}
    </main>
  );
}
