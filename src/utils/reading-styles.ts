import katexCss from 'katex/dist/katex.min.css?url';

// 归档和各分类页复用同一批文章，构建时只扫描一次渲染结果。
const hints = new WeakMap<{ html: string }, boolean>();

export function readingStyleHint(rendered?: { html: string }) {
  // 缺少预渲染结果时保留公式样式，避免直达页面时公式无样式。
  if (!rendered) return katexCss;
  if (!hints.has(rendered)) {
    const hasMath = /\sclass="(?:[^"]*\s)?katex(?:-error)?(?:\s|")/.test(rendered.html);
    hints.set(rendered, hasMath);
  }
  return hints.get(rendered) ? katexCss : undefined;
}
