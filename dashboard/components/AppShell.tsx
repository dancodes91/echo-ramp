'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';

import { Sidebar } from './Sidebar';

const SidebarContext = createContext<{ collapsed: boolean; toggle: () => void }>({
  collapsed: false,
  toggle: () => {},
});

export function useSidebar() {
  return useContext(SidebarContext);
}

export function AppShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <SidebarContext.Provider value={{ collapsed, toggle: () => setCollapsed((c) => !c) }}>
      <div className={`shell${collapsed ? ' shell--collapsed' : ''}`}>
        <Sidebar />
        {children}
      </div>
    </SidebarContext.Provider>
  );
}
