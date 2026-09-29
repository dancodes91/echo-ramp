'use client';

import { Box, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import { ArrowLeftRight, LayoutGrid, Moon, Sun } from 'lucide-react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import { useThemeMode } from '@/theme/ThemeContext';

import { AccountSelector } from './AccountSelector';
import { useNativeUi } from './NativeUiContext';
import { UserMenu } from './UserMenu';

export function NativeTopBar() {
  const { openFunds, openApps } = useNativeUi();
  const { activeAccount } = usePlatform();
  const { mode, toggleTheme } = useThemeMode();

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        px: { xs: 2, md: 3 },
        py: 1.25,
        bgcolor: 'background.default',
        borderBottom: '1px solid',
        borderColor: 'divider',
      }}
    >
      <Typography
        color="text.secondary"
        sx={{ fontSize: '0.85rem', display: { xs: 'block', md: 'none' } }}
      >
        {activeAccount
          ? `${activeAccount.display_name} · ${activeAccount.role}`
          : 'Loading account…'}
      </Typography>
      <Box sx={{ display: { xs: 'none', md: 'block' } }} />
      <Stack direction="row" spacing={1.25} alignItems="center">
        <Tooltip title="Move money">
          <IconButton
            onClick={() => openFunds()}
            aria-label="Move money"
            sx={{
              width: 40,
              height: 40,
              borderRadius: '8px',
              bgcolor: 'primary.main',
              color: 'primary.contrastText',
              '&:hover': { bgcolor: 'primary.main', opacity: 0.88 },
            }}
          >
            <ArrowLeftRight size={24} strokeWidth={1.5} aria-hidden />
          </IconButton>
        </Tooltip>
        <Tooltip title="Apps">
          <IconButton
            onClick={openApps}
            aria-label="Apps"
            sx={{
              borderRadius: '8px',
              bgcolor: 'background.paperElevation',
              color: 'text.secondary',
              '&:hover': { bgcolor: 'background.paperElevationHigher', color: 'text.primary' },
            }}
          >
            <LayoutGrid size={24} strokeWidth={1.5} aria-hidden />
          </IconButton>
        </Tooltip>
        <AccountSelector />
        <Box sx={{ display: { xs: 'flex', md: 'none' }, alignItems: 'center', gap: 1.25 }}>
          <IconButton
            aria-label={mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={toggleTheme}
            sx={{
              borderRadius: '8px',
              bgcolor: 'background.paperElevation',
              color: 'text.secondary',
              '&:hover': { bgcolor: 'background.paperElevationHigher', color: 'text.primary' },
            }}
          >
            {mode === 'dark' ? (
              <Sun size={24} strokeWidth={1.5} aria-hidden />
            ) : (
              <Moon size={24} strokeWidth={1.5} aria-hidden />
            )}
          </IconButton>
          <UserMenu />
        </Box>
      </Stack>
    </Box>
  );
}
