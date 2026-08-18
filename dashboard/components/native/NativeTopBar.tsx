'use client';

import AppsIcon from '@mui/icons-material/Apps';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import LightModeIcon from '@mui/icons-material/LightMode';
import { Box, IconButton, Stack, Typography } from '@mui/material';

import { usePlatform } from '@/components/platform/PlatformProvider';
import { useThemeMode } from '@/theme/ThemeContext';

import { AccountSelector } from './AccountSelector';
import { useNativeUi } from './NativeUiContext';
import { UserMenu } from './UserMenu';

export function NativeTopBar() {
  const { openFunds } = useNativeUi();
  const { activeAccount } = usePlatform();
  const { mode, toggleTheme } = useThemeMode();

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        px: 3,
        py: 2,
        bgcolor: 'background.paper',
        borderBottom: '1px solid',
        borderColor: 'divider',
      }}
    >
      <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
        {activeAccount
          ? `${activeAccount.display_name} · ${activeAccount.role}`
          : 'Loading account…'}
      </Typography>
      <Stack direction="row" spacing={1.25} alignItems="center">
        <IconButton
          onClick={() => openFunds()}
          aria-label="Move money"
          sx={{
            bgcolor: 'primary.main',
            color: 'primary.contrastText',
            '&:hover': { bgcolor: 'primary.main', opacity: 0.88 },
          }}
        >
          <AppsIcon />
        </IconButton>
        <AccountSelector />
        <IconButton
          aria-label={mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          onClick={toggleTheme}
          sx={{
            bgcolor: 'background.paperElevation',
            color: 'text.secondary',
            '&:hover': { bgcolor: 'background.paperElevationHigher', color: 'text.primary' },
          }}
        >
          {mode === 'dark' ? <LightModeIcon /> : <DarkModeIcon />}
        </IconButton>
        <UserMenu />
      </Stack>
    </Box>
  );
}
