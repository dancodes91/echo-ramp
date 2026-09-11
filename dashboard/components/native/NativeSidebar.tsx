'use client';

import {
  AccountBalance,
  AccountBalanceWallet,
  Business,
  ChevronLeft,
  ChevronRight,
  Hub,
  Home,
  Public,
  ReceiptLong,
  Savings,
  SwapHoriz,
  SwapVert,
} from '@mui/icons-material';
import {
  Box,
  IconButton,
  ListItemIcon,
  ListItemText,
  MenuItem,
  MenuList,
  Tooltip,
  Typography,
} from '@mui/material';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

const NAV = [
  { href: '/platform', label: 'Home', icon: Home, exact: true },
  { href: '/platform/activity', label: 'Activity', icon: ReceiptLong },
  { href: '/platform/cash', label: 'Cash', icon: AccountBalance },
  { href: '/platform/corridors', label: 'Corridors', icon: Public },
  { href: '/platform/connections', label: 'Connections', icon: Hub },
  { href: '/platform/crypto', label: 'Crypto', icon: AccountBalanceWallet },
  { href: '/platform/swap', label: 'Swap', icon: SwapVert },
  { href: '/platform/earn', label: 'Earn', icon: Savings },
  { href: '/platform/move', label: 'Move', icon: SwapHoriz },
];

export function NativeSidebar() {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setCollapsed(localStorage.getItem('collapseSidebarMenu') === 'true');
  }, []);

  const toggle = () => {
    setCollapsed((current) => {
      const next = !current;
      localStorage.setItem('collapseSidebarMenu', String(next));
      return next;
    });
  };

  return (
    <Box
      component="aside"
      sx={{
        width: collapsed ? 72 : 260,
        flexShrink: 0,
        bgcolor: 'background.paper',
        borderRight: '1px solid',
        borderColor: 'divider',
        display: { xs: 'none', md: 'flex' },
        flexDirection: 'column',
        py: 2,
        px: collapsed ? 1 : 2,
        position: 'sticky',
        top: 0,
        height: '100vh',
        zIndex: 8,
        overflow: 'visible',
        transition: 'width 0.2s ease',
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: collapsed ? 'center' : 'flex-start',
          mb: 3,
          minHeight: 40,
        }}
      >
        <Link href="/platform" style={{ display: 'flex', alignItems: 'center' }}>
          {collapsed ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src="/images/logos/web-app-manifest-512x512.png"
              alt="Echo"
              width={28}
              height={28}
              style={{ borderRadius: 7, display: 'block' }}
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src="/images/logos/echo-logo-gradient.svg" alt="Echo" width={112} height={32} />
          )}
        </Link>
      </Box>

      <Tooltip title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} placement="right">
        <IconButton
          size="small"
          onClick={toggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          sx={{
            position: 'absolute',
            top: 26,
            right: -11,
            width: 22,
            height: 22,
            minWidth: 22,
            p: 0,
            border: '1px solid',
            borderColor: 'divider',
            bgcolor: 'background.paper',
            color: 'text.secondary',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.08)',
            zIndex: 2,
            '&:hover': {
              bgcolor: 'background.paper',
              color: 'text.primary',
              borderColor: 'text.secondary',
            },
            '& .MuiSvgIcon-root': { fontSize: 14 },
          }}
        >
          {collapsed ? <ChevronRight fontSize="inherit" /> : <ChevronLeft fontSize="inherit" />}
        </IconButton>
      </Tooltip>

      {!collapsed ? (
        <Typography
          variant="caption"
          sx={{
            px: 1.5,
            mb: 1.5,
            letterSpacing: 0.8,
            color: 'text.secondary',
            fontWeight: 700,
          }}
        >
          DASHBOARD
        </Typography>
      ) : null}
      <MenuList
        sx={{
          flex: 1,
          p: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: collapsed ? 2.5 : 1,
          alignItems: collapsed ? 'center' : 'stretch',
        }}
      >
        {NAV.map((item) => {
          const active = item.exact
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          const link = (
            <MenuItem
              component={Link}
              href={item.href}
              selected={active}
              sx={{
                borderRadius: collapsed ? '9999px' : 2,
                minHeight: collapsed ? 40 : 48,
                width: collapsed ? 40 : 'auto',
                py: collapsed ? 0 : 1.25,
                px: collapsed ? 0 : 1.5,
                justifyContent: collapsed ? 'center' : 'flex-start',
                color: active ? 'text.primary' : 'text.secondary',
                bgcolor: active ? 'action.selected' : 'transparent',
                '&:hover': { bgcolor: 'action.hover' },
                '&.Mui-selected': {
                  bgcolor: 'action.selected',
                  '&:hover': { bgcolor: 'action.hover' },
                },
              }}
            >
              <ListItemIcon
                sx={{
                  minWidth: collapsed ? 0 : 40,
                  color: 'inherit',
                  justifyContent: 'center',
                }}
              >
                <Icon fontSize="small" />
              </ListItemIcon>
              {!collapsed ? (
                <ListItemText
                  primary={item.label}
                  primaryTypographyProps={{ fontWeight: active ? 700 : 600, fontSize: '0.95rem' }}
                />
              ) : null}
            </MenuItem>
          );
          return collapsed ? (
            <Tooltip key={item.href} title={item.label} placement="right">
              {link}
            </Tooltip>
          ) : (
            <Box key={item.href}>{link}</Box>
          );
        })}
      </MenuList>
      {!collapsed ? (
        <Box sx={{ mt: 2, px: 0.5 }}>
          <MenuItem
            component={Link}
            href="/platform/business/apply"
            sx={{
              borderRadius: 2,
              minHeight: 44,
              color: 'text.secondary',
              '&:hover': { bgcolor: 'action.hover' },
            }}
          >
            <ListItemIcon sx={{ minWidth: 40, color: 'inherit' }}>
              <Business fontSize="small" />
            </ListItemIcon>
            <ListItemText
              primary="Apply for Business"
              primaryTypographyProps={{ fontWeight: 600, fontSize: '0.9rem' }}
            />
          </MenuItem>
        </Box>
      ) : null}
    </Box>
  );
}
