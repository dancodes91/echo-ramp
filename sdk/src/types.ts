export type WidgetEnvironment = 'sandbox' | 'production';

export interface WidgetTheme {
  primaryColor?: string;
  fontFamily?: string;
  borderRadius?: string;
}

export type WidgetEventType =
  | 'ready'
  | 'step_changed'
  | 'kyc_started'
  | 'quote_ready'
  | 'order_submitted'
  | 'completed'
  | 'failed'
  | 'resize'
  | 'error'
  | 'session_expired'
  | 'destroyed';

export interface WidgetEvent {
  type: WidgetEventType;
  sessionId?: string;
  step?: string;
  state?: string;
  height?: number;
  message?: string;
  detail?: Record<string, unknown>;
}

export interface MountOptions {
  clientToken: string;
  environment: WidgetEnvironment;
  apiBaseUrl?: string;
  widgetBaseUrl?: string;
  theme?: WidgetTheme;
  locale?: string;
  onEvent?: (event: WidgetEvent) => void;
}

export interface MountHandle {
  destroy: () => void;
}

export const SDK_MESSAGE_PREFIX = 'echo-ramp:';

export interface InitMessage {
  type: `${typeof SDK_MESSAGE_PREFIX}init`;
  clientToken: string;
  apiBaseUrl: string;
  environment: WidgetEnvironment;
  theme?: WidgetTheme;
  locale?: string;
}

export interface WidgetOutboundMessage {
  type: `${typeof SDK_MESSAGE_PREFIX}event`;
  event: WidgetEvent;
}

export interface SdkOutboundMessage {
  type: `${typeof SDK_MESSAGE_PREFIX}ack`;
}
