import { alpha, createTheme, type PaletteMode, type Theme } from '@mui/material/styles';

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

const FIELD_HEIGHT = 48;
const BUTTON_HEIGHT = 40;
const FIELD_RADIUS = 10;
const BUTTON_RADIUS = 10;
const CARD_RADIUS = 12;
const CHIP_RADIUS = 8;

const brand = {
  ground: '#100F26',
  surface: '#15132A',
  surfaceLift: '#1A1833',
  surfaceHigher: '#22203E',
  brand: '#2A2A7A',
  brandLift: '#3A38A0',
  accent: '#5D57E0',
  gradientStart: '#1E3A8A',
  secondary: '#8FA3E8',
  muted: '#A8AABF',
  ink: '#F4F5F8',
  white: '#FFFFFF',
};

const borderRadius = {
  default: '0.75rem',
  medium: '0.625rem',
  small: '0.5rem',
  tiny: '0.25rem',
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
    secondary: { main: brand.secondary, contrastText: brand.ground },
    success: { main: '#047857' },
    error: { main: '#B91C1C' },
    warning: { main: '#B45309' },
    info: { main: brand.secondary },
    divider: 'rgba(16, 15, 38, 0.1)',
    text: { primary: brand.ground, secondary: '#5C6080' },
    action: {
      hover: 'rgba(93, 87, 224, 0.06)',
      selected: 'rgba(93, 87, 224, 0.1)',
      disabled: 'rgba(16, 15, 38, 0.28)',
      disabledBackground: 'rgba(16, 15, 38, 0.06)',
    },
    background: {
      default: '#F4F5FB',
      paper: brand.white,
      paperElevation: '#ECEEF8',
      paperElevationHigher: '#E2E4F2',
    },
  },
  dark: {
    mode: 'dark' as PaletteMode,
    primary: { main: brand.accent, contrastText: brand.white },
    secondary: { main: brand.secondary, contrastText: brand.ground },
    success: { main: '#34D399' },
    error: { main: '#F87171' },
    warning: { main: '#FBBF24' },
    info: { main: brand.secondary },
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

function primaryGradient(theme: Theme) {
  return {
    backgroundImage: `linear-gradient(135deg, ${brand.gradientStart} 0%, ${brand.accent} 100%)`,
    backgroundColor: brand.accent,
    color: brand.white,
    boxShadow:
      theme.palette.mode === 'dark'
        ? '0 10px 28px rgba(93, 87, 224, 0.32)'
        : '0 8px 20px rgba(93, 87, 224, 0.22)',
    '&:hover': {
      backgroundImage: `linear-gradient(135deg, ${brand.gradientStart} 0%, ${brand.accent} 100%)`,
      opacity: 0.92,
      boxShadow:
        theme.palette.mode === 'dark'
          ? '0 12px 32px rgba(93, 87, 224, 0.4)'
          : '0 10px 24px rgba(93, 87, 224, 0.28)',
    },
    '&.Mui-disabled': {
      backgroundImage: 'none',
      backgroundColor: theme.palette.action.disabledBackground,
      color: theme.palette.action.disabled,
      boxShadow: 'none',
    },
  };
}

export function createEchoTheme(mode: PaletteMode): Theme {
  const palette = palettes[mode];

  return createTheme({
    spacing: 8,
    shape: { borderRadius: CARD_RADIUS },
    borderRadius,
    gap,
    palette,
    typography: {
      fontFamily:
        '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
      fontWeightRegular: 500,
      h4: { fontWeight: 700, letterSpacing: '-0.03em' },
      h6: { fontSize: '1.125rem', fontWeight: 650, letterSpacing: '-0.01em' },
      button: { textTransform: 'none', fontWeight: 600 },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          body: {
            backgroundColor: palette.background.default,
            color: palette.text.primary,
          },
        },
      },
      MuiButton: {
        defaultProps: { disableRipple: true, size: 'medium', disableElevation: true },
        styleOverrides: {
          root: ({ ownerState }) => ({
            borderRadius: BUTTON_RADIUS,
            fontWeight: 600,
            textTransform: 'none',
            letterSpacing: '-0.01em',
            minHeight: BUTTON_HEIGHT,
            paddingLeft: 16,
            paddingRight: 16,
            boxShadow: 'none',
            width: ownerState.fullWidth ? '100%' : 'max-content',
            maxWidth: '100%',
            '&:hover': { boxShadow: 'none' },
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
            return primaryGradient(theme);
          },
          containedPrimary: ({ theme }) => primaryGradient(theme),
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
            borderRadius: 9999,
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
            fontWeight: 600,
            minHeight: BUTTON_HEIGHT,
            borderRadius: BUTTON_RADIUS,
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
            borderRadius: `${FIELD_RADIUS}px !important`,
            border: '1px solid !important',
          },
        },
      },
      MuiAlert: {
        defaultProps: { variant: 'standard' },
        styleOverrides: {
          root: {
            borderRadius: FIELD_RADIUS,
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
            fontWeight: 600,
            borderRadius: CHIP_RADIUS,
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
          }),
          colorWarning: ({ theme }) => ({
            color: theme.palette.warning.main,
            borderColor: alpha(theme.palette.warning.main, 0.28),
            backgroundColor: alpha(theme.palette.warning.main, 0.08),
          }),
          colorError: ({ theme }) => ({
            color: theme.palette.error.main,
            borderColor: alpha(theme.palette.error.main, 0.28),
            backgroundColor: alpha(theme.palette.error.main, 0.08),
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
            borderRadius: CARD_RADIUS,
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
            borderRadius: CARD_RADIUS,
            backgroundImage: 'none',
          },
        },
      },
      MuiBackdrop: {
        styleOverrides: {
          root: ({ theme }) => ({
            backgroundColor: alpha(theme.palette.background.default, 0.72),
            backdropFilter: 'blur(6px)',
          }),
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
            borderRadius: CHIP_RADIUS,
          }),
        },
      },
      MuiTextField: {
        defaultProps: { variant: 'filled', size: 'medium', fullWidth: true },
      },
      MuiFilledInput: {
        styleOverrides: {
          root: ({ theme }) => ({
            borderRadius: FIELD_RADIUS,
            minHeight: FIELD_HEIGHT,
            backgroundColor: theme.palette.background.paperElevation,
            color: theme.palette.text.primary,
            '&:before, &:after': { display: 'none' },
            '&:hover': {
              backgroundColor: theme.palette.background.paperElevationHigher,
            },
            '&.Mui-focused': {
              backgroundColor: theme.palette.background.paperElevation,
              boxShadow: `inset 0 0 0 1px ${theme.palette.primary.main}`,
            },
          }),
          input: {
            paddingTop: 18,
            paddingBottom: 10,
            paddingLeft: 16,
            paddingRight: 16,
          },
        },
      },
      MuiInputLabel: {
        styleOverrides: {
          filled: {
            transform: 'translate(16px, 14px) scale(1)',
            '&.MuiInputLabel-shrink': {
              transform: 'translate(16px, 6px) scale(0.75)',
            },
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
            fontWeight: 650,
            minHeight: 44,
            paddingLeft: 4,
            paddingRight: 20,
            marginRight: 8,
          },
        },
      },
    },
  });
}

export const echoTheme = createEchoTheme('dark');
export const lightTheme = createEchoTheme('light');
export const darkTheme = createEchoTheme('dark');
