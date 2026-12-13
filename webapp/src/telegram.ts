/** Thin typed wrapper around the Telegram Mini App SDK loaded in index.html. */

interface TelegramButton {
  setText(text: string): void;
  show(): void;
  hide(): void;
  enable(): void;
  disable(): void;
  showProgress(leaveActive?: boolean): void;
  hideProgress(): void;
  onClick(callback: () => void): void;
  offClick(callback: () => void): void;
}

interface TelegramWebApp {
  initData: string;
  initDataUnsafe: { start_param?: string; user?: { id: number; first_name: string } };
  colorScheme: 'light' | 'dark';
  platform: string;
  ready(): void;
  expand(): void;
  close(): void;
  enableClosingConfirmation(): void;
  disableClosingConfirmation(): void;
  showConfirm(message: string, callback: (confirmed: boolean) => void): void;
  showAlert(message: string, callback?: () => void): void;
  MainButton: TelegramButton;
  BackButton: Omit<TelegramButton, 'setText' | 'enable' | 'disable' | 'showProgress' | 'hideProgress'>;
  HapticFeedback?: {
    impactOccurred(style: 'light' | 'medium' | 'heavy'): void;
    notificationOccurred(type: 'error' | 'success' | 'warning'): void;
  };
}

declare global {
  interface Window {
    Telegram?: { WebApp: TelegramWebApp };
  }
}

export const webApp: TelegramWebApp | null = window.Telegram?.WebApp ?? null;

/** Init data from Telegram, or a dev override for local testing in a browser. */
export function getInitData(): string {
  return webApp?.initData || import.meta.env.VITE_DEV_INIT_DATA || '';
}

/** Chat to open first: `?chat=` from a bot button or `startapp` from a direct link. */
export function getStartChatId(): number | null {
  const raw = new URLSearchParams(window.location.search).get('chat') ?? webApp?.initDataUnsafe.start_param ?? '';
  return /^-?\d+$/.test(raw) ? Number(raw) : null;
}

export function confirm(message: string): Promise<boolean> {
  return new Promise(resolve => {
    if (webApp?.showConfirm) {
      try {
        webApp.showConfirm(message, resolve);
        return;
      } catch {
        // Older clients don't support popups.
      }
    }
    resolve(window.confirm(message));
  });
}

export function haptic(type: 'success' | 'error' | 'warning' | 'light'): void {
  const feedback = webApp?.HapticFeedback;
  if (!feedback) return;
  if (type === 'light') feedback.impactOccurred('light');
  else feedback.notificationOccurred(type);
}
