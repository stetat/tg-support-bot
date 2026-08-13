/**
 * Access to the Telegram WebApp SDK.
 *
 * Loaded by a script tag in index.html rather than an npm wrapper, so the
 * version always matches the client that opened us. That means it may simply
 * not be there — in a plain browser tab it never is.
 */

type WebApp = {
  initData: string;
  ready: () => void;
  expand: () => void;
  colorScheme?: string;
};

declare global {
  interface Window {
    Telegram?: { WebApp?: WebApp };
  }
}

export function webApp(): WebApp | null {
  return window.Telegram?.WebApp ?? null;
}

/** Tells Telegram the app is painted and asks for the full sheet height. */
export function initTelegram(): void {
  const app = webApp();
  if (!app) {
    return;
  }
  app.ready();
  app.expand();
}

/** Empty outside Telegram, which is exactly how we detect a browser tab. */
export function initData(): string {
  return webApp()?.initData ?? '';
}
