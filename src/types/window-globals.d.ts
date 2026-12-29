// 本项目客户端脚本大量使用 window.__xxx 约定式全局，
// 此处为近期改动引入的全局属性补充类型声明，其余历史属性沿用既有宽松风格。

declare global {
  interface Window {
    /** 按需加载 Pagefind（首次打开搜索面板时由入口调用；resolve true = 索引可用，false = 加载失败） */
    __loadPagefindNow?: () => Promise<boolean>;
    __pagefindReadyPromise?: Promise<boolean> | null;
    /** 搜索面板的移动端菜单、键盘快捷键和 404 页面入口 */
    __openSearchModal?: (_trigger?: HTMLElement) => void;
    pagefind?: {
      destroy: () => Promise<void>;
      search: (_query: string, _options?: { filters: Record<string, string> }) => Promise<{
        results: Array<{ id: string; data: () => Promise<{ url: string; meta: { title: string }; excerpt: string }> }>;
      }>;
    };
  }
}

export {};
