import { alpha, createTheme, type PaletteMode, type Theme } from '@mui/material/styles';

import { brand } from './brand';

export type ThemeMode = PaletteMode;

declare module '@mui/material/styles' {
  interface TypeBackground {
    paperElevation?: string;
    paperElevationHigher?: string;
  }
  interface Theme {
    borderRadius: {
      default: string;
      medium: string;
      small: string;
      tiny: string;
      full: string;
    };
    gap: {
      default: string;
      tiny: string;
      small: string;
      large: string;
    };
  }
  interface ThemeOptions {
    borderRadius?: Theme['borderRadius'];
    gap?: Theme['gap'];
  }
}

const BUTTON_HEIGHT = 40;
const RADIUS = 8;

const borderRadius = {
  default: '8px',
  medium: '8px',
  small: '8px',
  tiny: '4px',
  full: '9999px',
};

const gap = {
  default: '0.5rem',
  tiny: '0.125rem',
  small: '0.25rem',
  large: '1rem',
};

const palettes = {
  light: {
    mode: 'light' as PaletteMode,
    primary: { main: brand.accent, contrastText: brand.white },
    secondary: { main: brand.mist, contrastText: brand.ground },
    success: { main: brand.confirmedLight },
    error: { main: brand.errorLight },
    warning: { main: brand.warningLight },
    info: { main: brand.accent },
    divider: 'rgba(16, 15, 38, 0.1)',
    text: { primary: brand.ground, secondary: brand.inkSecondaryLight },
    action: {
      hover: 'rgba(93, 87, 224, 0.06)',
      selected: 'rgba(93, 87, 224, 0.1)',
      disabled: 'rgba(16, 15, 38, 0.28)',
      disabledBackground: 'rgba(16, 15, 38, 0.06)',
    },
    background: {
      default: brand.paperLight,
      paper: brand.white,
      paperElevation: brand.paperLight,
      paperElevationHigher: '#ECEEF8',
    },
  },
  dark: {
    mode: 'dark' as PaletteMode,
    primary: { main: brand.accent, contrastText: brand.white },
    secondary: { main: brand.mist, contrastText: brand.ground },
    success: { main: brand.confirmed },
    error: { main: brand.error },
    warning: { main: brand.warning },
    info: { main: brand.mist },
    divider: 'rgba(255, 255, 255, 0.1)',
    text: { primary: brand.ink, secondary: brand.muted },
    action: {
      hover: 'rgba(93, 87, 224, 0.12)',
      selected: 'rgba(93, 87, 224, 0.18)',
      disabled: 'rgba(168, 170, 191, 0.4)',
      disabledBackground: 'rgba(168, 170, 191, 0.08)',
    },
    background: {
      default: brand.ground,
      paper: brand.surface,
      paperElevation: brand.surfaceLift,
      paperElevationHigher: brand.surfaceHigher,
    },
  },
};

function alertTone(theme: Theme, color: string) {
  return {
    backgroundColor: alpha(color, theme.palette.mode === 'light' ? 0.08 : 0.14),
    color: theme.palette.text.primary,
    border: `1px solid ${alpha(color, theme.palette.mode === 'light' ? 0.18 : 0.28)}`,
    '& .MuiAlert-icon': { color },
    '& .MuiAlert-action .MuiButton-root': {
      color: theme.palette.text.primary,
      backgroundColor: 'transparent',
      '&:hover': {
        backgroundColor: alpha(color, 0.12),
      },
    },
  };
}

function flatPrimary(theme: Theme) {
  return {
    backgroundImage: 'none',
    backgroundColor: brand.accent,
    color: brand.white,
    boxShadow: 'none',
    '&:hover': {
      backgroundImage: 'none',
      backgroundColor: brand.accent,
      opacity: 0.92,
      boxShadow: 'none',
    },
    '&.Mui-disabled': {
      backgroundImage: 'none',
      backgroundColor: theme.palette.action.disabledBackground,
      color: theme.palette.action.disabled,
      boxShadow: 'none',
      opacity: 1,
    },
  };
}

