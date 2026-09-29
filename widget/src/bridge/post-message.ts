import type { InitMessage, WidgetEvent, WidgetTheme } from '../types.js';
import { SDK_MESSAGE_PREFIX } from '../types.js';

let eventTargetOrigin: string | null = null;
let latestInit: InitMessage | null = null;
let initCaptureInstalled = false;
const initSubscribers = new Set<(message: InitMessage) => void>();

export function getEventTargetOrigin(): string | null {
  return eventTargetOrigin;
}

export function resetEventTargetOrigin(): void {
  eventTargetOrigin = null;
  latestInit = null;
}

export function isTrustedInit(eventOrigin: string, data: unknown): data is InitMessage {
  if (typeof data !== 'object' || data === null) {
    return false;
  }
  const message = data as Partial<InitMessage>;
  if (message.type !== `${SDK_MESSAGE_PREFIX}init`) {
    return false;
  }
  if (typeof message.apiBaseUrl !== 'string' || message.apiBaseUrl.length === 0) {
    return false;
  }
  if (typeof message.parentOrigin !== 'string' || message.parentOrigin.length === 0) {
    return false;
  }
  if (message.parentOrigin === '*') {
    return false;
  }
  if (eventOrigin !== message.parentOrigin) {
    return false;
  }
  const authMode = message.authMode ?? 'session';
  if (authMode !== 'session' && authMode !== 'privy') {
    return false;
  }
  if (authMode === 'session' && !message.clientToken) {
    return false;
  }
  return true;
}

function acceptSdkInit(event: MessageEvent): void {
  if (!isTrustedInit(event.origin, event.data)) {
    return;
  }
  eventTargetOrigin = event.data.parentOrigin;
  latestInit = event.data;
  for (const subscriber of initSubscribers) {
    subscriber(event.data);
  }
}

/**
 * Start listening before React mounts. The SDK posts init once, on the iframe
 * load event, which can fire before the first effect subscribes.
 */
export function captureSdkInit(): void {
  if (initCaptureInstalled) {
    return;
  }
  initCaptureInstalled = true;
  window.addEventListener('message', acceptSdkInit);
}

/** Delivers the init already received (if any), then every later trusted init. */
export function listenForSdkInit(onInit: (message: InitMessage) => void): () => void {
  captureSdkInit();
  initSubscribers.add(onInit);
  if (latestInit) {
    onInit(latestInit);
  }
  return () => {
    initSubscribers.delete(onInit);
  };
}

export function emitWidgetEvent(event: WidgetEvent): void {
  if (window.parent === window) {
    return;
  }
  const target = eventTargetOrigin;
  if (!target || target === '*') {
    return;
  }
  window.parent.postMessage({ type: `${SDK_MESSAGE_PREFIX}event`, event }, target);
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
