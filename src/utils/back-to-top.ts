import { isBodyScrollLocked } from './modal';
import { onPageScoped } from './page-lifecycle';
import { onPageScroll, readingRing } from './scroll';

onPageScoped(() => {
  const btn = document.getElementById('backTop') ?? document.getElementById('backtop-global');
  if (!btn) return;
  const updateRing = readingRing(btn);

  btn.addEventListener('click', () => {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  });

  const mobile = matchMedia('(max-width: 767px)');
  const bar = document.getElementById('post-reading-shell') && document.getElementById('global-progress-bar');
  let lastRatio = -1;
  let visible: boolean | undefined;
  onPageScroll(({ y, max, ratio }) => {
    if (bar) {
      bar.classList.toggle('is-visible', max > 0);
      if (ratio !== lastRatio) {
        bar.style.transform = `scaleX(${ratio})`;
        lastRatio = ratio;
      }
    }
    const show = !mobile.matches && max > 24 && y > 120 && !isBodyScrollLocked();
    if (visible !== show) {
      visible = show;
      btn.setAttribute('aria-hidden', String(!show));
      btn.inert = !show;
      if (btn instanceof HTMLButtonElement) btn.tabIndex = show ? 0 : -1;
    }
    if (show) updateRing(ratio);
  });
});
