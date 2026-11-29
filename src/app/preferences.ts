import type { AppSettings } from '@/services/settings';
import { useToastStore } from '@/stores/toasts';
import type { TextSize } from '@/types/bindings/TextSize';

/**
 * Root font size of each text size. Every size of the interface (text, spacing, components) is expressed in
 * rem, so the whole interface grows in proportion: the brand and the layout stay the same (specification §15.2).
 */
export const TEXT_SCALE: Record<TextSize, string | null> = {
  standard: null,
  large: '112.5%',
  larger: '125%',
};

export type AppliedPreferences = Pick<
  AppSettings,
  'textSize' | 'motion' | 'notificationDuration' | 'notificationConfirmations'
>;

/** Applies the appearance preferences to the document, and the notification preferences to the notifications. */
export function applyPreferences(settings: AppliedPreferences): void {
  const root = document.documentElement;
  const scale = TEXT_SCALE[settings.textSize];
  if (scale === null) {
    root.style.removeProperty('font-size');
  } else {
    root.style.fontSize = scale;
  }
  if (settings.motion === 'reduced') {
    // base.css applies the same rules as for the reduced-motion preference of the operating system.
    root.dataset.motion = 'reduced';
  } else {
    delete root.dataset.motion;
  }
  useToastStore.getState().setPreferences({
    duration: settings.notificationDuration,
    confirmations: settings.notificationConfirmations,
  });
}
