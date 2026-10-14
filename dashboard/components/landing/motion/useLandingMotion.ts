'use client';

import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';

/** Desktop pinned story. Narrow widths and reduced motion stay static. */
export const DESKTOP_MOTION = '(min-width: 900px) and (prefers-reduced-motion: no-preference)';

export const MOTION_OK = '(prefers-reduced-motion: no-preference)';

let registered = false;

export function registerLandingMotion() {
  if (registered || typeof window === 'undefined') {
    return;
  }
  gsap.registerPlugin(useGSAP, ScrollTrigger, SplitText);
  registered = true;
}

if (typeof window !== 'undefined') {
  registerLandingMotion();
}

export function allowsMotion() {
  return typeof window !== 'undefined' && window.matchMedia(MOTION_OK).matches;
}

export { gsap, ScrollTrigger, SplitText, useGSAP };
