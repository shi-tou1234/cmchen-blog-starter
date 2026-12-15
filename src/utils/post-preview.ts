/** 去掉代码块、图片、链接、HTML 标签与 Markdown 符号，仅保留可读文字（列表摘要 / 阅读时长共用） */
export function cleanPostText(input: string): string {
  return String(input || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/!\[[^\]]*\]\((?:[^()\s]|\([^()]*\))*\)/g, " ")
    .replace(/\[[^\]]*\]\((?:[^()\s]|\([^()]*\))*\)/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[#>*_~\-|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** 超过 limit 个字符时截断并追加省略号 */
export function truncateText(input: string, limit: number): string {
  const text = String(input || "").trim();
  if (!text) return "";
  return text.length > limit ? `${text.slice(0, limit).trim()}...` : text;
}

/** 文章卡片摘要：优先用 frontmatter description，没有则从正文提取纯文本；都为空时给兜底文案 */
export function buildPostPreview(description: string, body: string, limit = 80): string {
  const desc = String(description || "").trim();
  if (desc) return truncateText(desc, limit);

  const cleaned = cleanPostText(body || "");
  if (!cleaned) {
    return "点击查看文章详情内容。";
  }

  return truncateText(cleaned, limit);
}
