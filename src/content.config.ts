/**
 * 内容集合定义：
 * - blog：每篇文章一个目录，目录下按语言存放 Markdown（如 zh-cn.md）；可选字段在此统一归一化
 * - spec：站点固定页（如 about）的文案文件
 */
import { defineCollection, z } from 'astro:content'
import { glob } from "astro/loaders";

const blogCollection = defineCollection({
    loader: glob({ pattern: '**/[^_]*.md', base: "./src/content/blog" }),
    schema: z.object({
        title: z.string(),
        pubDate: z.date(),
        updatedDate: z.date().optional(),
        draft: z.boolean().optional().default(false),
        pinned: z.boolean().optional().default(false),
        description: z.union([z.string(), z.null()]).optional().transform((value: string | null | undefined) => value ?? ''),
        image: z.union([z.string(), z.null()]).optional().transform((value: string | null | undefined) => value ?? ''),
        category: z.union([z.string(), z.null()]).optional().transform((value: string | null | undefined) => value ?? ''),
        categories: z
            .union([z.array(z.string()), z.string(), z.null()])
            .optional()
            .transform((value: string[] | string | null | undefined) => {
                if (Array.isArray(value)) {
                    return value.map((item) => String(item).trim()).filter(Boolean);
                }
                const single = String(value ?? '').trim();
                return single ? [single] : [];
            }),
        slugId: z.string()
    }),
})

const specCollection = defineCollection({
    loader: glob({ pattern: '**/[^_]*.md', base: "./src/content/spec" }),
})
export const collections = {
    blog: blogCollection,
    spec: specCollection,
}