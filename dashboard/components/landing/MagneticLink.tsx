'use client';

import Link from 'next/link';
import { useRef } from 'react';

import { allowsMotion, gsap } from './motion/useLandingMotion';
import styles from './MagneticLink.module.css';

type Variant = 'primary' | 'ghost' | 'line' | 'onGradient' | 'ghostOnGradient';

export function MagneticLink({
  href,
  children,
  variant = 'primary',
  onClick,
}: {
  href: string;
  children: string;
  variant?: Variant;
  onClick?: () => void;
}) {
  const ref = useRef<HTMLAnchorElement>(null);
  const xTo = useRef<gsap.QuickToFunc | null>(null);
  const yTo = useRef<gsap.QuickToFunc | null>(null);

  const onMove = (event: React.PointerEvent<HTMLAnchorElement>) => {
    const node = ref.current;
    if (!node || !allowsMotion() || window.matchMedia('(pointer: coarse)').matches) {
      return;
    }
    if (!xTo.current || !yTo.current) {
      xTo.current = gsap.quickTo(node, 'x', { duration: 0.35, ease: 'power3' });
      yTo.current = gsap.quickTo(node, 'y', { duration: 0.35, ease: 'power3' });
    }
    const rect = node.getBoundingClientRect();
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    xTo.current(clamp(dx * 0.22, 10));
    yTo.current(clamp(dy * 0.22, 8));
  };

  const onLeave = () => {
    xTo.current?.(0);
    yTo.current?.(0);
  };

  const className = `${styles.link} ${styles[variant]}`;

  if (href.startsWith('#')) {
    return (
      <a
        ref={ref}
        href={href}
        className={className}
        onClick={onClick}
        onPointerMove={onMove}
        onPointerLeave={onLeave}
      >
        {children}
      </a>
    );
  }

  return (
    <Link
      ref={ref}
      href={href}
      className={className}
      onClick={onClick}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
    >
      {children}
    </Link>
  );
}

function clamp(value: number, limit: number) {
  return Math.max(-limit, Math.min(limit, value));
}
