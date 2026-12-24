import { isMap, parseDocument } from 'yaml';
import { normalizeCategoryItems } from '../blog-taxonomy.ts';

// 与 Astro 一致，日期是时间戳，形似日期的标题、分类和 slugId 仍是字符串。
function readHeader(source: string) {
  const doc = parseDocument(source, { customTags: ['timestamp'], merge: true });
  if (doc.errors.length) throw new Error('文章 frontmatter 格式错误：' + doc.errors[0].message);
  if (doc.contents && !isMap(doc.contents)) throw new Error('文章 frontmatter 必须是键值对');
  const fields: Record<string, unknown> = doc.toJS() ?? {};
  return { doc, fields };
}

function categoriesOf(fields: Record<string, unknown>) {
  const items = Array.isArray(fields.categories) ? fields.categories : [fields.categories];
  return normalizeCategoryItems([...items, fields.category].map((item) => String(item ?? '')));
}

export function parsePostMarkdown(markdown: string) {
  const text = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const opening = /^---[ \t]*\n/.exec(text);
  const rest = opening ? text.slice(opening[0].length) : '';
  const closing = /^---[ \t]*(?:\n|$)/m.exec(rest);
  if (!closing && /^(?:title|draft|pubDate|slugId)\s*:/m.test(rest)) {
    throw new Error('文章 frontmatter 缺少结尾的 ---');
  }
  const rawFrontmatter = closing ? rest.slice(0, closing.index) : '';
  const content = closing ? rest.slice(closing.index + closing[0].length) : text;
  const { fields: data } = readHeader(rawFrontmatter);
  const { draft = false } = data;
  if (typeof draft !== 'boolean' && !(typeof draft === 'string' && /^(true|false)$/i.test(draft))) {
    throw new Error('文章 draft 必须是 true 或 false');
  }

  return {
    rawFrontmatter,
    content,
    title: String(data.title ?? ''),
    description: String(data.description ?? ''),
    image: String(data.image ?? ''),
    categories: categoriesOf(data),
    pinned: String(data.pinned).toLowerCase() === 'true',
    pubDate: data.pubDate instanceof Date ? data.pubDate.toISOString() : String(data.pubDate ?? ''),
    slugId: String(data.slugId ?? ''),
    draft: String(draft).toLowerCase() === 'true',
  };
}

export type MarkdownPost = ReturnType<typeof parsePostMarkdown>;

export function buildPostMarkdown(post: MarkdownPost & { updatedDate: string }) {
  const { doc, fields } = readHeader(post.rawFrontmatter);
  doc.set('title', post.title);
  // datetime-local 只显示到分钟，未改动的分钟保留原始秒和毫秒。
  const pubDate = new Date(post.pubDate);
  if (
    !(fields.pubDate instanceof Date) ||
    Math.floor(fields.pubDate.getTime() / 60000) !== Math.floor(pubDate.getTime() / 60000)
  ) {
    doc.set('pubDate', pubDate);
  }
  doc.set('updatedDate', new Date(post.updatedDate));
  doc.set('draft', post.draft);
  if (post.pinned) doc.set('pinned', true);
  else doc.delete('pinned');
  doc.set('description', post.description);
  if (post.image) doc.set('image', post.image);
  else doc.delete('image');

  const categories = normalizeCategoryItems(post.categories);
  // 表单仅展示前三层，未编辑分类时保留手写的完整列表和注释。
  const original = categoriesOf(fields).slice(0, 3);
  if (categories.length !== original.length || categories.some((item, i) => item !== original[i])) {
    if (categories.length) {
      doc.set('category', categories[0]);
      doc.set('categories', categories);
    } else {
      doc.delete('category');
      doc.delete('categories');
    }
  }
  // 仓库目录名与文章 ID 可以不同。
  doc.set('slugId', String(fields.slugId || post.slugId));
  return `---\n${doc.toString({ lineWidth: 0 })}---\n${post.content}`;
}
