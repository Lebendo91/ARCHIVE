import { create } from 'zustand';
import type { NotificationDuration } from '@/types/bindings/NotificationDuration';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  description?: string;
  /** Display time in milliseconds. */
  duration: number;
  /** False while the exit animation plays, just before the toast is removed. */
  open: boolean;
}

export interface ToastOptions {
  description?: string;
  duration?: number;
  /**
   * The notification tells something found nowhere else on screen (where data was kept, for instance): it is
   * shown even when the user turned the confirmations off.
   */
  essential?: boolean;
}

/** Notification preferences of the settings (specification §15.1). */
export interface ToastPreferences {
  duration: NotificationDuration;
  /** False: confirmations of completed actions are not shown. Errors and warnings always are. */
  confirmations: boolean;
}

export const DEFAULT_TOAST_PREFERENCES: ToastPreferences = {
  duration: 'standard',
  confirmations: true,
};

/** Errors stay longer on screen so that they can be read and acted upon. */
export const DEFAULT_TOAST_DURATION: Record<ToastTone, number> = {
  success: 5_000,
  info: 5_000,
  warning: 8_000,
  error: 10_000,
};

export const MAX_VISIBLE_TOASTS = 4;
const EXIT_ANIMATION_MS = 200;

interface ToastState {
  toasts: ToastItem[];
  preferences: ToastPreferences;
  setPreferences: (preferences: ToastPreferences) => void;
  /** Returns the id of the notification, or `null` when the preferences leave it out. */
  push: (tone: ToastTone, title: string, options?: ToastOptions) => string | null;
  close: (id: string) => void;
}

let sequence = 0;

/** Display time of a notification under the preferences: longer, or until it is closed. */
export function displayTime(base: number, duration: NotificationDuration): number {
  switch (duration) {
    case 'standard':
      return base;
    case 'long':
      return base * 2;
    case 'until_closed':
      return Infinity;
  }
}

export const useToastStore = create<ToastState>()((set, get) => ({
  toasts: [],
  preferences: DEFAULT_TOAST_PREFERENCES,
  setPreferences: (preferences) => {
    set({ preferences });
  },
  push: (tone, title, options = {}) => {
    const { preferences } = get();
    if (tone === 'success' && !preferences.confirmations && options.essential !== true) {
      return null;
    }
    sequence += 1;
    const id = `toast-${sequence}`;
    const item: ToastItem = {
      id,
      tone,
      title,
      duration: displayTime(options.duration ?? DEFAULT_TOAST_DURATION[tone], preferences.duration),
      open: true,
      ...(options.description === undefined ? {} : { description: options.description }),
    };
    set((state) => ({ toasts: [...state.toasts, item].slice(-MAX_VISIBLE_TOASTS) }));
    return id;
  },
  close: (id) => {
    set((state) => ({
      toasts: state.toasts.map((toast) => (toast.id === id ? { ...toast, open: false } : toast)),
    }));
    setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
    }, EXIT_ANIMATION_MS);
  },
}));

/** Shows a notification. Use it for the outcome of user actions (spec §17.2). */
export const toast = {
  success: (title: string, options?: ToastOptions) =>
    useToastStore.getState().push('success', title, options),
  error: (title: string, options?: ToastOptions) =>
    useToastStore.getState().push('error', title, options),
  warning: (title: string, options?: ToastOptions) =>
    useToastStore.getState().push('warning', title, options),
  info: (title: string, options?: ToastOptions) =>
    useToastStore.getState().push('info', title, options),
};
