/** 复制邮箱按钮：绑定 [data-email] 与 #copy-email-btn 的点击复制，dataset.bound 防止重复绑定 */
import { copyText } from '@utils/copy';

function initHeaderContactCopy() {
  const copyButtons = Array.from(document.querySelectorAll<HTMLElement>('[data-email].copy-email-action, #copy-email-btn'));

  copyButtons.forEach((button) => {
    if (button.dataset.bound === 'true') return;
    button.dataset.bound = 'true';

    button.addEventListener('click', async () => {
      const email = button.getAttribute('data-email') || '';
      if (!email) return;
      await copyText(email, button);
      window.setTimeout(() => button.setAttribute('title', '复制邮箱'), 1600);
    });
  });
}

document.addEventListener('DOMContentLoaded', initHeaderContactCopy);
document.addEventListener('astro:page-load', initHeaderContactCopy);
document.addEventListener('astro:after-swap', initHeaderContactCopy);
