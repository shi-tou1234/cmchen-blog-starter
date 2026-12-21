import { onPageScoped } from '@utils/page-lifecycle';
import { onPageScroll } from '@utils/scroll';

onPageScoped(() => {
  const logo = document.querySelector('.header-logo');
  if (!logo) return;
  const mobile = window.matchMedia('(max-width: 767px)');
  let lastY = -1;
  let distance = 0;

  // 只累计连续同方向的距离，下滑 120px 收起，上滑 24px 即可找回标题。
  onPageScroll(({ y }) => {
    if (!mobile.matches) {
      logo.classList.remove('is-logo-hidden');
      lastY = -1;
      distance = 0;
      return;
    }
    if (lastY < 0) {
      lastY = y;
      return;
    }
    const delta = y - lastY;
    lastY = y;
    distance = delta * distance < 0 ? delta : distance + delta;
    if (y < 80 || distance < -24) logo.classList.remove('is-logo-hidden');
    else if (y > 80 && distance > 120) logo.classList.add('is-logo-hidden');
  });
});
