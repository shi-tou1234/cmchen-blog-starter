import { onPageScoped } from './page-lifecycle';

function setText(card: HTMLElement, selector: string, text: string) {
  const node = card.querySelector(selector);
  if (node) node.textContent = text;
}

function setCover(card: HTMLElement, selector: string, url?: string) {
  const node = card.querySelector<HTMLElement>(selector);
  if (!node || !url || !/^https?:\/\//i.test(url)) return;
  node.style.backgroundImage = `url(${JSON.stringify(url)})`;
  node.style.backgroundColor = 'transparent';
}

interface Repository {
  stargazers_count: number;
  forks: number;
  description?: string;
  language?: string;
  license?: { spdx_id: string };
  owner: { avatar_url: string };
}

function showRepository(card: HTMLElement, data: Repository) {
  if (!Number.isFinite(data?.stargazers_count) || !Number.isFinite(data?.forks) || !data?.owner) {
    throw new Error('Invalid repository response');
  }
  const fmt = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
  setText(card, '.gc-description', data.description?.replace(/:[a-zA-Z0-9_]+:/g, '') || 'Description not set');
  setText(card, '.gc-language', data.language || 'Unknown');
  setText(card, '.gc-forks', fmt.format(data.forks));
  setText(card, '.gc-stars', fmt.format(data.stargazers_count));
  setText(card, '.gc-license', data.license?.spdx_id || 'No License');
  setCover(card, '.gc-avatar', data.owner.avatar_url);
}

interface Song {
  name: string;
  ar?: { name: string }[];
  al?: { picUrl: string };
}

function showSong(card: HTMLElement, data: { songs: Song[] }) {
  const song = data?.songs?.[0];
  if (!song) throw new Error('Invalid song response');
  setText(card, '.music-title', song.name || '未知曲目');
  setText(card, '.music-artist', song.ar?.map(artist => artist.name).join(', ') || '未知艺术家');
  setCover(card, '.music-cover', song.al?.picUrl);
}

// 只观察外部信息卡。保留静态链接，慢请求或离线都不妨碍阅读。
onPageScoped(cleanup => {
  const cards = document.querySelectorAll<HTMLElement>('.markdown-content :is(.card-github, .card-music)');
  if (!cards.length) return;

  // 同一页内的相同卡片共用请求，离开时终止尚未完成的请求。
  const requests = new Map<string, Promise<unknown>>();
  function request(url: string) {
    const cached = requests.get(url);
    if (cached) return cached;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    cleanup(() => controller.abort());
    const result = fetch(url, { referrerPolicy: 'no-referrer', signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .finally(() => window.clearTimeout(timer));
    requests.set(url, result);
    return result;
  }

  async function loadCard(card: HTMLElement) {
    const { repo, songId } = card.dataset;
    try {
      if (repo) {
        const data = await request(`https://api.github.com/repos/${repo}`);
        if (card.isConnected) showRepository(card, data as Repository);
      } else if (songId) {
        const data = await request(`https://163api.qijieya.cn/song/detail?ids=${encodeURIComponent(songId)}`);
        if (card.isConnected) showSong(card, data as { songs: Song[] });
      }
    } catch {
      if (card.isConnected) card.classList.add('fetch-error');
    } finally {
      card.classList.remove('fetch-waiting');
    }
  }

  if (!('IntersectionObserver' in window)) {
    cards.forEach(loadCard);
    return;
  }
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting || !target.isConnected) continue;
      observer.unobserve(target);
      void loadCard(target as HTMLElement);
    }
  }, { rootMargin: '800px 0px' });
  cards.forEach(card => observer.observe(card));
  cleanup(() => observer.disconnect());
});
