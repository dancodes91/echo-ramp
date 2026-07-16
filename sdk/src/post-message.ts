import type { InitMessage, SdkOutboundMessage, WidgetEvent, WidgetOutboundMessage } from './types.js';
import { SDK_MESSAGE_PREFIX } from './types.js';

const DEFAULT_API_BASE: Record<'sandbox' | 'production', string> = {
  sandbox: 'http://localhost:3000',
  production: 'https://api.echo.im',
};

const DEFAULT_WIDGET_BASE: Record<'sandbox' | 'production', string> = {
  sandbox: 'http://localhost:5173',
  production: 'https://cdn.echo.im/ramp/1.2/widget',
};

export function resolveApiBaseUrl(environment: 'sandbox' | 'production', override?: string): string {
  return (override ?? DEFAULT_API_BASE[environment]).replace(/\/$/, '');
}

export function resolveWidgetBaseUrl(environment: 'sandbox' | 'production', override?: string): string {
  const base = override ?? DEFAULT_WIDGET_BASE[environment];
  return base.replace(/\/$/, '');
}

export function isWidgetEventMessage(data: unknown): data is WidgetOutboundMessage {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as WidgetOutboundMessage).type === `${SDK_MESSAGE_PREFIX}event`
  );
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
