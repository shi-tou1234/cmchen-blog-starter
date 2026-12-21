import quoteFont from '@chinese-fonts/lxgwwenkaibright/dist/LXGWBright-Medium/result.css?url';
import katexCss from 'katex/dist/katex.min.css?url';
export { quoteFont };

// 归档和各分类页复用同一批文章，构建时只扫描一次渲染结果。
const hints = new WeakMap<{ html: string }, string>();

export function readingStyleHint(rendered?: { html: string }) {
  if (!rendered) return undefined;
  // 引用字体由文章自行加载，不与 HTML 和公式样式争用连接。
  if (!hints.has(rendered)) hints.set(rendered, readingStyles(rendered.html).includes(katexCss) ? katexCss : '');
  return hints.get(rendered) || undefined;
}

// 文章页和指向它的链接共用判断逻辑，避免给纯文本文章下载公式和字体样式。
export function readingStyles(html?: string): string[] {
  let hasQuotes = html === undefined || /<blockquote[\s>]/i.test(html);
  let hasMath = html === undefined;

  for (const [, names] of html?.matchAll(/\sclass="([^"]*)"/g) ?? []) {
    const classes = names.split(/\s+/);
    hasQuotes ||= classes.includes('quote');
    hasMath ||= classes.includes('katex') || classes.includes('katex-error');
    if (hasQuotes && hasMath) break;
  }

  return [...(hasQuotes ? [quoteFont] : []), ...(hasMath ? [katexCss] : [])];
}
