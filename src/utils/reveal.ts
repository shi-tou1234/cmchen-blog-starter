import { onPageScoped } from './page-lifecycle';

// 切页时断开上一页的观察器，正文和卡片共享同一批入场回调。
onPageScoped(cleanup => {
  document.querySelectorAll<HTMLElement>('.markdown-content > *').forEach((el, index) => {
    el.dataset.cardReveal = '';
    el.style.setProperty('--card-reveal-delay', (index % 5) * 50 + 'ms');
  });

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
