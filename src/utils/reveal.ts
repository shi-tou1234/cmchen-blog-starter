import { onPageScoped } from './page-lifecycle';

// 正文和首屏随路由一次呈现。卡片越过下边缘时才入场，不隐藏等待观察的内容。
onPageScoped(cleanup => {
  const cards = document.querySelectorAll<HTMLElement>('[data-card-reveal]');
  if (!cards.length) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const card = entry.target as HTMLElement;
      observer.unobserve(card);
      if (reduced.matches || entry.boundingClientRect.top < innerHeight * .85) continue;
      card.classList.add('is-entering');
      const finish = () => card.classList.remove('is-entering');
      card.addEventListener('animationend', finish, { once: true });
      card.addEventListener('animationcancel', finish, { once: true });
    }
  });
  cards.forEach(card => observer.observe(card));
  cleanup(() => observer.disconnect());
});
