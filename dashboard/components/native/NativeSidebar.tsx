'use client';

import {
  Avatar,
  Box,
  Button,
  Divider,
  IconButton,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
  Switch,
  Tooltip,
  Typography,
} from '@mui/material';
import { usePrivy } from '@privy-io/react-auth';
import {
  ArrowLeftRight,
  BadgeCheck,
  Building2,
  ChevronLeft,
  ChevronRight,
  Home,
  Handshake,
  Landmark,
  LogOut,
  Moon,
  Plus,
  Receipt,
  Settings,
  Sun,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import { useThemeMode } from '@/theme/ThemeContext';

function Glyph({ icon: Icon, size = 20 }: { icon: LucideIcon; size?: number }) {
  return <Icon size={size} strokeWidth={1.5} aria-hidden />;
}

const NAV = [
  { href: '/platform', label: 'Home', icon: Home, exact: true },
  { href: '/platform/corridors', label: 'Payments', icon: ArrowLeftRight },
  { href: '/platform/trades', label: 'Trades', icon: Handshake },
  { href: '/platform/finance', label: 'Finance', icon: Landmark },
  { href: '/platform/activity', label: 'Activity', icon: Receipt },
  { href: '/platform/verification', label: 'Business', icon: BadgeCheck },
  { href: '/platform/crypto', label: 'Account', icon: Wallet },
];

function privyEmail(user: ReturnType<typeof usePrivy>['user']): string | null {
  if (!user) {
    return null;
  }
  return user.email?.address ?? user.google?.email ?? user.apple?.email ?? null;
}

function itemSx(active: boolean, collapsed: boolean) {
  return {
    flexGrow: 0,
    flexShrink: 0,
    borderRadius: '8px',
    minHeight: 36,
    height: 36,
    width: collapsed ? 40 : '100%',
    py: 0,
    px: collapsed ? 0 : 1.25,
    justifyContent: collapsed ? 'center' : 'flex-start',
    color: active ? 'text.primary' : 'text.secondary',
    bgcolor: active ? 'action.selected' : 'transparent',
    '& .MuiListItemText-root': { flex: 'none', my: 0 },
    '&:hover': { bgcolor: 'action.hover', color: 'text.primary' },
    '&.Mui-selected': {
      bgcolor: 'action.selected',
      color: 'text.primary',
      '&:hover': { bgcolor: 'action.hover' },
    },
  } as const;
}

function CollapseToggle({ collapsed, onClick }: { collapsed: boolean; onClick: () => void }) {
  return (
    <IconButton
      size="small"
      onClick={onClick}
      aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      sx={{
        width: '28px !important',
        height: '28px !important',
        minWidth: 28,
        borderRadius: '8px',
        border: '1px solid',
        borderColor: 'divider',
        color: 'text.secondary',
        flexShrink: 0,
      }}
    >
      {collapsed ? <Glyph icon={ChevronRight} /> : <Glyph icon={ChevronLeft} />}
    </IconButton>
  );
}

function NavRow({
  href,
  label,
  icon,
  active,
  collapsed,
  onClick,
}: {
  href?: string;
  label: string;
  icon: ReactNode;
  active: boolean;
  collapsed: boolean;
  onClick?: () => void;
}) {
  const row = href ? (
    <ListItemButton component={Link} href={href} selected={active} sx={itemSx(active, collapsed)}>
      <ListItemIcon sx={{ minWidth: collapsed ? 0 : 32, color: 'inherit', justifyContent: 'center' }}>
        {icon}
      </ListItemIcon>
      {!collapsed ? (
        <ListItemText
          primary={label}
          primaryTypographyProps={{ fontWeight: active ? 600 : 500, fontSize: '0.875rem' }}
        />
      ) : null}
    </ListItemButton>
  ) : (
    <ListItemButton onClick={onClick} selected={active} sx={itemSx(active, collapsed)}>
      <ListItemIcon sx={{ minWidth: collapsed ? 0 : 32, color: 'inherit', justifyContent: 'center' }}>
        {icon}
      </ListItemIcon>
      {!collapsed ? (
        <ListItemText
          primary={label}
          primaryTypographyProps={{ fontWeight: 500, fontSize: '0.875rem' }}
        />
      ) : null}
    </ListItemButton>
  );

  return collapsed ? (
    <Tooltip title={label} placement="right">
      {row}
    </Tooltip>
  ) : (
    row
  );
}

export function NativeSidebar() {
  const pathname = usePathname();
  const { activeAccount, canMoveMoney, signOut } = usePlatform();
  const { user } = usePrivy();
  const { mode, toggleTheme } = useThemeMode();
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

  const email = privyEmail(user);
  const name = activeAccount?.display_name ?? 'Account';
  const initial = name.trim().charAt(0).toUpperCase() || 'R';
  const applyActive = pathname.startsWith('/platform/business');

  return (
    <Box
      component="aside"
      sx={{
        width: collapsed ? 72 : 248,
        flexShrink: 0,
        bgcolor: 'background.default',
        borderRight: '1px solid',
        borderColor: 'divider',
        display: { xs: 'none', md: 'flex' },
        flexDirection: 'column',
        py: 1.5,
        px: collapsed ? 1 : 1.5,
        position: 'sticky',
        top: 0,
        height: '100vh',
        zIndex: 8,
        overflowX: 'hidden',
        overflowY: 'auto',
        transition: 'width 0.2s ease',
      }}
    >
      <Stack
        direction={collapsed ? 'column' : 'row'}
        alignItems="center"
        justifyContent={collapsed ? 'center' : 'space-between'}
        spacing={1}
        sx={{ mb: 2, minHeight: 40 }}
      >
        <Link
          href="/platform"
          style={{
            color: 'inherit',
            lineHeight: 0,
            ...(collapsed ? {} : { flex: 1, minWidth: 0 }),
          }}
        >
          {collapsed ? (
            <Box
              component="img"
              src="/branding/rheza_mark_colour.svg"
              alt="Rheza"
              sx={{
                display: 'block',
                width: 24,
                height: 24,
                // Clear space equals half the mark height.
                m: '12px',
              }}
            />
          ) : (
            <Box
              component="img"
              src={
                mode === 'dark'
                  ? '/branding/rheza_lockup_colour_dark.svg'
                  : '/branding/rheza_lockup_colour_light.svg'
              }
              alt="Rheza"
              sx={{
                display: 'block',
                width: '100%',
                height: 'auto',
                py: '12px',
                pl: '4px',
              }}
            />
          )}
        </Link>
        <CollapseToggle collapsed={collapsed} onClick={toggle} />
      </Stack>

      <Box
        component={Link}
        href="/platform/access"
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1.25,
          px: collapsed ? 0 : 1,
          py: 1,
          mb: 1.5,
          borderRadius: '8px',
          color: 'inherit',
          textDecoration: 'none',
          justifyContent: collapsed ? 'center' : 'flex-start',
          '&:hover': { bgcolor: 'action.hover' },
        }}
      >
        <Avatar
          sx={{
            width: 28,
            height: 28,
            fontSize: '0.75rem',
            fontWeight: 600,
            bgcolor: 'background.paperElevation',
            color: 'text.primary',
          }}
        >
          {initial}
        </Avatar>
        {!collapsed ? (
          <Box sx={{ minWidth: 0 }}>
            <Typography color="text.secondary" sx={{ fontSize: '0.7rem', fontWeight: 600, lineHeight: 1.2 }}>
              Account
            </Typography>
            <Typography noWrap sx={{ fontSize: '0.8rem', fontWeight: 500 }}>
              {email ?? name}
            </Typography>
          </Box>
        ) : null}
      </Box>

      <Stack spacing={0.25} sx={{ flex: 1, alignItems: collapsed ? 'center' : 'stretch' }}>
        {NAV.map((item) => {
          const active = item.exact
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <NavRow
              key={item.href}
              href={item.href}
              label={item.label}
              icon={<Glyph icon={Icon} />}
              active={active}
              collapsed={collapsed}
            />
          );
        })}
      </Stack>

      <Divider sx={{ my: 1.25 }} />

      <Box sx={{ display: 'flex', justifyContent: collapsed ? 'center' : 'stretch' }}>
        <NavRow
          href="/platform/business/apply"
          label="Apply for Business"
          icon={<Glyph icon={Building2} />}
          active={applyActive}
          collapsed={collapsed}
        />
      </Box>

      {canMoveMoney ? (
        collapsed ? (
          <Tooltip title="Add money" placement="right">
            <IconButton
              component={Link}
              href="/platform/add-money"
              aria-label="Add money"
              sx={{
                mt: 1.25,
                mb: 0.5,
                alignSelf: 'center',
                width: 40,
                height: 40,
                borderRadius: '8px',
                bgcolor: 'primary.main',
                color: 'primary.contrastText',
                '&:hover': { bgcolor: 'primary.main', opacity: 0.88 },
              }}
            >
              <Glyph icon={Plus} size={24} />
            </IconButton>
          </Tooltip>
        ) : (
          <Button variant="contained" component={Link} href="/platform/add-money" fullWidth sx={{ mt: 1.25, mb: 0.5 }}>
            Add money
          </Button>
        )
      ) : null}

      <Divider sx={{ my: 1 }} />

      <Stack
        spacing={0.25}
        sx={{
          flexGrow: 0,
          flexShrink: 0,
          alignItems: collapsed ? 'center' : 'stretch',
          width: '100%',
        }}
      >
        {!collapsed ? (
          <Stack
            direction="row"
            alignItems="center"
            spacing={0.75}
            sx={{
              alignSelf: 'flex-start',
              flexGrow: 0,
              width: 'auto',
              height: 36,
              px: 1.25,
              color: 'text.secondary',
              '& .MuiSwitch-root': { flexGrow: 0, flexShrink: 0, ml: 0 },
            }}
          >
            <Glyph icon={Sun} />
            <Switch
              size="small"
              checked={mode === 'dark'}
              onChange={toggleTheme}
              inputProps={{ 'aria-label': 'Toggle color mode' }}
            />
            <Glyph icon={Moon} />
          </Stack>
        ) : (
          <Tooltip title={mode === 'dark' ? 'Light mode' : 'Dark mode'} placement="right">
            <IconButton
              onClick={toggleTheme}
              aria-label="Toggle color mode"
              sx={{
                width: '36px !important',
                height: '36px !important',
                color: 'text.secondary',
                borderRadius: '8px',
              }}
            >
              {mode === 'dark' ? <Glyph icon={Moon} /> : <Glyph icon={Sun} />}
            </IconButton>
          </Tooltip>
        )}

        <NavRow
          href="/platform/settings"
          label="Settings"
          icon={<Glyph icon={Settings} />}
          active={pathname.startsWith('/platform/settings')}
          collapsed={collapsed}
        />
        <NavRow
          label="Sign out"
          icon={<Glyph icon={LogOut} />}
          active={false}
          collapsed={collapsed}
          onClick={() => void signOut()}
        />
      </Stack>
    </Box>
  );
}
