import { onPageScoped } from '@utils/page-lifecycle';
import { onPageScroll } from '@utils/scroll';

onPageScoped(cleanup => {
  const header = document.getElementById('main-header');
  if (!header) return;
  onPageScroll(({ y }) => header.classList.toggle('header-scrolled', y > 4));

  // 签名、标语和工具栏随窗口换行，目录与返回按钮要避开整个页头。
  const sidebar = document.querySelector<HTMLElement>('.post-right-sidebar');
  if (!sidebar) return;
  const observer = new ResizeObserver(([entry]) => {
    sidebar.style.setProperty('--post-header-height', Math.ceil(entry.contentRect.height) + 'px');
  });
  observer.observe(header);
  cleanup(() => observer.disconnect());
});
