/**
 * 全站搜索弹窗：基于 Pagefind 做标题/正文检索，支持搜索历史、推荐关键词与分类筛选，
 * 并把当前查询同步到 URL 的 search / search-category 参数（刷新或分享链接后仍可还原）。
 * 弹层的开合、焦点圈定与滚动锁交给 modal.ts。
 */
import t from '@i18n/language/zh-cn';
import { createModalController, hasOpenModal } from './modal';
import { baseUrl } from './url-utils';

const historyKey = 'cmchen_search_history_v1';
const suggestions = ['AI 工具', '学习笔记', '归档', '博客指南', '生活记录'];
const resultLimit = 12;
const retryButton = '<button type="button" class="search-suggestion-chip h-12" data-search-retry>重试</button>';

// Pagefind 1.4 会缓存加载失败的分片。仅丢弃当前失败的实例，下次查询再按需初始化。
function discardFailedIndex() {
  if (!window.pagefind) return;
  void window.pagefind.destroy();
  window.pagefind = undefined;
  window.__pagefindReadyPromise = null;
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

/** 读取本地搜索历史（最多保留最近 6 条，损坏时返回空数组） */
function getSearchHistory(): string[] {
  try {
    const items = JSON.parse(localStorage.getItem(historyKey) || '[]');
    return Array.isArray(items) ? items.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

/** 把关键词放到历史最前并去重；私密模式下存储不可用时静默忽略 */
function saveSearchHistory(query: string) {
  try {
    const previous = getSearchHistory().filter((item) => item !== query);
    localStorage.setItem(historyKey, JSON.stringify([query, ...previous].slice(0, 6)));
  } catch {
    // Storage can be unavailable in a private browsing context.
  }
}

/** 将当前搜索词与分类写入 URL 查询参数（replaceState，不新增历史记录） */
function writeSearchUrl(query: string, category = '') {
  const url = new URL(window.location.href);
  if (query) url.searchParams.set('search', query);
  else url.searchParams.delete('search');
  if (query && category) url.searchParams.set('search-category', category);
  else url.searchParams.delete('search-category');
  if (url.href !== window.location.href) history.replaceState(history.state, '', url);
}

function mountSearch() {
  const modal = document.getElementById('search-modal');
  const trigger = document.getElementById('search-button');
  const input = modal?.querySelector<HTMLInputElement>('#search-input');
  const category = modal?.querySelector<HTMLSelectElement>('#search-category');
  const results = modal?.querySelector<HTMLElement>('#search-results');
  const recommendations = modal?.querySelector<HTMLElement>('#search-recommendations');
  const feedback = modal?.querySelector<HTMLElement>('#search-feedback');
  if (!modal || !trigger || !input || !results || !recommendations || !feedback || modal.dataset.bound) return;
  modal.dataset.bound = 'true';

  const lifetime = new AbortController();
  const { signal } = lifetime;
  const panel = modal.querySelector('.search-modal-content');
  const scroller = modal.querySelector('.search-modal-body');
  // 只在返回当前历史项时使用，不向分享链接添加分页和滚动参数。
  const saved: { url: string; count: number; top: number; index: number } | undefined = history.state?.blogSearch;
  let resume = saved?.url === location.href ? saved : null;
  if (saved) history.replaceState({ ...history.state, blogSearch: null }, '');
  const viewport = window.visualViewport;
  let requestId = 0;
  let timer: number | undefined;
  let submittedQuery = '';

  const cancelSearch = () => {
    requestId += 1;
    submittedQuery = '';
    window.clearTimeout(timer);
    results.removeAttribute('aria-busy');
    results.inert = false;
  };

  const showStatus = (message: string, actions = '') => {
    results.innerHTML = `<div class="p-8 text-center text-[var(--cover-subtitle-color)]"><p>${escapeHtml(message)}</p>${actions}</div>`;
    feedback.textContent = message;
  };

  const renderRecommendations = () => {
    const recent = getSearchHistory().slice(0, 6);
    const chips = (terms: string[]) => terms.map((term) => {
      const escaped = escapeHtml(term);
      return `<button type="button" class="search-suggestion-chip" data-search-suggestion="${escaped}">${escaped}</button>`;
    }).join('');
    recommendations.innerHTML = `
      <div class="flex items-center justify-between gap-3">
        <span class="text-xs font-semibold">推荐搜索</span>
        ${recent.length ? '<button type="button" data-search-clear-history class="text-xs">清空</button>' : ''}
      </div>
      ${recent.length ? `<div class="mt-2 flex flex-wrap gap-2" role="group" aria-label="最近搜索">${chips(recent)}</div>` : ''}
      <div class="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="推荐关键词">
        <span class="text-xs" aria-hidden="true">推荐关键词</span>${chips(suggestions.filter((term) => !recent.includes(term)))}
      </div>`;
    recommendations.classList.remove('hidden');
  };

  const syncViewport = () => {
    modal.style.setProperty('--search-vvh', `${Math.round(viewport?.height ?? window.innerHeight)}px`);
    modal.style.setProperty('--search-vv-top', `${Math.round(viewport?.offsetTop ?? 0)}px`);
  };

  const setFabHidden = (hidden: boolean) => {
    const fab = document.getElementById('mobile-fab');
    if (hidden && fab?.classList.contains('is-active') && fab.offsetParent !== null) {
      document.getElementById('mobile-fab-trigger')?.click();
    }
    fab?.classList.toggle('is-search-open', hidden);
  };

  const controller = createModalController(modal, {
    scrollLockKey: 'search',
    initialFocus: () => input,
    onOpen: () => {
      syncViewport();
      setFabHidden(true);
      void search();
    },
    onClose: () => {
      cancelSearch();
      setFabHidden(false);
      writeSearchUrl('');
    },
  });

  const search = async () => {
    cancelSearch();
    const position = resume;
    resume = null;
    const currentRequest = requestId;
    const query = input.value.trim();
    const filter = category?.value ?? '';
    const isCurrent = () => !signal.aborted && currentRequest === requestId;
    writeSearchUrl(query, filter);
    if (scroller) scroller.scrollTop = 0;

    if (!query) {
      renderRecommendations();
      showStatus(t.search.placeholder);
      return;
    }

    saveSearchHistory(query);
    recommendations.classList.add('hidden');
    if (import.meta.env.DEV) {
      showStatus('开发模式未生成全文索引，请构建后预览搜索效果。');
      return;
    }

    submittedQuery = query;
    results.setAttribute('aria-busy', 'true');
    // 快速命中不闪过中间页，等待期间旧结果不可误点。
    results.inert = true;
    timer = window.setTimeout(() => {
      showStatus(t.search.searching);
      // 1.4 的初始化请求失败后可能一直等待。允许慢请求继续完成，用户也可以主动刷新。
      timer = window.setTimeout(() => {
        if (!isCurrent()) return;
        showStatus('加载时间较长，可以继续等待或刷新页面',
          '<button type="button" class="search-suggestion-chip mt-3 h-12" data-search-reload>刷新并重试</button>');
        results.inert = false;
      }, 5000);
    }, 160);
    try {
      const ready = await window.__loadPagefindNow?.();
      if (!isCurrent()) return;
      if (!ready || !window.pagefind) throw new Error('Pagefind index is unavailable');

      const options = filter ? { filters: { category: filter } } : undefined;
      let { results: matches } = await window.pagefind.search(query, options);
      if (!isCurrent()) return;
      if (!matches.length) {
        const reset = filter ? '<button type="button" class="search-suggestion-chip" data-search-reset-category>搜索全站</button>' : '';
        showStatus(filter ? `「${filter}」中暂未找到“${query}”` : `暂未找到“${query}”`, `
          <p class="mt-1 text-sm">换个关键词，或检查网络后重试</p>
          <div class="mt-4 flex flex-wrap justify-center gap-2">${retryButton}${reset}
            <a href="${baseUrl('/archives/')}" class="search-suggestion-chip no-underline">浏览全部归档</a>
          </div>`);
        return;
      }

      let shown = 0;
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'block w-full p-3 text-sm text-[var(--link-color)] hover:bg-[var(--hover-bg-color)]';

      const renderMatch = async (match: (typeof matches)[number]) => {
        const article = await match.data();
        return `
          <div class="border-b border-[var(--border-color)] p-4 hover:bg-[var(--hover-bg-color)]">
            <a data-search-article href="${escapeHtml(article.url)}" class="block no-underline">
              <h3 class="mb-2 text-lg font-semibold text-[var(--text-color)]">${escapeHtml(article.meta.title || article.url)}</h3>
              <p class="text-sm text-[var(--cover-subtitle-color)]">${article.excerpt}</p>
            </a>
          </div>`;
      };

      const appendPage = async () => {
        const first = shown;
        const end = !first && position ? Math.max(position.count, resultLimit) : first + resultLimit;
        const pending = matches.slice(first, end).map(renderMatch);
        const page = Promise.all(pending);
        // 并行取完整批次，首屏先按排名展示前三条。恢复历史和翻页仍一次完成。
        let preview = 0;
        if (!first && !position && pending.length > 3) {
          const top = await Promise.race([Promise.all(pending.slice(0, 3)), page]);
          if (!isCurrent()) return;
          window.clearTimeout(timer);
          results.inert = false;
          results.innerHTML = top.join('');
          preview = top.length;
        }
        const articles = await page;
        if (!isCurrent()) return;

        if (!first && !preview) results.replaceChildren();
        if (!first) results.append(more);
        more.insertAdjacentHTML('beforebegin', articles.slice(preview).join(''));
        shown += articles.length;
        feedback.textContent = `共 ${matches.length} 条结果，已显示 ${shown} 条`;
        if (first && document.activeElement === more) {
          results.children[first]?.querySelector('a')?.focus({ preventScroll: true });
        }
        if (shown === matches.length) more.remove();
        else more.textContent = `加载更多（${shown} / ${matches.length}）`;
      };

      more.onclick = async () => {
        if (!isCurrent() || more.matches('[aria-disabled="true"], [data-search-reload]')) return;
        more.setAttribute('aria-disabled', 'true');
        more.textContent = '加载中…';
        try {
          // 旧的 data() 仍绑定失败的索引。重试时只取新一页，保留已显示的文章。
          if (!window.__pagefindReadyPromise) {
            // 重新初始化也可能卡住。复用分页按钮，保留现有结果和键盘焦点。
            timer = window.setTimeout(() => {
              if (!isCurrent()) return;
              more.removeAttribute('aria-disabled');
              more.dataset.searchReload = '';
              more.textContent = '加载时间较长，刷新并重试';
              feedback.textContent = more.textContent;
            }, 5000);
            const ready = await window.__loadPagefindNow?.();
            if (!isCurrent()) return;
            if (!ready || !window.pagefind) throw new Error('Pagefind index is unavailable');
            const fresh = await window.pagefind.search(query, options);
            if (!isCurrent()) return;
            // 重试期间站点可能重新发布，已有结果的顺序变化时从头展示。
            if (fresh.results.length <= shown || matches.slice(0, shown).some((match, i) => match.id !== fresh.results[i]?.id)) {
              input.focus({ preventScroll: true });
              void search();
              return;
            }
            matches = fresh.results;
          }
          await appendPage();
        } catch {
          if (!isCurrent()) return;
          discardFailedIndex();
          more.textContent = '加载失败，点击重试';
          feedback.textContent = more.textContent;
        } finally {
          if (isCurrent()) window.clearTimeout(timer);
          more.removeAttribute('data-search-reload');
          more.removeAttribute('aria-disabled');
        }
      };
      await appendPage();
      if (position && scroller && isCurrent()) {
        results.inert = false;
        results.children[position.index]?.querySelector('a')?.focus({ preventScroll: true });
        scroller.scrollTop = position.top;
      }
    } catch (error) {
      if (!isCurrent()) return;
      submittedQuery = '';
      discardFailedIndex();
      console.warn('Search failed:', error);
      showStatus(t.search.error, `<div class="mt-3">${retryButton}</div>`);
    } finally {
      if (isCurrent()) {
        window.clearTimeout(timer);
        results.inert = false;
        results.removeAttribute('aria-busy');
      }
    }
  };

  const scheduleSearch = () => {
    if (!input.value.trim()) {
      void search();
      return;
    }
    cancelSearch();
    results.inert = true;
    timer = window.setTimeout(() => void search(), 150);
  };

  const openSearch = (from = trigger) => {
    // 用户打开搜索时就开始加载索引，与弹窗布局和同步聚焦并行。
    void window.__loadPagefindNow?.();
    controller.open(from);
  };
  trigger.addEventListener('click', () => openSearch(), { signal });
  modal.querySelector('#close-search')?.addEventListener('click', () => controller.close(), { signal });
  modal.addEventListener('click', (event) => {
    if (panel && !event.composedPath().includes(panel)) controller.close();
  }, { signal });
  // 开始组词时，取消上一次输入留下的定时器和正在等待的结果。
  input.addEventListener('compositionstart', cancelSearch, { signal });
  input.addEventListener('input', (event) => {
    if (!(event instanceof InputEvent) || !event.isComposing) scheduleSearch();
  }, { signal });
  input.addEventListener('compositionend', scheduleSearch, { signal });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    // 输入防抖已发起同一次查询，回车不重复检索，也不折叠已展开的分页。
    if (submittedQuery && input.value.trim() === submittedQuery) return;
    void search();
  }, { signal });
  category?.addEventListener('change', () => void search(), { signal });
  recommendations.addEventListener('click', (event) => {
    if (!(event.target instanceof HTMLElement)) return;
    if (event.target.closest('[data-search-clear-history]')) {
      try { localStorage.removeItem(historyKey); } catch { return; }
      renderRecommendations();
      return;
    }
    const term = event.target.closest<HTMLElement>('[data-search-suggestion]')?.dataset.searchSuggestion;
    if (!term) return;
    input.value = term;
    input.focus();
    void search();
  }, { signal });
  results.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const article = event.target.closest('[data-search-article]');
    if (article && scroller) {
      const links = [...results.querySelectorAll('[data-search-article]')];
      const blogSearch = { url: location.href, count: links.length, index: links.indexOf(article), top: scroller.scrollTop };
      history.replaceState({ ...history.state, blogSearch }, '');
      return;
    }
    if (event.target.closest('[data-search-reset-category]') && category) {
      category.value = '';
      input.focus();
      void search();
    } else if (event.target.closest('[data-search-reload]')) {
      // 查询词和分类已写入 URL。刷新可终止旧索引内部的等待并还原搜索。
      window.location.reload();
    } else if (event.target.closest('[data-search-retry]')) {
      // 分块下载失败也可能返回空列表，显式重试时跳过失效的缓存。
      discardFailedIndex();
      if (event.detail === 0) input.focus({ preventScroll: true });
      void search();
    }
  }, { signal });

  viewport?.addEventListener('resize', syncViewport, { signal });
  viewport?.addEventListener('scroll', syncViewport, { signal });
  document.addEventListener('keydown', (event) => {
    if (hasOpenModal()) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    const editable = target?.isContentEditable || target?.matches('input, textarea, select');
    const slash = event.key === '/' && !editable && !event.altKey && !event.shiftKey && !event.ctrlKey && !event.metaKey;
    const shortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
    if (!slash && !shortcut) return;
    event.preventDefault();
    openSearch(target ?? trigger);
  }, { signal });

  window.__openSearchModal = openSearch;
  document.addEventListener('astro:before-swap', () => {
    lifetime.abort();
    cancelSearch();
    controller.destroy();
    delete window.__openSearchModal;
    delete modal.dataset.bound;
  }, { once: true, signal });

  const params = new URLSearchParams(window.location.search);
  const initialQuery = params.get('search')?.trim();
  if (initialQuery) {
    input.value = initialQuery;
    if (category) {
      category.value = params.get('search-category') ?? '';
      if (category.selectedIndex < 0) category.value = '';
    }
    openSearch();
  }
}

mountSearch();
document.addEventListener('astro:page-load', mountSearch);
