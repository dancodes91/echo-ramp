import {
  isWidgetEventMessage,
  postAckToWidget,
  postInitToIframe,
  relayWidgetEvent,
  resolveApiBaseUrl,
  resolveWidgetBaseUrl,
} from './post-message.js';
import type { InitMessage, MountHandle, MountOptions } from './types.js';
import { SDK_MESSAGE_PREFIX } from './types.js';

function resolveContainer(container: string | HTMLElement): HTMLElement {
  if (typeof container === 'string') {
    const el = document.querySelector(container);
    if (!el || !(el instanceof HTMLElement)) {
      throw new Error(`EchoRamp: container not found: ${container}`);
    }
    return el;
  }
  return container;
}

export function mount(container: string | HTMLElement, options: MountOptions): MountHandle {
  if (!options.clientToken) {
    throw new Error('EchoRamp: clientToken is required');
  }

  const host = resolveContainer(container);
  const apiBaseUrl = resolveApiBaseUrl(options.environment, options.apiBaseUrl);
  const widgetBaseUrl = resolveWidgetBaseUrl(options.environment, options.widgetBaseUrl);
  const widgetOrigin = new URL(widgetBaseUrl).origin;

  const iframe = document.createElement('iframe');
  iframe.setAttribute('title', 'Echo Ramp');
  // The embedded wallet opens a provider-hosted popup for passkey approval and
  // keeps its session in a cookie on the widget origin, so the popup and
  // same-origin tokens are required for wallet connect to work at all.
  iframe.setAttribute(
    'sandbox',
    'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms',
  );
  iframe.style.width = '100%';
  iframe.style.minHeight = '480px';
  iframe.style.border = 'none';
  iframe.style.display = 'block';
  iframe.src = `${widgetBaseUrl}/index.html`;

  host.innerHTML = '';
  host.appendChild(iframe);

  let destroyed = false;

  const onMessage = (event: MessageEvent) => {
    if (destroyed || event.source !== iframe.contentWindow) {
      return;
    }
    if (event.origin !== widgetOrigin) {
      return;
    }
    if (!isWidgetEventMessage(event.data)) {
      return;
    }

    const widgetEvent = event.data.event;
    if (widgetEvent.type === 'resize' && typeof widgetEvent.height === 'number') {
      iframe.style.height = `${widgetEvent.height}px`;
    }
    relayWidgetEvent(widgetEvent, options.onEvent);
  };

  window.addEventListener('message', onMessage);

  const onLoad = () => {
    if (destroyed) {
      return;
    }
    const initMessage: InitMessage = {
      type: `${SDK_MESSAGE_PREFIX}init`,
      clientToken: options.clientToken,
      apiBaseUrl,
      environment: options.environment,
      theme: options.theme,
      locale: options.locale ?? 'en',
    };
    postInitToIframe(iframe, widgetOrigin, initMessage);
    postAckToWidget(iframe, widgetOrigin);
  };

  iframe.addEventListener('load', onLoad);

  return {
    destroy() {
      if (destroyed) {
        return;
      }
      destroyed = true;
      window.removeEventListener('message', onMessage);
      iframe.removeEventListener('load', onLoad);
      host.innerHTML = '';
      options.onEvent?.({ type: 'destroyed' });
    },
  };
}
