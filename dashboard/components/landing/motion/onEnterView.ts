/** Run once when an element enters the viewport. Falls back to running immediately. */
export function onEnterView(
  element: Element,
  onEnter: () => void,
  options?: { threshold?: number },
): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    onEnter();
    return () => undefined;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        onEnter();
        observer.disconnect();
      }
    },
    { threshold: options?.threshold ?? 0.35, rootMargin: '0px 0px -8% 0px' },
  );
  observer.observe(element);
  return () => observer.disconnect();
}
