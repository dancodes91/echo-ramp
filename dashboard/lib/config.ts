export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE?.replace(/\/$/, '') || 'http://127.0.0.1:3000';

export const WIDGET_BASE =
  process.env.NEXT_PUBLIC_WIDGET_BASE?.replace(/\/$/, '') || 'http://127.0.0.1:5173';

export const POLL_MS = 2000;
