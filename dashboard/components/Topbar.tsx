'use client';

import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';

import { useSidebar } from './AppShell';
import { Pill } from './ui/Pill';

export function Topbar({
  title,
  subtitle,
  pill = 'stub · localhost',
}: {
  title: string;
  subtitle: string;
  pill?: string;
}) {
  const { collapsed, toggle } = useSidebar();

  return (
    <div className="topbar">
      <div className="topbar__lead">
        <button
          className="icon-btn"
          type="button"
          onClick={toggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? (
            <PanelLeftOpen size={17} strokeWidth={2} aria-hidden />
          ) : (
            <PanelLeftClose size={17} strokeWidth={2} aria-hidden />
          )}
        </button>
        <div className="topbar__titles">
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
      </div>
      <Pill label={pill} />
    </div>
  );
}
