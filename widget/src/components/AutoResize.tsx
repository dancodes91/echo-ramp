import { type ReactNode, useEffect, useRef } from 'react';

import { reportResize } from '../bridge/post-message.js';

export function AutoResize({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const observer = new ResizeObserver(() => {
      reportResize(el.offsetHeight);
    });
    observer.observe(el);
    reportResize(el.offsetHeight);
    return () => observer.disconnect();
  }, []);

  return <div ref={ref}>{children}</div>;
}
