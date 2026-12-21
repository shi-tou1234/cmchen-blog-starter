import { isBodyScrollLocked } from './modal';
import { onPageScoped } from './page-lifecycle';
import { onPageScroll } from './scroll';

onPageScoped(() => {
  const btn = document.getElementById('backTop') ?? document.getElementById('backtop-global');
  const circle = btn?.querySelector<SVGCircleElement>('circle[stroke-dasharray]');
  if (!btn || !circle) return;

  btn.addEventListener('click', () => {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  });

  const mobile = matchMedia('(max-width: 767px)');
  let lastPercent = -1;
  let visible: boolean | undefined;
  onPageScroll(({ y, max, percent }) => {
    const show = !mobile.matches && max > 24 && y > 120 && !isBodyScrollLocked();
    if (visible !== show) {
      visible = show;
      btn.style.display = show ? 'flex' : 'none';
      btn.setAttribute('aria-hidden', String(!show));
      btn.tabIndex = show ? 0 : -1;
    }
    if (!show || percent === lastPercent) return;
    lastPercent = percent;
    const length = 40 * Math.PI;
    circle.style.strokeDasharray = `${length * percent / 100} ${length}`;
  });
});