export function createEchoTheme(mode: PaletteMode): Theme {
  const palette = palettes[mode];

  return createTheme({
    spacing: 8,
    shape: { borderRadius: RADIUS },
    borderRadius,
    gap,
    palette,
    typography: {
      fontFamily:
        '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
      fontWeightLight: 300,
      fontWeightRegular: 400,
      fontWeightMedium: 500,
      fontWeightBold: 600,
      h1: { fontWeight: 500, fontSize: '2.875rem', letterSpacing: '-0.025em', lineHeight: 1.12 },
      h2: { fontWeight: 500, fontSize: '2rem', letterSpacing: '-0.02em', lineHeight: 1.2 },
      h3: { fontWeight: 500, fontSize: '1.5rem', letterSpacing: '-0.01em', lineHeight: 1.3 },
      h4: { fontWeight: 500, letterSpacing: '-0.02em' },
      h6: { fontSize: '1.125rem', fontWeight: 500, letterSpacing: '-0.01em' },
      body1: { fontWeight: 400, fontSize: '1rem', lineHeight: 1.55 },
      body2: { fontWeight: 400, fontSize: '0.875rem', lineHeight: 1.45 },
      button: { textTransform: 'none', fontWeight: 500, letterSpacing: 0 },
      caption: { fontWeight: 400, fontSize: '0.875rem', lineHeight: 1.45 },
      overline: {
        fontWeight: 600,
        fontSize: '0.75rem',
        letterSpacing: '0.14em',
        lineHeight: 1.4,
        textTransform: 'uppercase',
      },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          body: {
            backgroundColor: palette.background.default,
            color: palette.text.primary,
          },
          'html, body, *': {
            scrollbarWidth: 'thin',
            scrollbarColor: `${brand.accent} transparent`,
          },
          '*::-webkit-scrollbar': {
            width: 8,
            height: 8,
          },
          '*::-webkit-scrollbar-track, *::-webkit-scrollbar-corner': {
            background: 'transparent',
          },
          '*::-webkit-scrollbar-thumb': {
            backgroundColor: brand.accent,
            borderRadius: 8,
          },
          '*::-webkit-scrollbar-thumb:hover': {
            backgroundColor: brand.mist,
          },
          '*::-webkit-scrollbar-button': {
            display: 'none',
            width: 0,
            height: 0,
          },
        },
      },
      MuiButton: {
        defaultProps: { disableRipple: true, size: 'medium', disableElevation: true },
        styleOverrides: {
          root: ({ ownerState }) => ({
            borderRadius: RADIUS,
            fontWeight: 500,
            textTransform: 'none',
            letterSpacing: 0,
            minHeight: BUTTON_HEIGHT,
            paddingLeft: 16,
            paddingRight: 16,
            boxShadow: 'none',
            width: ownerState.fullWidth ? '100%' : 'max-content',
            maxWidth: '100%',
            '&:hover': { boxShadow: 'none' },
            '&.Mui-focusVisible': {
              outline: `2px solid ${brand.mist}`,
              outlineOffset: 2,
            },
            '& .MuiButton-startIcon, & .MuiButton-endIcon': { color: 'inherit' },
          }),
          sizeSmall: {
            minHeight: 32,
            paddingLeft: 12,
            paddingRight: 12,
          },
          contained: ({ theme, ownerState }) => {
            if (ownerState.color === 'secondary' || ownerState.color === 'inherit') {
              return {};
            }
            return flatPrimary(theme);
          },
          containedPrimary: ({ theme }) => flatPrimary(theme),
          containedSecondary: ({ theme }) => ({
            backgroundImage: 'none',
            backgroundColor: theme.palette.background.paper,
            color: theme.palette.text.primary,
            border: `1px solid ${theme.palette.divider}`,
            boxShadow: 'none',
            '&:hover': {
              backgroundColor: theme.palette.background.paperElevation,
              borderColor: alpha(theme.palette.primary.main, 0.4),
              boxShadow: 'none',
            },
          }),
          outlined: ({ theme }) => ({
            backgroundColor: theme.palette.background.paper,
            borderWidth: 1,
            borderColor: theme.palette.divider,
            color: theme.palette.text.primary,
            '&:hover': {
              backgroundColor: theme.palette.background.paperElevation,
              borderWidth: 1,
              borderColor: alpha(theme.palette.primary.main, 0.45),
            },
          }),
          outlinedPrimary: ({ theme }) => ({
            backgroundColor: theme.palette.background.paper,
            borderColor: alpha(theme.palette.primary.main, 0.4),
            color: theme.palette.text.primary,
            '&:hover': {
              backgroundColor: theme.palette.action.hover,
              borderColor: theme.palette.primary.main,
            },
          }),
          text: ({ theme }) => ({
            color: theme.palette.text.primary,
            backgroundColor: 'transparent',
            minHeight: 40,
            minWidth: 0,
            paddingLeft: 12,
            paddingRight: 12,
            '&:hover': {
              color: theme.palette.text.primary,
              backgroundColor: theme.palette.action.hover,
            },
          }),
          textPrimary: ({ theme }) => ({
            color: theme.palette.primary.main,
            '&:hover': {
              color: theme.palette.primary.main,
              backgroundColor: theme.palette.action.hover,
            },
          }),
          textInherit: ({ theme }) => ({
            color: theme.palette.text.primary,
            '&:hover': {
              color: theme.palette.text.primary,
              backgroundColor: theme.palette.action.hover,
            },
          }),
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: ({ theme }) => ({
            width: 40,
            height: 40,
            borderRadius: RADIUS,
            color: theme.palette.text.secondary,
            '&:hover': {
              backgroundColor: theme.palette.action.hover,
              color: theme.palette.text.primary,
            },
          }),
        },
      },
      MuiToggleButton: {
        styleOverrides: {
          root: ({ theme }) => ({
            textTransform: 'none',
            fontWeight: 500,
            minHeight: BUTTON_HEIGHT,
            borderRadius: RADIUS,
            paddingLeft: 16,
            paddingRight: 16,
            borderColor: theme.palette.divider,
            '&.Mui-selected': {
              backgroundColor: alpha(theme.palette.primary.main, 0.16),
              color: theme.palette.text.primary,
              borderColor: alpha(theme.palette.primary.main, 0.45),
              '&:hover': {
                backgroundColor: alpha(theme.palette.primary.main, 0.22),
              },
            },
          }),
        },
      },
      MuiToggleButtonGroup: {
        defaultProps: { size: 'medium', exclusive: true },
        styleOverrides: {
          root: {
            gap: 8,
          },
          grouped: {
            borderRadius: `${RADIUS}px !important`,
            border: '1px solid !important',
          },
        },
      },
      MuiSwitch: {
        styleOverrides: {
          root: {
            '& .MuiSwitch-track': { opacity: 1 },
          },
          switchBase: ({ theme }) => ({
            color: theme.palette.mode === 'dark' ? brand.muted : brand.inkSecondaryLight,
            '&:hover': {
              backgroundColor: alpha(theme.palette.primary.main, 0.08),
            },
            '&.Mui-checked': {
              color: brand.white,
              '&:hover': {
                backgroundColor: alpha(theme.palette.primary.main, 0.16),
              },
              '& + .MuiSwitch-track': {
                backgroundColor: theme.palette.primary.main,
                opacity: 1,
              },
              '& .MuiSwitch-thumb': {
                backgroundColor: brand.white,
              },
            },
            '&.Mui-focusVisible': {
              outline: `2px solid ${brand.mist}`,
              outlineOffset: 2,
            },
          }),
          thumb: {
            boxShadow: 'none',
          },
          track: ({ theme }) => ({
            borderRadius: 11,
            backgroundColor: theme.palette.mode === 'dark' ? brand.surfaceHigher : '#C8C8D6',
            opacity: 1,
          }),
        },
      },
      MuiAlert: {
        defaultProps: { variant: 'standard' },
        styleOverrides: {
          root: {
            borderRadius: RADIUS,
            alignItems: 'center',
            boxShadow: 'none',
            padding: '16px 20px',
          },
          standardWarning: ({ theme }) => alertTone(theme, theme.palette.warning.main),
          standardInfo: ({ theme }) => alertTone(theme, theme.palette.info.main),
          standardError: ({ theme }) => alertTone(theme, theme.palette.error.main),
          standardSuccess: ({ theme }) => alertTone(theme, theme.palette.success.main),
          outlinedWarning: ({ theme }) => alertTone(theme, theme.palette.warning.main),
          outlinedInfo: ({ theme }) => alertTone(theme, theme.palette.info.main),
          outlinedError: ({ theme }) => alertTone(theme, theme.palette.error.main),
          outlinedSuccess: ({ theme }) => alertTone(theme, theme.palette.success.main),
        },
      },
      MuiChip: {
        defaultProps: { size: 'small', variant: 'outlined' },
        styleOverrides: {
          root: ({ theme }) => ({
            height: 32,
            fontWeight: 500,
            borderRadius: RADIUS,
            borderColor: theme.palette.divider,
            color: theme.palette.text.secondary,
            backgroundColor: 'transparent',
          }),
          colorPrimary: ({ theme }) => ({
            color: theme.palette.primary.main,
            borderColor: alpha(theme.palette.primary.main, 0.28),
            backgroundColor: alpha(theme.palette.primary.main, 0.08),
          }),
          colorSuccess: ({ theme }) => ({
            color: theme.palette.success.main,
            borderColor: alpha(theme.palette.success.main, 0.28),
            backgroundColor: alpha(theme.palette.success.main, 0.08),
            borderRadius: 9999,
          }),
          colorWarning: ({ theme }) => ({
            color: theme.palette.warning.main,
            borderColor: alpha(theme.palette.warning.main, 0.28),
            backgroundColor: alpha(theme.palette.warning.main, 0.08),
            borderRadius: 9999,
          }),
          colorError: ({ theme }) => ({
            color: theme.palette.error.main,
            borderColor: alpha(theme.palette.error.main, 0.28),
            backgroundColor: alpha(theme.palette.error.main, 0.08),
            borderRadius: 9999,
          }),
          colorInfo: ({ theme }) => ({
            color: theme.palette.info.main,
            borderColor: alpha(theme.palette.info.main, 0.28),
            backgroundColor: alpha(theme.palette.info.main, 0.08),
          }),
          filled: ({ theme }) => ({
            backgroundColor: theme.palette.background.paperElevation,
            color: theme.palette.text.primary,
            borderColor: 'transparent',
          }),
          filledPrimary: ({ theme }) => ({
            backgroundColor: theme.palette.primary.main,
            color: theme.palette.primary.contrastText,
            borderColor: theme.palette.primary.main,
            '&:hover': {
              backgroundColor: theme.palette.primary.main,
            },
          }),
        },
      },
      MuiPaper: {
        styleOverrides: {
          root: {
            backgroundImage: 'none',
          },
        },
      },
      MuiCard: {
        defaultProps: { elevation: 0 },
        styleOverrides: {
          root: ({ theme }) => ({
            borderRadius: RADIUS,
            border: `1px solid ${theme.palette.divider}`,
            backgroundImage: 'none',
            backgroundColor: theme.palette.background.paper,
            boxShadow:
              theme.palette.mode === 'light' ? '0 1px 2px rgba(16, 15, 38, 0.06)' : 'none',
          }),
        },
      },
      MuiCardContent: {
        styleOverrides: {
          root: {
            padding: 24,
            '&:last-child': {
              paddingBottom: 24,
            },
          },
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: {
            borderRadius: RADIUS,
            backgroundImage: 'none',
          },
        },
      },
      MuiBackdrop: {
        styleOverrides: {
          root: ({ theme, ownerState }) =>
            ownerState.invisible
              ? {
                  backgroundColor: 'transparent',
                  backdropFilter: 'none',
                }
              : {
                  backgroundColor: alpha(theme.palette.background.default, 0.72),
                  backdropFilter: 'blur(6px)',
                },
        },
      },
      MuiListItemIcon: {
        styleOverrides: {
          root: ({ theme }) => ({
            color: theme.palette.text.secondary,
            minWidth: 40,
          }),
        },
      },
      MuiMenuItem: {
        styleOverrides: {
          root: ({ theme }) => ({
            color: theme.palette.text.primary,
            borderRadius: RADIUS,
            minHeight: 32,
            fontSize: '0.875rem',
            paddingTop: 6,
            paddingBottom: 6,
          }),
        },
      },
      MuiMenu: {
        defaultProps: {
          disableScrollLock: true,
        },
        styleOverrides: {
          paper: ({ theme }) => ({
            borderRadius: RADIUS,
            marginTop: 4,
            border: `1px solid ${theme.palette.divider}`,
            backgroundColor: theme.palette.background.paper,
            backgroundImage: 'none',
          }),
          list: {
            padding: 4,
          },
        },
      },
      MuiTextField: {
        defaultProps: { variant: 'outlined', size: 'small', fullWidth: true },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: ({ theme }) => ({
            borderRadius: RADIUS,
            backgroundColor: theme.palette.background.paper,
            outline: 'none',
            '&.Mui-focused': {
              outline: 'none',
            },
            '& .MuiOutlinedInput-notchedOutline': {
              borderColor: theme.palette.divider,
            },
            '& .MuiOutlinedInput-notchedOutline legend': {
              fontWeight: 500,
            },
            '&:hover .MuiOutlinedInput-notchedOutline': {
              borderColor: alpha(theme.palette.primary.main, 0.45),
            },
            '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
              borderWidth: 1,
              borderColor: theme.palette.primary.main,
            },
            '& .MuiSelect-select': {
              paddingRight: 32,
            },
          }),
          input: {
            padding: '8px 12px',
            fontSize: '0.875rem',
          },
          inputSizeSmall: {
            paddingTop: 8,
            paddingBottom: 8,
          },
        },
      },
      MuiSelect: {
        styleOverrides: {
          select: {
            minHeight: 'unset',
            display: 'flex',
            alignItems: 'center',
          },
          icon: ({ theme }) => ({
            color: theme.palette.text.secondary,
          }),
        },
      },
      MuiInputLabel: {
        styleOverrides: {
          root: {
            fontWeight: 500,
            letterSpacing: 0,
            textTransform: 'none',
            color: brand.tertiary,
          },
        },
      },
      MuiFormHelperText: {
        styleOverrides: {
          root: {
            marginLeft: 0,
            fontSize: '0.75rem',
          },
        },
      },
      MuiTabs: {
        styleOverrides: {
          root: {
            minHeight: 44,
          },
          indicator: ({ theme }) => ({
            height: 2,
            borderRadius: 1,
            backgroundColor: theme.palette.primary.main,
          }),
        },
      },
      MuiTab: {
        styleOverrides: {
          root: {
            textTransform: 'none',
            fontWeight: 500,
            minHeight: 44,
            paddingLeft: 4,
            paddingRight: 20,
            marginRight: 8,
          },
        },
      },
      MuiTableCell: {
        styleOverrides: {
          root: {
            fontVariantNumeric: 'tabular-nums',
          },
        },
      },
    },
  });
}

export const echoTheme = createEchoTheme('dark');
export const lightTheme = createEchoTheme('light');
export const darkTheme = createEchoTheme('dark');
