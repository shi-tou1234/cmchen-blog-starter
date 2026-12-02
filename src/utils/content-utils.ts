import { getCollection, getEntry } from 'astro:content';
import type { CollectionEntry } from 'astro:content';

type BlogEntry = CollectionEntry<'blog'>;
type BlogFilter = (entry: BlogEntry) => boolean | undefined;
type BlogSort = (a: BlogEntry, b: BlogEntry) => number;

let buildEntries: Promise<BlogEntry[]> | undefined;

/**
 * 获取排序后的博客条目
 * @param filter 过滤函数，可选，默认过滤掉生产环境中的草稿文章
 * @param sort 排序函数，可选，默认按发布日期降序排列
 * @returns 排序后的博客条目数组
 */
export async function getBlogEntrySort(filter?: BlogFilter, sort?: BlogSort): Promise<BlogEntry[]> {
  if (!import.meta.env.PROD || filter || sort) return loadBlogEntries(filter, sort);

  // A static build uses one content snapshot. Development reads the live collection.
  buildEntries ??= loadBlogEntries().catch((error: unknown) => {
    buildEntries = undefined;
    throw error;
  });
  return (await buildEntries).slice();
}

async function loadBlogEntries(filter?: BlogFilter, sort?: BlogSort): Promise<BlogEntry[]> {
  
  const defaultFilter = ({ data }: BlogEntry) => {
    return import.meta.env.PROD ? data.draft !== true : true;
  };

  const defaultSort = (a: BlogEntry, b: BlogEntry) => {
    const aPinned = a.data.pinned ? 1 : 0;
    const bPinned = b.data.pinned ? 1 : 0;
    if (aPinned !== bPinned) return bPinned - aPinned;
    const timeDiff = b.data.pubDate.valueOf() - a.data.pubDate.valueOf();
    if (timeDiff !== 0) return timeDiff;
    return b.id.localeCompare(a.id);
  };

  const blogEntries = await getCollection('blog', filter || defaultFilter);

  // Group entries by directory, strip locale suffix from ID
  const grouped = new Map<string, BlogEntry>();
  for (const post of blogEntries) {
    const parts = post.id.split('/');
    if (parts.length < 2) continue;
    const dir = parts.slice(0, -1).join('/');
    if (!grouped.has(dir)) {
      grouped.set(dir, { ...post, id: dir });
    }
  }

  return Array.from(grouped.values()).sort(sort || defaultSort);
}

export async function getSpec(
    spec: string
) {
    return await getEntry('spec', `${spec}/zh-cn`);
}
