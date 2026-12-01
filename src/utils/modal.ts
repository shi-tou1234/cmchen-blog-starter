/**
 * 弹窗公共逻辑：统一状态、滚动锁、焦点与退场。
 *
 * 一个模态层的「打开」不只是改 class：可见性、aria-hidden、inert、
 * 背景滚动、焦点归属都必须跟着同一个状态走。这里把它们收在一处，
 * 并允许任意时刻反向切换——旧的退场回调会因为 token 变化而失效。
 */

type FocusTarget = HTMLElement | EventTarget | null | undefined;

export interface ModalOptions {
  /** 打开态类名，默认 is-open */
  openClass?: string;
  /** 用类名切换隐藏态（旧组件用 Tailwind .hidden）；默认用 hidden 属性 */
  hiddenClass?: string | null;
  /** 滚动锁的 key；默认用元素 id */
  scrollLockKey?: string;
  /** 是否锁背景滚动，默认 true */
  lockScroll?: boolean;
  /** 打开后聚焦的元素；默认取容器内第一个可聚焦元素 */
  initialFocus?: () => HTMLElement | null;
  /** 关闭后延迟多久真正隐藏，默认 160ms（与 motion.css 的退场节奏一致） */
  exitDelay?: number;
  onOpen?: () => void;
  onClose?: () => void;
}

export interface ModalController {
  readonly element: HTMLElement;
  readonly isOpen: boolean;
  open(_trigger?: FocusTarget): void;
  close(): void;
  toggle(_trigger?: FocusTarget): void;
  destroy(): void;
}

interface ModalState {
  element: HTMLElement;
  options: Required<Pick<ModalOptions, 'openClass' | 'scrollLockKey' | 'lockScroll' | 'exitDelay'>> &
    ModalOptions;
  isOpen: boolean;
  token: number;
  trigger: HTMLElement | null;
  hideTimer: number | null;
  controller: ModalController;
}

const controllers = new WeakMap<HTMLElement, ModalState>();
const openStack: ModalState[] = [];

/* ------------------------------------------------------------------ *
 * 背景滚动锁：按 key 计数，多个弹层叠加时不会提前解锁
 * ------------------------------------------------------------------ */
const scrollLocks = new Set<string>();
let savedHtmlOverflow = '';
let savedBodyOverflow = '';
let savedBodyTouchAction = '';

export function setBodyScrollLocked(key: string, locked: boolean): void {
  const wasLocked = scrollLocks.size > 0;
  if (locked) scrollLocks.add(key);
  else scrollLocks.delete(key);

  if (scrollLocks.size > 0) {
    if (!wasLocked) {
      savedHtmlOverflow = document.documentElement.style.overflow;
      savedBodyOverflow = document.body.style.overflow;
      savedBodyTouchAction = document.body.style.touchAction;
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
      document.body.style.touchAction = 'none';
    }
  } else if (wasLocked) {
    document.documentElement.style.overflow = savedHtmlOverflow;
    document.body.style.overflow = savedBodyOverflow;
    document.body.style.touchAction = savedBodyTouchAction;
  }

  // 加锁时也要通知，回顶按钮才能在弹层打开的同一帧隐藏
  document.dispatchEvent(new CustomEvent('modal:scroll-lock', { detail: { locked: scrollLocks.size > 0 } }));
}

/** 兼容旧调用点；新代码请用 setBodyScrollLocked(key, bool) */
export function lockBodyScroll(locked: boolean): void {
  setBodyScrollLocked('legacy', locked);
}

/** 背景滚动锁是否生效（供其他模块判断，例如回顶按钮） */
export function isBodyScrollLocked(): boolean {
  pruneDisconnectedModals();
  return scrollLocks.size > 0;
}

/** 当前是否有活动模态层（快捷键用它避免在非模态面板里误开搜索） */
export function hasOpenModal(): boolean {
  pruneDisconnectedModals();
  return openStack.some((state) => state.isOpen);
}

/** ClientRouter 换页会直接替换 DOM；把已断开的弹层同步清掉，避免残留滚动锁。 */
function pruneDisconnectedModals(): void {
  for (let i = openStack.length - 1; i >= 0; i -= 1) {
    if (!openStack[i].element.isConnected) openStack[i].controller.destroy();
  }
}

/* ------------------------------------------------------------------ *
 * 焦点圈住
 * ------------------------------------------------------------------ */
export function trapFocus(container: HTMLElement, event: KeyboardEvent): void {
  if (event.key !== 'Tab') return;
  const focusables = Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ),
  ).filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') return false;
    // 用 getClientRects 判断可见性，offsetParent 对 position:fixed 的子元素会误判
    return el.getClientRects().length > 0;
  });

  if (focusables.length === 0) return;

  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement;

  if (event.shiftKey) {
    if (active === first || !container.contains(active)) {
      event.preventDefault();
      last.focus();
    }
  } else if (active === last || !container.contains(active)) {
    event.preventDefault();
    first.focus();
  }
}

function firstFocusable(container: HTMLElement): HTMLElement | null {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ),
  ).find((el) => el.getClientRects().length > 0) ?? null;
}

function asTrigger(target: FocusTarget): HTMLElement | null {
  if (target instanceof HTMLElement) return target;
  return null;
}

function setHidden(state: ModalState, hidden: boolean): void {
  const { element, options } = state;
  if (options.hiddenClass) {
    element.classList.toggle(options.hiddenClass, hidden);
  } else {
    element.hidden = hidden;
  }
}

function setInert(element: HTMLElement, inert: boolean): void {
  // inert 属性会让元素及其后代退出 Tab 顺序和无障碍树
  element.inert = inert;
  if (inert) element.setAttribute('aria-hidden', 'true');
}

