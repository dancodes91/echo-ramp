'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ArrowLeftRight,
  Building2,
  KeyRound,
  LayoutDashboard,
  ListOrdered,
  Settings,
  TerminalSquare,
  Wallet,
  Webhook,
  type LucideIcon,
} from 'lucide-react';

import { useSidebar } from './AppShell';

interface NavEntry {
  href: string;
  label: string;
  icon: LucideIcon;
}

const DEMO_NAV: NavEntry[] = [{ href: '/console', label: 'Ramp Console', icon: TerminalSquare }];

const PLATFORM_NAV: NavEntry[] = [
  { href: '/platform', label: 'Platform', icon: Building2 },
  { href: '/platform/wallets', label: 'Wallets', icon: Wallet },
  { href: '/platform/banks', label: 'Bank links', icon: Building2 },
  { href: '/platform/transfer', label: 'Transfer', icon: ArrowLeftRight },
];

const INTEGRATOR_NAV: NavEntry[] = [
  { href: '/overview', label: 'Overview', icon: LayoutDashboard },
  { href: '/sessions', label: 'Sessions', icon: ListOrdered },
  { href: '/webhooks', label: 'Webhooks', icon: Webhook },
  { href: '/api-keys', label: 'API Keys', icon: KeyRound },
  { href: '/settings', label: 'Settings', icon: Settings },
];

function NavLink({ href, label, icon: Icon }: NavEntry) {
  const pathname = usePathname();
  const active =
    href === '/platform'
      ? pathname === '/platform'
      : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      className={`nav-item${active ? ' nav-item--active' : ''}`}
      data-label={label}
      aria-label={label}
    >
      <Icon className="nav-item__icon" size={18} strokeWidth={2} aria-hidden />
      <span className="nav-item__label">{label}</span>
    </Link>
  );
}

export function Sidebar() {
  const { collapsed } = useSidebar();

  return (
    <aside className={`sidebar${collapsed ? ' sidebar--mini' : ''}`}>
      <div className="logo">
        {collapsed ? (
          <span className="logo__dot" aria-hidden />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="logo__img" src="/logo.png" alt="echo" />
        )}
      </div>
      <div className="sidebar__nav">
        <div>
          <p className="nav-group__label">Demo</p>
          {DEMO_NAV.map((item) => (
            <NavLink key={item.href} {...item} />
          ))}
        </div>
        <div>
          <p className="nav-group__label">Platform</p>
          {PLATFORM_NAV.map((item) => (
            <NavLink key={item.href} {...item} />
          ))}
        </div>
        <div>
          <p className="nav-group__label">Integrator</p>
          {INTEGRATOR_NAV.map((item) => (
            <NavLink key={item.href} {...item} />
          ))}
        </div>
      </div>
      <div className="sidebar__account" data-label="Local Dev · stub mode">
        <strong>Local Dev</strong>
        <span className="sidebar__account-detail">Integrator · stub mode</span>
      </div>
    </aside>
  );
}
