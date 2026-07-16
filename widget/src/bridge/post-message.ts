import type { InitMessage, WidgetEvent, WidgetTheme } from '../types.js';
import { SDK_MESSAGE_PREFIX } from '../types.js';

export interface WidgetBridgeConfig {
  onInit: (message: InitMessage) => void;
}

export function listenForSdkInit(onInit: (message: InitMessage) => void): () => void {
  const handler = (event: MessageEvent) => {
    const data = event.data as InitMessage;
    if (data?.type !== `${SDK_MESSAGE_PREFIX}init`) {
      return;
    }
    if (!data.clientToken || !data.apiBaseUrl) {
      return;
    }
    onInit(data);
  };
  window.addEventListener('message', handler);
  return () => window.removeEventListener('message', handler);
}

export function emitWidgetEvent(event: WidgetEvent): void {
  if (window.parent === window) {
    return;
  }
  window.parent.postMessage(
    { type: `${SDK_MESSAGE_PREFIX}event`, event },
    '*',
  );
}

export function reportResize(height: number): void {
  emitWidgetEvent({ type: 'resize', height });
}

export function applyTheme(theme?: WidgetTheme): void {
  const root = document.documentElement;
  if (theme?.primaryColor) {
    root.style.setProperty('--echo-primary', theme.primaryColor);
    root.style.setProperty('--echo-primary-end', theme.primaryColor);
    root.style.setProperty('--echo-primary-soft', `${theme.primaryColor}24`);
  }
  if (theme?.fontFamily) {
    root.style.setProperty('--echo-font', theme.fontFamily);
  }
  if (theme?.borderRadius) {
    root.style.setProperty('--echo-radius', theme.borderRadius);
  }
}
