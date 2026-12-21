import { onPageScoped } from '@utils/page-lifecycle';
import { onPageScroll } from '@utils/scroll';

onPageScoped(() => {
  const header = document.getElementById('main-header');
  if (header) onPageScroll(({ y }) => header.classList.toggle('header-scrolled', y > 4));
});
