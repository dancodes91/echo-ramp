export function openHostedUrl(url: string): Window | null {
  return window.open(url, 'echo-ramp-hosted', 'popup=yes,width=480,height=720');
}

export function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function asBoolean(value: unknown): boolean {
  return value === true;
}
