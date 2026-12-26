/**
 * 文章目录共用的标题数据、锚点与滚动策略。
 * 桌面侧栏目录和移动端 FAB 目录都从这里取数据，避免两套 id / 滚动偏移。
 */

export interface TocHeading {
  id: string;
  text: string;
  level: 2 | 3;
  element: HTMLHeadingElement;
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[\s\u3000]+/g, '-')
    .replace(/[^\w\-\u4e00-\u9fa5]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

// 侧栏目录与移动端面板共享同一份标题缓存，避免换页时重复扫描和分配 id。
const headingCache = new WeakMap<HTMLElement, TocHeading[]>();

/** 读取正文标题；没有 id 的补一个稳定 id，重复标题自动加序号 */
export function getTocHeadings(): TocHeading[] {
  const markdown = document.querySelector('.markdown-content');
  if (!(markdown instanceof HTMLElement)) return [];
  const cached = headingCache.get(markdown);
  if (cached) return cached;

  const used = new Set<string>();
  const headings = Array.from(markdown.querySelectorAll<HTMLHeadingElement>('h2, h3'))
    .map((element) => {
      const text = (element.textContent || '').trim();
      if (!text) return null;

      if (!element.id) {
        const base = slugify(text) || `heading-${used.size + 1}`;
        let id = base;
        let index = 2;
        while (document.getElementById(id) || used.has(id)) {
          id = `${base}-${index}`;
          index += 1;
        }
        element.id = id;
      }
      used.add(element.id);

      return {
        id: element.id,
        text,
        level: element.tagName === 'H3' ? 3 : 2,
        element,
      } as TocHeading;
    })
    .filter((item): item is TocHeading => item !== null);
  headingCache.set(markdown, headings);
  return headings;
}

/** 标题滚动时的顶部留白：跟随当前页头高度 */
export function getTocScrollOffset(): number {
  const header = document.getElementById('main-header') || document.querySelector('header');
  return (header?.getBoundingClientRect().height || 0) + 8;
}

/** 正文标题按文档顺序排列，取参考线以上最近的一项。 */
export function activeTocId(headings: TocHeading[], extra = 0): string {
  const line = getTocScrollOffset() + extra + 1;
  let low = 0;
  let high = headings.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (headings[mid].element.getBoundingClientRect().top <= line) low = mid + 1;
    else high = mid;
  }
  return headings[Math.max(0, low - 1)]?.id ?? '';
}

/** 统一跳转：普通模式平滑滚动，减弱动效直接到达，并写入可分享的锚点 */
export function scrollToTocHeading(id: string): void {
  const target = document.getElementById(id);
  if (!(target instanceof HTMLElement)) return;

  // 标题未入场时带有 translate 和 scale，按布局位置计算最终落点。
  let top = target.offsetTop - getTocScrollOffset();
  for (let parent = target.offsetParent; parent instanceof HTMLElement; parent = parent.offsetParent) {
    top += parent.offsetTop + parent.clientTop;
  }
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  window.scrollTo({ top, behavior: reduce ? 'instant' : 'smooth' });

  if (window.location.hash !== `#${id}`) {
    // 保留 Astro ClientRouter 写在该历史项上的 state，否则浏览器后退会只改地址、不换正文
    history.replaceState(history.state, '', `#${id}`);
  }
}