function removeFromStack(state: ModalState): void {
  const index = openStack.indexOf(state);
  if (index >= 0) openStack.splice(index, 1);
}

/** 系统中「减少动态效果」偏好；每次读取，避免偏好中途变化后仍用旧值 */
function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/* ------------------------------------------------------------------ *
 * 全局键盘处理：Escape 关闭栈顶，Tab 圈在栈顶弹层里。
 * 捕获阶段执行，先于组件自己的键盘逻辑，避免两套状态打架。
 * ------------------------------------------------------------------ */
let globalKeydownBound = false;
function bindGlobalKeydown(): void {
  if (globalKeydownBound || typeof document === 'undefined') return;
  globalKeydownBound = true;
  document.addEventListener('astro:after-swap', pruneDisconnectedModals);
  document.addEventListener(
    'keydown',
    (event) => {
      // 顺手清掉被 ClientRouter 换掉的旧弹层
      pruneDisconnectedModals();
      const state = openStack[openStack.length - 1];
      if (!state || !state.isOpen) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        state.controller.close();
      } else if (event.key === 'Tab') {
        trapFocus(state.element, event);
      }
    },
    true,
  );
}

/**
 * 获取/创建弹层控制器。同一元素重复调用会复用已有控制器，
 * 元素被 ClientRouter 替换后旧控制器会自动销毁。
 */
export function createModalController(element: HTMLElement, options: ModalOptions = {}): ModalController {
  bindGlobalKeydown();

  const cached = controllers.get(element);
  if (cached && cached.element.isConnected) return cached.controller;
  if (cached) cached.controller.destroy();

  const state: ModalState = {
    element,
    options: {
      openClass: 'is-open',
      hiddenClass: options.hiddenClass ?? null,
      scrollLockKey: options.scrollLockKey ?? element.id ?? `modal-${Math.random().toString(36).slice(2)}`,
      lockScroll: options.lockScroll ?? true,
      initialFocus: options.initialFocus,
      exitDelay: options.exitDelay ?? 160,
      onOpen: options.onOpen,
      onClose: options.onClose,
    },
    isOpen: false,
    token: 0,
    trigger: null,
    hideTimer: null,
    controller: null as unknown as ModalController,
  };

  const clearHideTimer = () => {
    if (state.hideTimer !== null) {
      window.clearTimeout(state.hideTimer);
      state.hideTimer = null;
    }
  };

  const controller: ModalController = {
    element,
    get isOpen() {
      return state.isOpen;
    },
    open(trigger?: FocusTarget) {
      if (state.isOpen) return;

      // 一次只保留一个模态层：打开新弹层时，旧的走同一条关闭路径
      for (const other of [...openStack]) {
        if (other !== state) other.controller.close();
      }

      clearHideTimer();
      state.token += 1;
      const token = state.token;
      state.isOpen = true;
      state.trigger = asTrigger(trigger) ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);

      setHidden(state, false);
      state.element.inert = false;
      state.element.removeAttribute('inert');
      state.element.setAttribute('aria-hidden', 'false');
      state.element.style.pointerEvents = 'auto';
      void state.element.offsetHeight; // 强制回流，让反向切换也能播入场

      requestAnimationFrame(() => {
        if (state.token !== token || !state.isOpen) return;
        state.element.classList.add(state.options.openClass);
      });

      if (state.options.lockScroll) setBodyScrollLocked(state.options.scrollLockKey, true);
      removeFromStack(state);
      openStack.push(state);

      // 同步聚焦：放在 rAF 里会让 iOS Safari 的软键盘错过本次用户手势
      const target = state.options.initialFocus?.() ?? firstFocusable(state.element);
      target?.focus({ preventScroll: true });

      state.options.onOpen?.();
    },
    close() {
      if (!state.isOpen) return;

      state.token += 1;
      const token = state.token;
      state.isOpen = false;
      clearHideTimer();

      state.element.classList.remove(state.options.openClass);
      setInert(state.element, true);
      state.element.style.pointerEvents = 'none';
      removeFromStack(state);
      if (state.options.lockScroll) setBodyScrollLocked(state.options.scrollLockKey, false);

      // 先让 onClose 恢复被隐藏的触发入口，再归还焦点
      state.options.onClose?.();

      const trigger = state.trigger;
      state.trigger = null;
      if (trigger?.isConnected && trigger.getClientRects().length > 0) {
        trigger.focus({ preventScroll: true });
      }

      const delay = prefersReducedMotion() ? 0 : state.options.exitDelay;
      state.hideTimer = window.setTimeout(() => {
        state.hideTimer = null;
        if (state.token !== token || state.isOpen) return; // 被重新打开打断的旧回调直接作废
        setHidden(state, true);
      }, delay);
    },
    toggle(trigger?: FocusTarget) {
      if (state.isOpen) controller.close();
      else controller.open(trigger);
    },
    destroy() {
      clearHideTimer();
      removeFromStack(state);
      if (state.options.lockScroll) setBodyScrollLocked(state.options.scrollLockKey, false);
      if (controllers.get(state.element) === state) controllers.delete(state.element);
      state.isOpen = false;
      state.token += 1;
    },
  };

  state.controller = controller;
  controllers.set(element, state);
  return controller;
}

/** 供内联脚本使用的全局入口（define:vars 脚本不能写 import） */
if (typeof window !== 'undefined') {
  (window as any).__modalApi = {
    createModalController,
    setBodyScrollLocked,
    isBodyScrollLocked,
    hasOpenModal,
    trapFocus,
    getModal(element: HTMLElement) {
      return controllers.get(element)?.controller ?? null;
    },
  };
}
