/** Start work once the target enters the viewport buffer, with a cleanup for navigation. */
export function runWhenNearViewport(target: Element, start: () => void, rootMargin: string) {
  if (typeof IntersectionObserver !== 'function') {
    start();
    return () => {};
  }

  const observer = new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting) return;
    observer.disconnect();
    start();
  }, { rootMargin });
  observer.observe(target);
  return () => observer.disconnect();
}
