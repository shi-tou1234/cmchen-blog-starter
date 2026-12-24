/**
 * 支持清理的页面生命周期注册。
 * 模块首次执行和每次替换 body 后各初始化一次，避免 page-load 时重新绑定和重播动画。
 * init 内通过传入的 cleanup(fn) 登记清理动作（removeEventListener / clearInterval / disconnect 等）。
 */
export function onPageScoped(init: (cleanup: (fn: () => void) => void) => void): void {
  let cleanups: (() => void)[] = [];

  function runInit() {
    const previous = cleanups;
    cleanups = [];

    for (const cleanup of previous) {
      cleanup();
    }

    init((fn) => {
      cleanups.push(fn);
    });
  }

  runInit();
  document.addEventListener('astro:after-swap', runInit);
}

/** 给挂在 document / window 上的页面监听器统一设置卸载时机。 */
export function pageSignal(): AbortSignal {
  const controller = new AbortController();
  document.addEventListener('astro:before-swap', () => controller.abort(), { once: true });
  return controller.signal;
}
