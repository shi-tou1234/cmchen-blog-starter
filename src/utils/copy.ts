/**
 * 统一的复制反馈：成功只提示「已复制」，失败就地给出可手动选择的原文。
 */
let toastTimer: number | null = null;
// Astro 站内换页复用同一个 document，仅靠 document 身份判断不出切页；用导航代次标记。
let navEpoch = 0;
if (typeof document !== 'undefined') {
  document.addEventListener('astro:after-swap', () => { navEpoch += 1; });
}

function ensureToast(): HTMLElement {
  let toast = document.getElementById('copy-feedback-toast');
  if (toast instanceof HTMLElement) return toast;

  toast = document.createElement('div');
  toast.id = 'copy-feedback-toast';
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  toast.className =
    'fixed top-20 right-6 z-[var(--z-modal)] px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-color)] text-[var(--text-color)] shadow-[0_4px_12px_var(--shadow-color)] text-sm opacity-0 pointer-events-none transition-opacity duration-150';
  document.body.appendChild(toast);
  return toast;
}

function hideSelectableFallback(): void {
  document.getElementById('copy-fallback-panel')?.remove();
}

function showToast(message: string): void {
  hideSelectableFallback();
  const toast = ensureToast();
  toast.textContent = message;
  toast.classList.remove('opacity-0');
  if (toastTimer !== null) clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.add('opacity-0'), 1400);
}

function showSelectableFallback(text: string, anchor: HTMLElement | null): void {
  const existing = document.getElementById('copy-fallback-panel');
  existing?.remove();

  const panel = document.createElement('div');
  panel.id = 'copy-fallback-panel';
  panel.className =
    'fixed bottom-6 left-1/2 z-[var(--z-modal)] w-[min(92vw,32rem)] -translate-x-1/2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-color)] p-3 shadow-[0_8px_24px_var(--shadow-color)] text-sm';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', '复制失败，请手动复制');

  const label = document.createElement('p');
  label.className = 'mb-2 text-[var(--text-color)]/80';
  label.textContent = '复制失败，请手动选择下面的文本：';
  const field = document.createElement('textarea');
  field.readOnly = true;
  field.rows = 3;
  field.value = text;
  field.className =
    'w-full rounded border border-[var(--border-color)] bg-[var(--hover-bg-color)] p-2 font-mono text-xs text-[var(--text-color)]';
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '关闭';
  close.className = 'mt-2 rounded border border-[var(--border-color)] px-2 py-1';
  close.addEventListener('click', () => {
    panel.remove();
    anchor?.focus({ preventScroll: true });
  });
  panel.append(label, field, close);
  document.body.appendChild(panel);

  field.focus();
  field.select();
}

/** 复制成功统一提示「已复制」，失败则提供可手动选择的原文。 */
export async function copyText(text: string, anchor: HTMLElement | null = null): Promise<boolean> {
  if (!text) return false;
  const originEpoch = navEpoch;
  const isCurrentPage = () => navEpoch === originEpoch && (!anchor || anchor.isConnected);
  try {
    await navigator.clipboard.writeText(text);
    if (isCurrentPage()) showToast('已复制');
    return true;
  } catch {
    // 旧页面的异步拒绝不能在新页面执行回退复制，也不能抢走焦点。
    if (!isCurrentPage()) return false;
    const active = document.activeElement;
    const area = document.createElement('textarea');
    area.value = text;
    area.readOnly = true;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    try {
      area.select();
      if (document.execCommand('copy')) {
        showToast('已复制');
        return true;
      }
    } catch {
      // 落到可选择的原文
    } finally {
      const restoreFocus = document.activeElement === area;
      area.remove();
      if (restoreFocus && active instanceof HTMLElement) active.focus({ preventScroll: true });
    }
    if (isCurrentPage()) showSelectableFallback(text, anchor);
    return false;
  }
}
