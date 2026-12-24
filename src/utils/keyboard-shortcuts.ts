import { navigate } from 'astro:transitions/client';
import { hasOpenModal } from './modal';
import { baseUrl } from './url-utils';

// 模块只执行一次。搜索快捷键由 search-modal.ts 统一处理。
let lastG = -Infinity;
document.addEventListener('keydown', event => {
  const target = event.target;
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || hasOpenModal()) return;
  if (target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'))) return;

  const now = performance.now();
  const goHome = event.key === 'h' && now - lastG < 800;
  lastG = event.key === 'g' ? now : -Infinity;
  if (goHome) {
    event.preventDefault();
    void navigate(baseUrl('/'));
  } else if (event.key === 'j' || event.key === 'k') {
    const selector = event.key === 'j' ? '[data-navi-next-post]' : '[data-navi-prev-post]';
    const link = document.querySelector<HTMLAnchorElement>(selector);
    if (link?.href) {
      event.preventDefault();
      void navigate(link.href);
    }
  }
});
