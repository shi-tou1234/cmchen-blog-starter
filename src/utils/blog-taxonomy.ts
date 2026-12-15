/**
 * 文章分类规则：
 * - 分类统一归一化为「一级/二级/三级」路径（如 学习笔记 / 数学 / 高数）
 * - 分类页 URL 参数用 b64- 前缀 + base64url 编码，旧的无前缀中文参数仍按 URI 解码兼容
 * - 提供按分类/一级分类/父子关系聚合文章的辅助函数，供列表页与分类页共用
 */
// 项目类型同步脚本尚未生成高保真 CollectionEntry 类型，此处先用本地回退类型避免编译中断
type BlogEntryWithLocaleStatus = {
  id: string;
  data: Record<string, any>;
  body: string;
  [key: string]: any;
};

const CATEGORY_PARAM_PREFIX = 'b64-';
export const STUDY_NOTE_CATEGORY = '学习笔记';
export const MATH_CATEGORY = '数学';
export const MATH_SUBJECTS = new Set(['高数', '线代', '复变函数', '概率论']);
const STUDY_NOTE_SUBCATEGORIES = new Set(['电路', '数电', '模电', '大物', '英语笔记', '数据结构']);

// 浏览器兼容的 base64url 编解码（不依赖 Node 的 Buffer）
function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): string {
  let base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) base64 += '=';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function getUncategorizedLabel(lang: string): string {
  return lang.toLowerCase().startsWith('zh') ? '未分类' : 'Uncategorized';
}

/** 文章带「数学」或数学科目（高数/线代/复变函数/概率论）时，返回「学习笔记/数学[/科目]」路径 */
function getMathCategoryPath(unique: string[]): string[] | null {
  const subject = unique.find((item) => MATH_SUBJECTS.has(item));
  if (subject) {
    return [STUDY_NOTE_CATEGORY, MATH_CATEGORY, subject];
  }

  if (unique.includes(MATH_CATEGORY)) {
    return [STUDY_NOTE_CATEGORY, MATH_CATEGORY];
  }

  return null;
}

/** 分类归一化：去重去空；数学类补全三级路径，单独的学习笔记子分类（电路/数电等）补上「学习笔记」父级 */
export function normalizeCategoryItems(categories: string[]): string[] {
  const unique = [...new Set(categories.map((item) => String(item).trim()).filter(Boolean))];
  if (unique.length === 0) return [];

  const mathPath = getMathCategoryPath(unique);
  if (mathPath) {
    const extras = unique.filter((item) => !mathPath.includes(item));
    return [...mathPath, ...extras];
  }

  if (unique.length === 1 && STUDY_NOTE_SUBCATEGORIES.has(unique[0])) {
    return [STUDY_NOTE_CATEGORY, unique[0]];
  }

  return unique;
}

export function getPrimaryCategoryFromItems(categories: string[]): string {
  return normalizeCategoryItems(categories)[0] || '';
}

export function getSubcategoriesFromItems(categories: string[]): string[] {
  return normalizeCategoryItems(categories).slice(1);
}

/** 编码分类页 URL 参数为 b64-<base64url>，避免中文分类名直接进路径 */
export function encodeCategoryParam(category: string): string {
  return `${CATEGORY_PARAM_PREFIX}${toBase64Url(category)}`;
}

/** 解码分类页参数：优先按 b64- 格式解，失败或旧链接则按 URI 组件解码 */
export function decodeCategoryParam(categoryParam: string): string {
  if (!categoryParam) return '';

  if (categoryParam.startsWith(CATEGORY_PARAM_PREFIX)) {
    const encoded = categoryParam.slice(CATEGORY_PARAM_PREFIX.length);
    if (encoded) {
      try {
        return fromBase64Url(encoded);
      } catch {
        console.warn('[blog-taxonomy] base64url 解码失败:', encoded);
      }
    }
  }

  try {
    return decodeURIComponent(categoryParam);
  } catch {
    return categoryParam;
  }
}

/** 读取文章分类并归一化（合并旧的 categories 数组与 category 单值）；没有分类时归为「未分类」 */
export function getPostCategories(
  post: Pick<BlogEntryWithLocaleStatus, 'data'>,
  lang: string,
): string[] {
  const uncategorized = getUncategorizedLabel(lang);
  const legacyCategories = Array.isArray(post.data.categories) ? post.data.categories : [];
  const singleCategory = String(post.data.category || '').trim();
  const normalized = normalizeCategoryItems([...legacyCategories, ...(singleCategory ? [singleCategory] : [])]);
  return normalized.length > 0 ? normalized : [uncategorized];
}

export function buildCategoriesMap(posts: BlogEntryWithLocaleStatus[], lang: string) {
  return posts.reduce((acc, post) => {
    getPostCategories(post, lang).forEach((category) => {
      if (!acc[category]) {
        acc[category] = [];
      }
      acc[category].push(post);
    });
    return acc;
  }, {} as Record<string, BlogEntryWithLocaleStatus[]>);
}

export function buildTopLevelCategoriesMap(posts: BlogEntryWithLocaleStatus[], lang: string) {
  return posts.reduce((acc, post) => {
    const primaryCategory = getPostCategories(post, lang)[0];
    if (!primaryCategory) return acc;

    if (!acc[primaryCategory]) {
      acc[primaryCategory] = [];
    }
    acc[primaryCategory].push(post);
    return acc;
  }, {} as Record<string, BlogEntryWithLocaleStatus[]>);
}

export function buildSubcategoriesByRoot(posts: BlogEntryWithLocaleStatus[], lang: string) {
  return posts.reduce((acc, post) => {
    const categories = getPostCategories(post, lang);

    for (let index = 0; index < categories.length - 1; index += 1) {
      const parent = categories[index];
      const child = categories[index + 1];
      if (!parent || !child || parent === child) continue;

      if (!acc[parent]) {
        acc[parent] = new Set<string>();
      }
      acc[parent].add(child);
    }

    return acc;
  }, {} as Record<string, Set<string>>);
}
