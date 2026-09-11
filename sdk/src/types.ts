export type WidgetEnvironment = 'sandbox' | 'production';

export type WidgetAuthMode = 'session' | 'privy';

export type WidgetDirection = 'on_ramp' | 'off_ramp' | 'wallet_to_wallet';

export interface WidgetTheme {
  primaryColor?: string;
  fontFamily?: string;
  borderRadius?: string;
}

export type WidgetEventType =
  | 'ready'
  | 'step_changed'
  | 'kyc_started'
  | 'rail_selected'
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

export interface SettlementMountConfig {
  onRampMode?: 'straight_through' | 'privy_then_forward';
  destinationAddress: string;
  destinationMemo?: string | null;
}

export interface MountOptions {
  /**
   * Required when `authMode` is omitted or `'session'`.
   * Ignored for `'privy'` (the iframe logs the user in with Privy).
   */
  clientToken?: string;
  authMode?: WidgetAuthMode;
  environment: WidgetEnvironment;
  apiBaseUrl?: string;
  widgetBaseUrl?: string;
  theme?: WidgetTheme;
  locale?: string;
  direction?: WidgetDirection;
  amount?: string;
  currency?: string;
  settlement?: SettlementMountConfig;
  onEvent?: (event: WidgetEvent) => void;
}

export interface MountHandle {
  destroy: () => void;
}

export const SDK_MESSAGE_PREFIX = 'echo-ramp:';

export interface InitMessage {
  type: `${typeof SDK_MESSAGE_PREFIX}init`;
  authMode: WidgetAuthMode;
  clientToken?: string;
  apiBaseUrl: string;
  environment: WidgetEnvironment;
  /** Host page origin. Widget posts events only to this origin — never `*`. */
  parentOrigin: string;
  theme?: WidgetTheme;
  locale?: string;
  direction?: WidgetDirection;
  amount?: string;
  currency?: string;
  settlement?: SettlementMountConfig;
}

export interface WidgetOutboundMessage {
  type: `${typeof SDK_MESSAGE_PREFIX}event`;
  event: WidgetEvent;
}

export interface SdkOutboundMessage {
  type: `${typeof SDK_MESSAGE_PREFIX}ack`;
}
