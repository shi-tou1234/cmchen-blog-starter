import { cleanPostText } from './post-preview';

/** 先清洗 Markdown 再分别统计汉字数与英文/数字词数（中文按字计、英文按词计） */
export function readingStats(content = '') {
  const cleaned = cleanPostText(content);

  const cjkChars = (cleaned.match(/[\u3400-\u9FFF]/g) || []).length;
  const latinWords = (cleaned.match(/[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*/g) || []).length;

  return {
    wordCount: cjkChars + latinWords,
    minutes: Math.max(1, Math.ceil(cjkChars / 300 + latinWords / 200)),
  };
}
