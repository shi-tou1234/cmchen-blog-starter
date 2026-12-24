import { onPageScoped } from './page-lifecycle';

// 只观察显式标记的卡片。正文随页面直接显示，避免长文滚动时逐段合成滤镜和位移。
onPageScoped(cleanup => {
  const cards = document.querySelectorAll<HTMLElement>('[data-card-reveal]');
  if (!cards.length) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    cards.forEach(card => card.classList.add('is-visible'));
    return;
  }

  const observer = new IntersectionObserver(entries => {
    let index = 0;
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const card = entry.target as HTMLElement;
      if (card.classList.contains('post-card')) {
        card.style.setProperty('--card-reveal-delay', Math.min(index++, 2) * 95 + 'ms');
      }
      card.classList.add('is-visible');
      observer.unobserve(card);
    }
  }, { rootMargin: '0px 0px -12% 0px', threshold: 0.08 });

  cards.forEach(card => {
    card.classList.add('post-card-reveal');
    observer.observe(card);
  });
  cleanup(() => observer.disconnect());
});
