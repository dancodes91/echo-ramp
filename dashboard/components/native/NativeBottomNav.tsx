'use client';

import { BottomNavigation, BottomNavigationAction, Paper } from '@mui/material';
import { Building2, Handshake, Home, Landmark, Plug, type LucideIcon } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';

const ITEMS: { href: string; label: string; icon: LucideIcon; exact?: boolean }[] = [
  { href: '/platform', label: 'Home', icon: Home, exact: true },
  { href: '/platform/trades', label: 'Trades', icon: Handshake },
  { href: '/platform/finance', label: 'Finance', icon: Landmark },
  { href: '/platform/connect', label: 'Connect', icon: Plug },
  { href: '/platform/access', label: 'Business', icon: Building2 },
];

export function NativeBottomNav() {
  const pathname = usePathname();
  const router = useRouter();

  const current =
    ITEMS.find((item) =>
      item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`),
    )?.href ?? '/platform';

  return (
    <Paper
      elevation={8}
      sx={{
        display: { xs: 'block', md: 'none' },
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: (theme) => theme.zIndex.appBar,
        borderTop: '1px solid',
        borderColor: 'divider',
      }}
    >
      <BottomNavigation
        showLabels
        value={current}
        onChange={(_, value: string) => {
          router.push(value);
        }}
        sx={{
          bgcolor: 'background.paper',
          '& .MuiBottomNavigationAction-root': { minWidth: 0, maxWidth: 88, px: 0.5 },
          '& .MuiBottomNavigationAction-label': {
            fontSize: '0.65rem',
            '&.Mui-selected': { fontSize: '0.65rem' },
          },
        }}
      >
        {ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <BottomNavigationAction
              key={item.href}
              label={item.label}
              value={item.href}
              icon={<Icon size={20} strokeWidth={1.5} aria-hidden />}
            />
          );
        })}
      </BottomNavigation>
    </Paper>
  );
}
