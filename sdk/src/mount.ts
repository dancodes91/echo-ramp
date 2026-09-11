import {
  IFRAME_ALLOW,
  IFRAME_SANDBOX,
  assertMountOptions,
  buildInitMessage,
  isInboundFromWidget,
  isWidgetEventMessage,
  postAckToWidget,
  postInitToIframe,
  relayWidgetEvent,
  resolveApiBaseUrl,
  resolveWidgetBaseUrl,
} from './post-message.js';
import type { MountHandle, MountOptions } from './types.js';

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
  assertMountOptions(options);

  const host = resolveContainer(container);
  const apiBaseUrl = resolveApiBaseUrl(options.environment, options.apiBaseUrl);
  const widgetBaseUrl = resolveWidgetBaseUrl(options.environment, options.widgetBaseUrl);
  const widgetOrigin = new URL(widgetBaseUrl).origin;
  const parentOrigin = window.location.origin;

  const iframe = document.createElement('iframe');
  iframe.setAttribute('title', 'Echo Ramp');
  // Nested Privy iframe + provider KYC popups need same-origin cookies and popups.
  iframe.setAttribute('sandbox', IFRAME_SANDBOX);
  iframe.setAttribute('allow', IFRAME_ALLOW);
  iframe.style.width = '100%';
  iframe.style.minHeight = '480px';
  iframe.style.border = 'none';
  iframe.style.display = 'block';
  iframe.src = `${widgetBaseUrl}/index.html`;

  host.innerHTML = '';
  host.appendChild(iframe);

  let destroyed = false;

  const onMessage = (event: MessageEvent) => {
    if (destroyed || !isInboundFromWidget(event, widgetOrigin, iframe.contentWindow)) {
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
    const initMessage = buildInitMessage(options, apiBaseUrl, parentOrigin);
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
