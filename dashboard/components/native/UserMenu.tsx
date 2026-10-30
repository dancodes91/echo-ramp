'use client';

import LogoutIcon from '@mui/icons-material/Logout';
import SettingsIcon from '@mui/icons-material/Settings';
import { Avatar, Box, Divider, Menu, MenuItem, ListItemIcon, Typography } from '@mui/material';
import Link from 'next/link';
import { useState } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';

export function UserMenu() {
  const { activeAccount, signOut } = usePlatform();
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const name = activeAccount?.display_name ?? 'Rheza';
  const initial = name.trim().charAt(0).toUpperCase() || 'R';

  return (
    <>
      <Avatar
        onClick={(event) => setAnchorEl(event.currentTarget)}
        sx={{
          width: 36,
          height: 36,
          bgcolor: 'background.paperElevation',
          color: 'text.primary',
          cursor: 'pointer',
          fontSize: '0.9rem',
          fontWeight: 700,
        }}
      >
        {initial}
      </Avatar>
      <Menu
        open={Boolean(anchorEl)}
        anchorEl={anchorEl}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { mt: 1.5, minWidth: 220, borderRadius: 2, border: '1px solid', borderColor: 'divider' } } }}
      >
        <Box sx={{ px: 2, py: 1.5, display: 'flex', alignItems: 'center', gap: 1 }}>
          <Avatar sx={{ width: 24, height: 24, fontSize: '0.75rem' }}>{initial}</Avatar>
          <Typography sx={{ fontWeight: 700 }} noWrap>
            {name}
          </Typography>
        </Box>
        <Divider />
        <MenuItem component={Link} href="/platform/settings" onClick={() => setAnchorEl(null)} sx={{ mx: 1, my: 0.25, borderRadius: 1.5 }}>
          <ListItemIcon>
            <SettingsIcon fontSize="small" />
          </ListItemIcon>
          Settings
        </MenuItem>
        <MenuItem
          sx={{ mx: 1, my: 0.25, borderRadius: 1.5, color: 'text.secondary' }}
          onClick={() => {
            setAnchorEl(null);
            void signOut();
          }}
        >
          <ListItemIcon>
            <LogoutIcon fontSize="small" />
          </ListItemIcon>
          Log out
        </MenuItem>
      </Menu>
    </>
  );
}
