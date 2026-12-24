import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from 'yaml';
import { buildPostMarkdown, parsePostMarkdown } from '../src/utils/admin/post-markdown.ts';

const updatedDate = '2026-09-01T10:15:36.123Z';

test('只编辑标题时保留仓库草稿状态，取消勾选后才发布', () => {
  const post = parsePostMarkdown(
    '---\ntitle: 初稿\npubDate: 2026-08-18\nslugId: intro\ndraft: true\n---\n正文'
  );
  const edit = { ...post, title: '二稿', updatedDate };
  const saved = buildPostMarkdown(edit);
  assert.equal(parse(saved.split('---')[1]).draft, true);
  assert.equal(parsePostMarkdown(saved).title, '二稿');
  const published = buildPostMarkdown({ ...edit, draft: false });
  assert.equal(parse(published.split('---')[1]).draft, false);
});

test('Windows 文件可正确读取带逗号的分类、转义的标题和多行简介', () => {
  const source = [
    '\uFEFF---',
    'title: "读书：\\"笔记\\""',
    'slugId: "001"',
    'pubDate: 2026-08-18',
    'description: |-',
    '  第一行',
    '  第二行',
    'pinned: true',
    'categories: ["随笔, 记录", "C#"]',
    'category: "随笔, 记录"',
    'tags: [原创, 读书]',
    'extra:',
    '  title: 内部标题',
    '---',
    '',
    '    保留首行缩进',
    '![配图](./assets/a.webp)',
    '---',
    '末行  ',
    '',
  ].join('\r\n');
  const post = parsePostMarkdown(source);
  assert.equal(post.title, '读书："笔记"');
  assert.equal(post.description, '第一行\n第二行');
  assert.deepEqual(post.categories, ['随笔, 记录', 'C#']);
  const saved = buildPostMarkdown({ ...post, updatedDate });
  const header = parse(saved.split('---')[1]);
  assert.deepEqual(header.tags, ['原创', '读书']);
  assert.equal(header.extra.title, '内部标题');
  assert.equal(header.slugId, '001');
  assert.equal(header.pinned, true);
  assert.ok(saved.endsWith('\n\n    保留首行缩进\n![配图](./assets/a.webp)\n---\n末行  \n'));
});

test('编辑器只显示到分钟和三级分类，保存时保留原始精度、深层分类与独立的 slugId', () => {
  const post = parsePostMarkdown(
    [
      '---',
      'title: 初稿',
      'pubDate: 2025-03-04T11:19:28.123Z',
      'slugId: "stable-id"',
      'categories: [生活, 旅行, 亚洲, 日本]',
      '---',
      '正文',
    ].join('\n')
  );
  const saved = buildPostMarkdown({
    ...post,
    pubDate: '2025-03-04T11:19:00.000Z',
    slugId: 'folder-name',
    categories: ['生活', '旅行', '亚洲'],
    updatedDate,
  });
  const result = parsePostMarkdown(saved);
  assert.equal(result.pubDate, '2025-03-04T11:19:28.123Z');
  assert.equal(result.slugId, 'stable-id');
  assert.deepEqual(result.categories, ['生活', '旅行', '亚洲', '日本']);
});

test('无法确认草稿状态或解析头部时停止载入，不把残缺的元数据当作已发布正文', () => {
  assert.throws(() => parsePostMarkdown('---\ntitle: 草稿\ndraft: true\n正文'), /frontmatter/);
  assert.throws(() => parsePostMarkdown('---\ndraft: maybe\n---\n正文'), /draft/);
  assert.throws(() => parsePostMarkdown('---\ntitle: [\n---\n正文'), /frontmatter/);
  assert.equal(parsePostMarkdown('---\n\n普通分隔线').content, '---\n\n普通分隔线');
});

test('新文章的文本字段保持字符串类型，修改分类和清空可选字段均生效', () => {
  const post = parsePostMarkdown('    示例代码\n\n![说明](pic.jpg)\n');
  const created = buildPostMarkdown({
    ...post,
    title: '2026-08-18',
    slugId: '001',
    pubDate: '2026-08-18T01:02:00.000Z',
    updatedDate,
    categories: ['高数'],
    description: 'true',
    image: './assets/cover.webp',
    pinned: true,
  });
  const fields = parse(created.split('---')[1], { customTags: ['timestamp'] });
  assert.equal(fields.title, '2026-08-18');
  assert.equal(fields.slugId, '001');
  assert.equal(fields.description, 'true');
  assert.equal(fields.draft, false);
  assert.ok(fields.pubDate instanceof Date);
  assert.deepEqual(fields.categories, ['学习笔记', '数学', '高数']);
  const edited = buildPostMarkdown({
    ...parsePostMarkdown(created),
    updatedDate,
    categories: [],
    image: '',
    pinned: false,
  });
  const result = parsePostMarkdown(edited);
  assert.deepEqual(result.categories, []);
  assert.equal(result.image, '');
  assert.equal(result.pinned, false);
  assert.equal(result.content, '    示例代码\n\n![说明](pic.jpg)\n');
});
