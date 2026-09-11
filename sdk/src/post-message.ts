import type {
  InitMessage,
  MountOptions,
  SdkOutboundMessage,
  WidgetAuthMode,
  WidgetEvent,
  WidgetOutboundMessage,
} from './types.js';
import { SDK_MESSAGE_PREFIX } from './types.js';

const DEFAULT_API_BASE: Record<'sandbox' | 'production', string> = {
  sandbox: 'http://localhost:3000',
  production: 'https://api.echo.im',
};

const DEFAULT_WIDGET_BASE: Record<'sandbox' | 'production', string> = {
  sandbox: 'http://localhost:5173',
  production: 'https://cdn.echo.im/ramp/1.2/widget',
};

export const IFRAME_SANDBOX =
  'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms';

/** Passkeys, clipboard, and card onramp inside the nested Privy iframe. */
export const IFRAME_ALLOW =
  'publickey-credentials-get *; publickey-credentials-create *; clipboard-write; payment';

export function resolveApiBaseUrl(environment: 'sandbox' | 'production', override?: string): string {
  return (override ?? DEFAULT_API_BASE[environment]).replace(/\/$/, '');
}

export function resolveWidgetBaseUrl(environment: 'sandbox' | 'production', override?: string): string {
  const base = override ?? DEFAULT_WIDGET_BASE[environment];
  return base.replace(/\/$/, '');
}

export function resolveAuthMode(options: Pick<MountOptions, 'authMode'>): WidgetAuthMode {
  return options.authMode ?? 'session';
}

export function assertMountOptions(options: MountOptions): void {
  const mode = resolveAuthMode(options);
  if (mode === 'session' && !options.clientToken) {
    throw new Error('EchoRamp: clientToken is required');
  }
}

export function buildInitMessage(
  options: MountOptions,
  apiBaseUrl: string,
  parentOrigin: string,
): InitMessage {
  const authMode = resolveAuthMode(options);
  return {
    type: `${SDK_MESSAGE_PREFIX}init`,
    authMode,
    ...(authMode === 'session' && options.clientToken ? { clientToken: options.clientToken } : {}),
    apiBaseUrl,
    environment: options.environment,
    parentOrigin,
    theme: options.theme,
    locale: options.locale ?? 'en',
    direction: options.direction,
    amount: options.amount,
    currency: options.currency,
    settlement: options.settlement,
  };
}

export function isInboundFromWidget(
  event: Pick<MessageEvent, 'origin' | 'source'>,
  widgetOrigin: string,
  iframeWindow: Window | null,
): boolean {
  return event.source === iframeWindow && event.origin === widgetOrigin;
}

export function isWidgetEventMessage(data: unknown): data is WidgetOutboundMessage {
  if (typeof data !== 'object' || data === null) {
    return false;
  }
  const message = data as { type?: unknown; event?: unknown };
  if (message.type !== `${SDK_MESSAGE_PREFIX}event`) {
    return false;
  }
  if (typeof message.event !== 'object' || message.event === null) {
    return false;
  }
  const event = message.event as { type?: unknown };
  return typeof event.type === 'string';
}

export function postInitToIframe(
  iframe: HTMLIFrameElement,
  widgetOrigin: string,
  message: InitMessage,
): void {
  iframe.contentWindow?.postMessage(message, widgetOrigin);
}

export function postAckToWidget(iframe: HTMLIFrameElement, widgetOrigin: string): void {
  const message: SdkOutboundMessage = { type: `${SDK_MESSAGE_PREFIX}ack` };
  iframe.contentWindow?.postMessage(message, widgetOrigin);
}

export function relayWidgetEvent(event: WidgetEvent, onEvent?: (e: WidgetEvent) => void): void {
  onEvent?.(event);
}

export { DEFAULT_API_BASE, DEFAULT_WIDGET_BASE };
