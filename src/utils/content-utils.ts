import { getCollection, getEntry } from 'astro:content';
import type { CollectionEntry } from 'astro:content';

type BlogEntry = CollectionEntry<'blog'>;
let buildEntries: Promise<BlogEntry[]> | undefined;

// 生产构建复用快照，开发时读取实时内容。返回副本以免调用方改变排序。
export async function getBlogEntrySort(): Promise<BlogEntry[]> {
  if (!import.meta.env.PROD) return loadBlogEntries();
  buildEntries ??= loadBlogEntries().catch((error: unknown) => {
    buildEntries = undefined;
    throw error;
  });
  return (await buildEntries).slice();
}

async function loadBlogEntries() {
  const blogEntries = await getCollection('blog', ({ data }: BlogEntry) => !import.meta.env.PROD || data.draft !== true);
  // 同一文章目录只保留首个语言版本。
  const grouped = new Map<string, BlogEntry>();
  for (const post of blogEntries) {
    const slash = post.id.lastIndexOf('/');
    if (slash < 0) continue;
    const dir = post.id.slice(0, slash);
    if (!grouped.has(dir)) grouped.set(dir, { ...post, id: dir });
  }
  return [...grouped.values()].sort((a, b) =>
    Number(!!b.data.pinned) - Number(!!a.data.pinned) ||
    b.data.pubDate.valueOf() - a.data.pubDate.valueOf() || b.id.localeCompare(a.id));
}

export function getSpec(spec: string) {
  return getEntry('spec', spec + '/zh-cn');
}
