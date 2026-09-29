'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  KeyRound,
  LayoutDashboard,
  ListOrdered,
  Settings,
  Sparkles,
  TerminalSquare,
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

const INTEGRATOR_NAV: NavEntry[] = [
  { href: '/overview', label: 'Overview', icon: LayoutDashboard },
  { href: '/sessions', label: 'Sessions', icon: ListOrdered },
  { href: '/webhooks', label: 'Webhooks', icon: Webhook },
  { href: '/api-keys', label: 'API Keys', icon: KeyRound },
  { href: '/settings', label: 'Settings', icon: Settings },
];

function NavLink({ href, label, icon: Icon }: NavEntry) {
  const pathname = usePathname();
  const active = pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      className={`nav-item${active ? ' nav-item--active' : ''}`}
      data-label={label}
      aria-label={label}
    >
      <Icon className="nav-item__icon" size={20} strokeWidth={1.5} aria-hidden />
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
          // eslint-disable-next-line @next/next/no-img-element
          <img className="logo__img logo__img--mark" src="/branding/rheza_mark_white.svg" alt="Rheza" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="logo__img logo__img--wordmark" src="/branding/rheza_wordmark_white.svg" alt="Rheza" />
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
          <p className="nav-group__label">Operations</p>
          {INTEGRATOR_NAV.map((item) => (
            <NavLink key={item.href} {...item} />
          ))}
        </div>
      </div>
      <Link href="/platform" className="nav-item" data-label="Rheza app" aria-label="Rheza app">
        <Sparkles className="nav-item__icon" size={20} strokeWidth={1.5} aria-hidden />
        <span className="nav-item__label">Rheza app</span>
      </Link>
      <div className="sidebar__account" data-label="Local Dev · stub mode">
        <strong>Local Dev</strong>
        <span className="sidebar__account-detail">Integrator · stub mode</span>
      </div>
    </aside>
  );
}
