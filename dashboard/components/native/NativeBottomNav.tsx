'use client';

import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import HomeIcon from '@mui/icons-material/Home';
import PaymentsIcon from '@mui/icons-material/Payments';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import VerifiedUserIcon from '@mui/icons-material/VerifiedUser';
import { BottomNavigation, BottomNavigationAction, Paper } from '@mui/material';
import { usePathname, useRouter } from 'next/navigation';

const ITEMS = [
  { href: '/platform', label: 'Home', icon: HomeIcon, exact: true },
  { href: '/platform/corridors', label: 'Pay', icon: PaymentsIcon },
  { href: '/platform/activity', label: 'Activity', icon: ReceiptLongIcon },
  { href: '/platform/verification', label: 'Business', icon: VerifiedUserIcon },
  { href: '/platform/crypto', label: 'Account', icon: AccountBalanceWalletIcon },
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
        sx={{ bgcolor: 'background.paper' }}
      >
        {ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <BottomNavigationAction
              key={item.href}
              label={item.label}
              value={item.href}
              icon={<Icon />}
            />
          );
        })}
      </BottomNavigation>
    </Paper>
  );
}
