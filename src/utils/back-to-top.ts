import { getScrollProgressPercent } from './scroll';
import { isBodyScrollLocked } from './modal';

// 换页后旧按钮会被替换，WeakMap 找不到它；保留一份显式清理函数
let cleanupActive: (() => void) | null = null;

function cleanupBackToTop(): void {
  cleanupActive?.();
  cleanupActive = null;
}

if (typeof document !== 'undefined') {
  document.addEventListener('astro:before-swap', cleanupBackToTop);
}

/**
 * 给「回到顶部」按钮绑定：滚动时更新进度环 + 点击回顶。
 * 按钮只在离开首屏、页面确实可滚动时可用；弹层打开时一并隐藏。
 */
export function initBackToTop(
  btn: HTMLElement | null,
  circle: HTMLElement | null,
  options: { shownDisplay?: string } = {},
): void {
  if (!btn || !circle) return;

  // 同一页重复初始化或换页后，上一份监听都先摘掉
  cleanupBackToTop();

  const shownDisplay = options.shownDisplay ?? '';

  const handleScroll = () => {
    const percent = getScrollProgressPercent();
    const circumference = 2 * Math.PI * 20;
    const offset = circumference - (percent / 100) * circumference;
    circle.style.strokeDasharray = `${circumference - offset} ${offset}`;

    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const available = maxScroll > 24 && window.scrollY > 120 && !isBodyScrollLocked();
    btn.style.display = available ? shownDisplay : 'none';
    btn.setAttribute('aria-hidden', available ? 'false' : 'true');
    btn.tabIndex = available ? 0 : -1;
  };

  const scrollToTop = () => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  };

  const handleLockChange = () => handleScroll();
  window.addEventListener('scroll', handleScroll, { passive: true });
  window.addEventListener('resize', handleScroll, { passive: true });
  document.addEventListener('modal:scroll-lock', handleLockChange);
  btn.addEventListener('click', scrollToTop);
  cleanupActive = () => {
    window.removeEventListener('scroll', handleScroll);
    window.removeEventListener('resize', handleScroll);
    document.removeEventListener('modal:scroll-lock', handleLockChange);
    btn.removeEventListener('click', scrollToTop);
  };
  handleScroll();
}
