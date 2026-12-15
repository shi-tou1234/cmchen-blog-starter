/**
 * 压缩 KaTeX 输出：把同一页面内重复出现的长 SVG path 提取到隐藏 <svg><defs> 中并用 <use> 引用，
 * 显著减小公式较多文章的 HTML 体积（仅合并出现 2 次以上、长度 ≥120 且只含 d 属性的路径）。
 */
import { createHash } from 'node:crypto';
import { s } from 'hastscript';
import { SKIP, visit } from 'unist-util-visit';

export function rehypeKatexPaths() {
  return (tree) => {
    const paths = new Map();
    visit(tree, { type: 'element', tagName: 'span' }, (node) => {
      if (!node.properties.className?.includes('katex-html')) return;
      visit(node, { type: 'element', tagName: 'path' }, (path, index, parent) => {
        const { d } = path.properties;
        if (!parent || index === undefined || typeof d !== 'string') return;
        if (d.length < 120 || Object.keys(path.properties).length !== 1) return;
        const occurrences = paths.get(d);
        if (occurrences) occurrences.push({ parent, index });
        else paths.set(d, [{ parent, index }]);
      });
      return SKIP;
    });

    const definitions = [];
    for (const [d, occurrences] of paths) {
      if (occurrences.length < 2) continue;
      const id = 'katex-path-' + createHash('sha256').update(d).digest('hex').slice(0, 16);
      definitions.push(s('path', { id, d, stroke: 'none' }));
      for (const { parent, index } of occurrences) {
        // The original KaTeX SVG still supplies its view box, size and current color.
        parent.children[index] = s('use', { href: '#' + id });
      }
    }

    if (definitions.length > 0) {
      tree.children.unshift(s('svg', {
        width: 0,
        height: 0,
        style: 'position:absolute;pointer-events:none',
        ariaHidden: 'true',
        focusable: 'false',
        dataPagefindIgnore: '',
      }, [s('defs', definitions)]));
    }
  };
}
