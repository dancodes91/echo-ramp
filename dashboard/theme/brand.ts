/**
 * Rheza brand palette. Shared by the app theme and the marketing page.
 * Ground through paper match the palette sheet; muted is the lighter value
 * the product UI already uses so secondary text stays readable.
 */
export const brand = {
  ground: '#100F26',
  surface: '#1C1A42',
  surfaceLift: '#27263B',
  surfaceHigher: '#3E3D51',
  accent: '#5D57E0',
  mist: '#8FA3E8',
  muted: '#C6C6D0',
  tertiary: '#9998A6',
  ink: '#F4F5F8',
  white: '#FFFFFF',
  error: '#E5596E',
  warning: '#E5B259',
  confirmed: '#4FD88C',
  errorLight: '#C34C5E',
  warningLight: '#907038',
  confirmedLight: '#308455',
  paperLight: '#F4F4FB',
  inkSecondaryLight: '#4A4A5E',
  /** Palette-sheet muted. Too dim for body copy on ground; use for hairlines. */
  sheetMuted: '#7B7FA6',
  gradientFrom: '#1E3A8A',
  gradientTo: '#5D57E0',
} as const;

export type Brand = typeof brand;

/** CSS custom properties for the landing page root. */
export function brandCssVars(): Record<string, string> {
  return {
    '--ground': brand.ground,
    '--surface': brand.surface,
    '--surface-lift': brand.surfaceLift,
    '--surface-higher': brand.surfaceHigher,
    '--accent': brand.accent,
    '--mist': brand.mist,
    '--muted': brand.muted,
    '--sheet-muted': brand.sheetMuted,
    '--ink': brand.ink,
    '--white': brand.white,
    '--confirmed': brand.confirmed,
    '--paper': brand.paperLight,
    '--ink-soft': brand.inkSecondaryLight,
    '--gradient-from': brand.gradientFrom,
    '--gradient-to': brand.gradientTo,
  };
}
