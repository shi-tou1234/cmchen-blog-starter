import assert from 'node:assert/strict';
import test from 'node:test';
import { AdminService } from '../src/utils/admin-service.ts';
import { loadPostSummaries } from '../src/utils/admin/post-summaries.ts';

const path = 'src/content/blog/intro/en.md';
const service = () => new AdminService({ repoOwner: 'test', repoName: 'blog' });
const noop = () => {};

test('完整目录树提供版本，空目录不会再次请求或返回旧清单', async () => {
  const api = service();
  const requests = [];
  api.githubRequest = async url => {
    requests.push(url);
    return { tree: [{ path, type: 'blob', sha: 'version-1' }] };
  };
  assert.deepEqual(await api.listBlogMarkdownEntries('test', 'main'), [
    { path, slug: 'intro', lang: 'en', sha: 'version-1' },
  ]);
  assert.deepEqual(await api.listFilesByPrefix('empty/', 'test', 'main'), []);
  assert.equal(requests.length, 2);
});

test('同版本刷新复用显示字段，只为新版本读正文并清除已删除条目', async () => {
  const entries = Array.from({ length: 100 }, (_, i) => ({ path: String(i), sha: 'first' }));
  let reads = 0;
  const refresh = cache => loadPostSummaries(entries, cache, () => true, async key => {
    reads++;
    return { sha: entries[Number(key)].sha, summary: { title: key } };
  }, noop);
  const first = await refresh(new Map());
  assert.equal(reads, 100);
  const second = await refresh(first.next);
  assert.equal(reads, 100);
  entries[10].sha = 'second';
  entries.pop();
  const third = await refresh(second.next);
  assert.equal(reads, 101);
  assert.equal(third.next.get('10').sha, 'second');
  assert.equal(third.next.has('99'), false);
});

test('缺少目录版本或正文读取期间版本发生变化时不复用', async () => {
  const entries = [{ path }, { path: 'other', sha: 'old' }];
  const { next } = await loadPostSummaries(entries, new Map(), () => true,
    async () => ({ sha: 'new', summary: { title: 'updated' } }), noop);
  assert.equal(next.size, 0);
});

test('切换列表后停止分发剩余请求，不再回填旧结果', async () => {
  let active = true;
  let reads = 0;
  let rendered = 0;
  const entries = Array.from({ length: 50 }, (_, i) => ({ path: String(i) }));
  const loading = loadPostSummaries(entries, new Map(), () => active, async () => {
    reads++;
    return { summary: {} };
  }, () => rendered++);
  active = false;
  await loading;
  assert.equal(reads, 6);
  assert.equal(rendered, 0);
});
