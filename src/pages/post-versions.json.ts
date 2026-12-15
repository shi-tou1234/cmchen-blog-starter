/**
 * 生成 /post-versions.json：以源文件的 Git blob SHA1 作为文章版本指纹（与 GitHub Contents API 返回的 sha 一致），
 * 后台保存文章前用它比对线上是否已被其他端更新。
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { APIRoute } from 'astro';
import { getBlogEntrySort } from '@utils/content-utils';
import { baseUrl } from '@utils/url-utils';

export const GET: APIRoute = async () => {
  const posts = await getBlogEntrySort();
  const versions = new Map<string, { sha: string; url: string }>();

  for (const post of posts) {
    if (!post.filePath || post.data.draft) continue;
    const content = await readFile(post.filePath);
    // Match the blob SHA returned by the GitHub Contents API after saving.
    const sha = createHash('sha1')
      .update(`blob ${content.length}\0`)
      .update(content)
      .digest('hex');
    const id = post.id.split('/').map(encodeURIComponent).join('/');
    versions.set(post.filePath.replaceAll('\\', '/'), { sha, url: baseUrl(`/blog/${id}/`) });
  }

  return Response.json(Object.fromEntries(versions));
};
