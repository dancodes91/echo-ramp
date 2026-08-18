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

const borderRadius = {
  default: '1rem',
  medium: '0.5rem',
  small: '0.25rem',
  tiny: '0.125rem',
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
    primary: { main: '#0F766E', contrastText: '#FFFFFF' },
    secondary: { main: '#334155', contrastText: '#FFFFFF' },
    success: { main: '#047857' },
    error: { main: '#B91C1C' },
    warning: { main: '#B45309' },
    info: { main: '#1D4ED8' },
    divider: 'rgba(15, 23, 42, 0.08)',
    text: { primary: '#0F172A', secondary: '#64748B' },
    action: {
      hover: 'rgba(15, 23, 42, 0.04)',
      selected: 'rgba(15, 23, 42, 0.06)',
      disabled: 'rgba(15, 23, 42, 0.28)',
      disabledBackground: 'rgba(15, 23, 42, 0.06)',
    },
    background: {
      default: '#F4F6F8',
      paper: '#FFFFFF',
      paperElevation: '#F8FAFC',
      paperElevationHigher: '#EEF2F6',
    },
  },
  dark: {
    mode: 'dark' as PaletteMode,
    primary: { main: '#2DD4BF', contrastText: '#042F2E' },
    secondary: { main: '#94A3B8', contrastText: '#0B1220' },
    success: { main: '#34D399' },
    error: { main: '#F87171' },
    warning: { main: '#FBBF24' },
    info: { main: '#60A5FA' },
    divider: 'rgba(148, 163, 184, 0.14)',
    text: { primary: '#F8FAFC', secondary: '#94A3B8' },
    action: {
      hover: 'rgba(248, 250, 252, 0.06)',
      selected: 'rgba(248, 250, 252, 0.08)',
      disabled: 'rgba(148, 163, 184, 0.4)',
      disabledBackground: 'rgba(148, 163, 184, 0.08)',
    },
    background: {
      default: '#0B1220',
      paper: '#111827',
      paperElevation: '#1A2332',
      paperElevationHigher: '#243044',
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

export function createEchoTheme(mode: PaletteMode): Theme {
  const palette = palettes[mode];

  return createTheme({
    spacing: 8,
    shape: { borderRadius: 12 },
    borderRadius,
    gap,
    palette,
    typography: {
      fontFamily:
        '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
      fontWeightRegular: 500,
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
        defaultProps: { disableRipple: true, size: 'small', disableElevation: true },
        styleOverrides: {
          root: {
            borderRadius: 8,
            fontWeight: 600,
            textTransform: 'none',
            letterSpacing: '-0.01em',
            minHeight: 36,
            paddingLeft: 14,
            paddingRight: 14,
            boxShadow: 'none',
            '&:hover': { boxShadow: 'none' },
            '& .MuiButton-startIcon, & .MuiButton-endIcon': { color: 'inherit' },
          },
          contained: ({ theme, ownerState }) => {
            if (ownerState.color === 'secondary') {
              return {};
            }
            return theme.palette.mode === 'light'
              ? {
                  backgroundColor: '#0F172A',
                  color: '#FFFFFF',
                  '&:hover': { backgroundColor: '#1E293B' },
                  '&.Mui-disabled': {
                    backgroundColor: '#E2E8F0',
                    color: '#94A3B8',
                  },
                }
              : {
                  backgroundColor: '#F8FAFC',
                  color: '#0B1220',
                  '&:hover': { backgroundColor: '#E2E8F0' },
                  '&.Mui-disabled': {
                    backgroundColor: '#1A2332',
                    color: '#64748B',
                  },
                };
          },
          containedPrimary: ({ theme }) =>
            theme.palette.mode === 'light'
              ? {
                  backgroundColor: '#0F172A',
                  color: '#FFFFFF',
                  '&:hover': { backgroundColor: '#1E293B' },
                }
              : {
                  backgroundColor: '#F8FAFC',
                  color: '#0B1220',
                  '&:hover': { backgroundColor: '#E2E8F0' },
                },
          containedSecondary: ({ theme }) => ({
            backgroundColor: theme.palette.background.paper,
            color: theme.palette.text.primary,
            border: `1px solid ${theme.palette.mode === 'light' ? '#D0D5DD' : 'rgba(148, 163, 184, 0.22)'}`,
            '&:hover': {
              backgroundColor: theme.palette.background.paperElevation,
              borderColor: theme.palette.mode === 'light' ? '#98A2B3' : 'rgba(148, 163, 184, 0.4)',
            },
          }),
          outlined: ({ theme }) => ({
            backgroundColor: theme.palette.background.paper,
            borderWidth: 1,
            borderColor: theme.palette.mode === 'light' ? '#D0D5DD' : 'rgba(148, 163, 184, 0.22)',
            color: theme.palette.text.primary,
            '&:hover': {
              backgroundColor: theme.palette.background.paperElevation,
              borderWidth: 1,
              borderColor: theme.palette.mode === 'light' ? '#98A2B3' : 'rgba(148, 163, 184, 0.4)',
            },
          }),
          outlinedPrimary: ({ theme }) => ({
            backgroundColor: theme.palette.background.paper,
            borderColor: theme.palette.mode === 'light' ? '#D0D5DD' : 'rgba(148, 163, 184, 0.22)',
            color: theme.palette.text.primary,
            '&:hover': {
              backgroundColor: theme.palette.background.paperElevation,
              borderColor: theme.palette.mode === 'light' ? '#98A2B3' : 'rgba(148, 163, 184, 0.4)',
            },
          }),
          text: ({ theme }) => ({
            color: theme.palette.text.primary,
            backgroundColor: 'transparent',
            minHeight: 32,
            minWidth: 0,
            paddingLeft: 8,
            paddingRight: 8,
            '&:hover': {
              color: theme.palette.text.primary,
              backgroundColor: theme.palette.action.hover,
            },
          }),
          textPrimary: ({ theme }) => ({
            color: theme.palette.text.primary,
            '&:hover': {
              color: theme.palette.text.primary,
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
            borderRadius: 10,
            color: theme.palette.text.secondary,
            '&:hover': {
              backgroundColor: theme.palette.action.hover,
              color: theme.palette.text.primary,
            },
          }),
        },
      },
      MuiAlert: {
        defaultProps: { variant: 'standard' },
        styleOverrides: {
          root: {
            borderRadius: 10,
            alignItems: 'center',
            boxShadow: 'none',
          },
          standardWarning: ({ theme }) => alertTone(theme, theme.palette.warning.main),
          standardInfo: ({ theme }) => alertTone(theme, theme.palette.primary.main),
          standardError: ({ theme }) => alertTone(theme, theme.palette.error.main),
          standardSuccess: ({ theme }) => alertTone(theme, theme.palette.success.main),
          outlinedWarning: ({ theme }) => alertTone(theme, theme.palette.warning.main),
          outlinedInfo: ({ theme }) => alertTone(theme, theme.palette.primary.main),
          outlinedError: ({ theme }) => alertTone(theme, theme.palette.error.main),
          outlinedSuccess: ({ theme }) => alertTone(theme, theme.palette.success.main),
        },
      },
      MuiChip: {
        defaultProps: { size: 'small', variant: 'outlined' },
        styleOverrides: {
          root: ({ theme }) => ({
            fontWeight: 600,
            borderRadius: 8,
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
        },
      },
      MuiCard: {
        defaultProps: { elevation: 0 },
        styleOverrides: {
          root: ({ theme }) => ({
            borderRadius: 12,
            border: `1px solid ${theme.palette.divider}`,
            backgroundImage: 'none',
            boxShadow:
              theme.palette.mode === 'light' ? '0 1px 2px rgba(15, 23, 42, 0.04)' : 'none',
          }),
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: {
            borderRadius: 16,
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
          }),
        },
      },
      MuiTextField: {
        defaultProps: { variant: 'filled' },
      },
      MuiFilledInput: {
        styleOverrides: {
          root: ({ theme }) => ({
            borderRadius: 10,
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
        },
      },
    },
  });
}

export const echoTheme = createEchoTheme('light');
export const lightTheme = createEchoTheme('light');
export const darkTheme = createEchoTheme('dark');
