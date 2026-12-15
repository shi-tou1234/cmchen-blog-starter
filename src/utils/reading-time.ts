import { cleanPostText } from './post-preview';

/** 先清洗 Markdown 再分别统计汉字数与英文/数字词数（中文按字计、英文按词计） */
function extractReadableCounts(content: string) {
  const cleaned = cleanPostText(content);

  const cjkChars = (cleaned.match(/[\u3400-\u9FFF]/g) || []).length;
  const latinWords = (cleaned.match(/[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*/g) || []).length;

  return { cjkChars, latinWords };
}

/** 估算阅读分钟数：中文 300 字/分钟、英文 200 词/分钟，向上取整且至少 1 分钟 */
export function estimateReadingMinutes(content: string): number {
  if (!content) return 1;

  const { cjkChars, latinWords } = extractReadableCounts(content);

  const cjkMinutes = cjkChars / 300;
  const latinMinutes = latinWords / 200;
  const minutes = Math.ceil(cjkMinutes + latinMinutes);

  return Math.max(1, minutes);
}

/** 可读字数/词数合计，用于文章页的字数统计 */
export function estimateWordCount(content: string): number {
  if (!content) return 0;

  const { cjkChars, latinWords } = extractReadableCounts(content);
  return cjkChars + latinWords;
}
