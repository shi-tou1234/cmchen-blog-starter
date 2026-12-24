// 插件公共工具函数

/**
 * 转义 HTML 特殊字符，防止 XSS
 * @param {string} str
 * @returns {string}
 */
export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SKIP_PARENT_TYPES = new Set([
  'inlineCode',
  'code',
  'math',
  'inlineMath',
  'html',
  'link',
  'linkReference',
  'definition',
]);

/**
 * 判断父节点类型是否应跳过文本处理（避免在代码块/链接等内部重复处理）
 * @param {string} parentType
 * @returns {boolean}
 */
export function shouldSkipParent(parentType) {
  return SKIP_PARENT_TYPES.has(parentType);
}
