import i18nit from '@i18n/translation';
import { createModalController, hasOpenModal } from './modal';
import { baseUrl } from './url-utils';

const t = i18nit('zh-cn');
const historyKey = 'cmchen_search_history_v1';
const suggestions = ['AI 工具', '学习笔记', '归档', '博客指南', '生活记录'];
const resultLimit = 12;

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function getSearchHistory(): string[] {
  try {
    const items = JSON.parse(localStorage.getItem(historyKey) || '[]');
    return Array.isArray(items) ? items.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function saveSearchHistory(query: string) {
  try {
    const previous = getSearchHistory().filter((item) => item !== query);
    localStorage.setItem(historyKey, JSON.stringify([query, ...previous].slice(0, 6)));
  } catch {
    // Storage can be unavailable in a private browsing context.
  }
}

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
  const viewport = window.visualViewport;
  let requestId = 0;
  let timer: number | undefined;

  const cancelSearch = () => {
    requestId += 1;
    window.clearTimeout(timer);
    results.removeAttribute('aria-busy');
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
      void window.__loadPagefindNow?.();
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
    const currentRequest = requestId;
    const query = input.value.trim();
    const filter = category?.value ?? '';
    const isCurrent = () => !signal.aborted && currentRequest === requestId;
    writeSearchUrl(query, filter);
    if (scroller) scroller.scrollTop = 0;

    if (!query) {
      renderRecommendations();
      showStatus(t('search.placeholder'));
      return;
    }

    saveSearchHistory(query);
    recommendations.classList.add('hidden');
    if (import.meta.env.DEV) {
      showStatus('开发模式未生成全文索引，请构建后预览搜索效果。');
      return;
    }

    results.setAttribute('aria-busy', 'true');
    showStatus(t('search.searching'));
    try {
      const ready = await window.__loadPagefindNow?.();
      if (!isCurrent()) return;
      if (!ready || !window.pagefind) throw new Error('Pagefind index is unavailable');

      const { results: matches } = await window.pagefind.search(query, filter ? { filters: { category: filter } } : undefined);
      if (!isCurrent()) return;
      const articles = await Promise.all(matches.slice(0, resultLimit).map((match) => match.data()));
      if (!isCurrent()) return;

      if (!articles.length) {
        const retry = filter ? '<button type="button" class="search-suggestion-chip" data-search-reset-category>搜索全站</button>' : '';
        showStatus(filter ? `「${filter}」中没有找到“${query}”` : `没有找到“${query}”`, `
          <p class="mt-1 text-sm">换个关键词试试，或减少一些字词</p>
          <div class="mt-4 flex flex-wrap justify-center gap-2">${retry}
            <a href="${baseUrl('/archives/')}" class="search-suggestion-chip no-underline">浏览全部归档</a>
          </div>`);
        return;
      }

      results.innerHTML = articles.map((article) => `
        <div class="border-b border-[var(--border-color)] p-4 hover:bg-[var(--hover-bg-color)]">
          <a href="${escapeHtml(article.url)}" class="block no-underline">
            <h3 class="mb-2 text-lg font-semibold text-[var(--text-color)]">${escapeHtml(article.meta.title || article.url)}</h3>
            <p class="text-sm text-[var(--cover-subtitle-color)]">${article.excerpt}</p>
          </a>
        </div>`).join('') + (matches.length > articles.length ? `
        <p class="p-3 text-center text-xs text-[var(--cover-subtitle-color)]">
          共 ${matches.length} 条结果，仅显示前 ${articles.length} 条
        </p>` : '');
      feedback.textContent = `找到 ${matches.length} 条结果`;
    } catch (error) {
      if (!isCurrent()) return;
      console.warn('Search failed:', error);
      showStatus(t('search.error'), '<button type="button" class="search-suggestion-chip mt-3" data-search-retry>重试</button>');
    } finally {
      if (isCurrent()) results.removeAttribute('aria-busy');
    }
  };

  const scheduleSearch = () => {
    cancelSearch();
    timer = window.setTimeout(() => void search(), 300);
  };

  trigger.addEventListener('click', () => controller.open(trigger), { signal });
  modal.querySelector('#close-search')?.addEventListener('click', () => controller.close(), { signal });
  modal.addEventListener('click', (event) => {
    if (event.target instanceof Node && !panel?.contains(event.target)) controller.close();
  }, { signal });
  input.addEventListener('input', (event) => {
    if (!(event instanceof InputEvent) || !event.isComposing) scheduleSearch();
  }, { signal });
  input.addEventListener('compositionend', scheduleSearch, { signal });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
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
    if (event.target.closest('[data-search-reset-category]') && category) {
      category.value = '';
      input.focus();
      void search();
    } else if (event.target.closest('[data-search-retry]')) {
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
    controller.open(target ?? trigger);
  }, { signal });

  window.__openSearchModal = (from = trigger) => controller.open(from);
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
    controller.open(trigger);
  }
}

mountSearch();
document.addEventListener('astro:page-load', mountSearch);
