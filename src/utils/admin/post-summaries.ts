import type { MarkdownPost } from "./post-markdown";

type Entry = { path: string; sha?: string };
type Summary = Pick<MarkdownPost, "title" | "pubDate" | "categories" | "draft" | "pinned">;

export type SummaryCache = Map<string, { sha: string; summary: Summary }>;

export function cachedSummary(cache: SummaryCache, entry: Entry) {
  const cached = cache.get(entry.path);
  return entry.sha && cached?.sha === entry.sha ? cached.summary : undefined;
}

// 只保留这次列表的显示字段。无版本、读取失败、目录与正文版本不一致时均不缓存。
export async function loadPostSummaries(
  entries: Entry[],
  previous: SummaryCache,
  isCurrent: () => boolean,
  load: (_path: string) => Promise<{ sha?: string; summary: Summary }>,
  onSummary: (_path: string, _summary: Summary, _reused: boolean) => void,
) {
  const next: SummaryCache = new Map();
  let cursor = 0;
  let complete = true;

  async function worker() {
    while (cursor < entries.length && isCurrent()) {
      const entry = entries[cursor++];
      try {
        const cached = cachedSummary(previous, entry);
        const result = cached ? { sha: entry.sha, summary: cached } : await load(entry.path);
        if (!isCurrent()) return;
        onSummary(entry.path, result.summary, Boolean(cached));
        if (entry.sha && entry.sha === result.sha) {
          next.set(entry.path, { sha: entry.sha, summary: result.summary });
        }
      } catch (error) {
        complete = false;
        console.warn("[admin] 单篇文章分类提取失败:", entry.path, error);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, entries.length) }, worker));
  return { next, complete };
}
