type ScrollListener = (_state: { y: number; max: number; ratio: number; percent: number }) => void;

const listeners = new Set<ScrollListener>();
let frame = 0;
let height = 0;

// 每帧只读一次滚动位置。正文恢复排版、图片加载或窗口变化后重新测量高度。
function schedule() {
  if (!height || frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const y = window.scrollY;
    const max = height - window.innerHeight;
    const ratio = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;
    const percent = Math.round(ratio * 100);
    const state = { y, max, ratio, percent };
    for (const update of listeners) update(state);
  });
}

function measure() {
  height = document.documentElement.scrollHeight;
  schedule();
}

const observer = new ResizeObserver(measure);
window.addEventListener('scroll', schedule, { passive: true });
window.addEventListener('resize', measure);
document.addEventListener('modal:scroll-lock', schedule);
document.addEventListener('astro:page-load', schedule);
document.addEventListener('astro:before-swap', () => {
  listeners.clear();
  observer.disconnect();
  cancelAnimationFrame(frame);
  frame = height = 0;
});

/** 在当前页订阅滚动状态，换页前自动清理。 */
export function onPageScroll(update: ScrollListener) {
  if (!listeners.size) observer.observe(document.body);
  listeners.add(update);
  schedule();
}

/** 转动已绘制的两个半圆，避免逐帧修改 SVG 描边触发长文重绘。 */
export function readingRing(button: HTMLElement) {
  const [right, left] = button.querySelectorAll<SVGSVGElement>('.reading-ring > span > svg');
  let previous = 0;
  return (ratio: number) => {
    if (ratio === previous) return;
    if (ratio <= .5 || previous < .5) right.style.transform = `rotate(${Math.min(0, ratio * 360 - 180)}deg)`;
    if (ratio >= .5 || previous > .5) left.style.transform = `rotate(${Math.max(-180, ratio * 360 - 360)}deg)`;
    previous = ratio;
  };
}
