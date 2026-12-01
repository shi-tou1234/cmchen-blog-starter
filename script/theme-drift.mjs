#!/usr/bin/env node
// 主题漂移审阅器
//
// 正式博客（cmchen-blog）与初始化模板（cmchen-blog-starter）共用一套主题，
// 但两个仓库会各自往前跑。本工具只做一件事：把 src/ 下的差异摊开，
// 分清「主题代码漂移」与「内容/配置差异」，并标出每一处的真实增删。
//
// 只读，不改任何文件，不写入仓库。
//
//   node script/theme-drift.mjs
//   node script/theme-drift.mjs --verbose        内容差异逐条列出
//   node script/theme-drift.mjs --json           机器可读
//   node script/theme-drift.mjs --blog=../_other 指定正式博客路径

import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const CURRENT_ROOT = resolve(HERE, '..');

const argv = process.argv.slice(2);
const has = (name) => argv.includes(name);
const opt = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(name + '='));
  return hit ? hit.slice(name.length + 1) : fallback;
};

const runningInStarter = /(?:^|-)starter$/i.test(basename(CURRENT_ROOT));
const sibling = (names) => names.find((name) => existsSync(resolve(CURRENT_ROOT, name, 'src'))) ?? names[0];
const BLOG_ROOT = resolve(CURRENT_ROOT, opt('--blog', runningInStarter ? sibling(['../博客站点', '../cmchen-blog']) : '.'));
const STARTER_ROOT = resolve(CURRENT_ROOT, opt('--starter', runningInStarter ? '.' : sibling(['../blog-starter', '../cmchen-blog-starter'])));

// 构建产物、依赖与编辑器状态不参与比对
const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', '.astro', 'release',
  '.workbuddy', '.zcode', '.mimosa', '.trae', '.cache',
]);

// 站点自身的内容与配置：模板本就该和正式站不同，不算漂移
const CONTENT_PREFIXES = [
  'src/content/',
  'src/data/',
  'src/config.ts',
  'src/i18n/language/',
];

// 差异里出现这些字样，说明这一处是「去个人化」而非「功能更新」
const PERSONAL_RE = /cmchen|shi-tou1234|@qq\.com|@gmail\.com|github\.com\/shi-tou/i;

function walk(root, rel = '') {
  const out = [];
  let entries;
  try {
    entries = readdirSync(join(root, rel), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const r = rel ? join(rel, e.name) : e.name;
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      out.push(...walk(root, r));
    } else if (e.isFile()) {
      out.push(r);
    }
  }
  return out;
}

// 取差异行本身。判断「这处差异是不是去个人化」要看改动的行，而不是整个文件。
function diffLines(a, b) {
  const r = spawnSync(
    'git',
    ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--ignore-cr-at-eol', '--no-color', '-U0', a, b],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  if (r.error || (r.status !== 0 && r.status !== 1)) throw new Error(r.stderr || r.error?.message || 'git diff failed');
  const plus = [];
  const minus = [];
  for (const line of (r.stdout || '').split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('@@')) continue;
    if (line.startsWith('+')) plus.push(line.slice(1));
    else if (line.startsWith('-')) minus.push(line.slice(1));
  }
  return { plus, minus };
}

// 用 git 的 diff 引擎取真实增删行数：比逐行计数更准，且能正确识别移动与重排
function diffStat(a, b) {
  const r = spawnSync(
    'git',
    ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--numstat', '--ignore-cr-at-eol', '--no-color', a, b],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  if (r.error || (r.status !== 0 && r.status !== 1)) throw new Error(r.stderr || r.error?.message || 'git diff failed');
  const out = (r.stdout || '').trim();
  if (!out) return { added: 0, deleted: 0, binary: false, empty: true };
  const first = out.split('\n')[0].split('\t');
  if (first[0] === '-' || first[1] === '-') {
    return { added: 0, deleted: 0, binary: true };
  }
  return { added: Number(first[0]) || 0, deleted: Number(first[1]) || 0, binary: false };
}

// git diff A B 的 numstat：added 是 B 比 A 多的行，deleted 是 A 比 B 多的行。
// 增删悬殊（差距 >20 行且相差 5 倍以上）说明是一侧净增，否则两边各改各的。
function direction(added, deleted) {
  if (added > 0 && deleted === 0) return 'starter-ahead';
  if (deleted > 0 && added === 0) return 'blog-ahead';
  const gap = Math.abs(added - deleted);
  const ratio = Math.max(added, deleted) / Math.max(1, Math.min(added, deleted));
  if (gap > 20 && ratio >= 5) return added > deleted ? 'starter-ahead' : 'blog-ahead';
  return 'both';
}

function isContent(rel) {
  const p = rel.split('\\').join('/');
  return CONTENT_PREFIXES.some((pre) => p.startsWith(pre));
}

function readText(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function main() {
  const blogSrc = join(BLOG_ROOT, 'src');
  if (!existsSync(blogSrc) || !existsSync(join(STARTER_ROOT, 'src')) || BLOG_ROOT === STARTER_ROOT) {
    console.error(`需指定两份不同的源码目录：${BLOG_ROOT}；${STARTER_ROOT}`);
    console.error('用 --blog=<路径> 和 --starter=<路径> 指定两个检出。');
    process.exit(1);
  }

  const blogFiles = new Set(walk(blogSrc));
  const starterFiles = new Set(walk(join(STARTER_ROOT, 'src')));
  const all = [...new Set([...blogFiles, ...starterFiles])].sort();

  const theme = [];
  const content = [];

  for (const rel of all) {
    const inBlog = blogFiles.has(rel);
    const inStarter = starterFiles.has(rel);
    const key = 'src/' + rel.split('\\').join('/');
    const ext = extname(rel).toLowerCase();
    const isBinary = !['.astro', '.ts', '.js', '.mjs', '.cjs', '.css', '.md', '.json', '.yml', '.yaml', '.txt'].includes(ext);

    if (!inBlog || !inStarter) {
      const only = inBlog ? join(blogSrc, rel) : join(STARTER_ROOT, 'src', rel);
      let lineCount = 0;
      if (!isBinary) {
        const text = readText(only);
        if (text) lineCount = text.replace(/\r\n?/g, '\n').split('\n').length;
      }
      const rec = {
        file: key,
        state: inBlog ? 'only-blog' : 'only-starter',
        added: inStarter ? lineCount : 0,
        deleted: inBlog ? lineCount : 0,
        binary: isBinary,
        personal: false,
      };
      (isContent(key) ? content : theme).push(rec);
      continue;
    }

    const stat = diffStat(join(blogSrc, rel), join(STARTER_ROOT, 'src', rel));
    if (stat.empty) continue;
    if (stat.binary) {
      const rec = { file: key, state: 'both', added: 0, deleted: 0, binary: true, personal: false };
      (isContent(key) ? content : theme).push(rec);
      continue;
    }
    if (stat.added === 0 && stat.deleted === 0) continue;

    const rec = {
      file: key,
      state: direction(stat.added, stat.deleted),
      added: stat.added,
      deleted: stat.deleted,
      binary: false,
      personal: false,
    };

    if (stat.added + stat.deleted > 0 && stat.added + stat.deleted <= 4000) {
      const d = diffLines(join(blogSrc, rel), join(STARTER_ROOT, 'src', rel));
      rec.personal = [...d.plus, ...d.minus].some((l) => PERSONAL_RE.test(l));
      if (has('--verbose')) rec.sample = [...d.minus.slice(0, 2), ...d.plus.slice(0, 2)];
    }

    (isContent(key) ? content : theme).push(rec);
  }

  const size = (r) => (r.binary ? 0 : r.added + r.deleted);
  theme.sort((x, y) => size(y) - size(x));
  content.sort((x, y) => size(y) - size(x));

  if (has('--json')) {
    console.log(JSON.stringify({
      blogRoot: BLOG_ROOT,
      starterRoot: STARTER_ROOT,
      theme,
      content,
      summary: {
        themeDrift: theme.length,
        contentDiff: content.length,
        personalInvolved: theme.filter((r) => r.personal).length,
        bothSides: theme.filter((r) => r.state === 'both').length,
        blogOnly: theme.filter((r) => r.state === 'only-blog').length,
        starterOnly: theme.filter((r) => r.state === 'only-starter').length,
      },
    }, null, 2));
    return;
  }

  const LABEL = {
    'blog-ahead': '博客多',
    'starter-ahead': '模板多',
    both: '两边都改',
    'only-blog': '仅博客有',
    'only-starter': '仅模板有',
  };

  const width = (s) => [...String(s)].reduce((a, ch) => a + (ch.charCodeAt(0) > 255 ? 2 : 1), 0);
  const pad = (s, n) => String(s) + ' '.repeat(Math.max(0, n - width(s)));

  console.log('');
  console.log('主题漂移审阅');
  console.log(`  正式博客  ${BLOG_ROOT}`);
  console.log(`  模板      ${STARTER_ROOT}`);
  console.log('');

  console.log(`【主题代码】${theme.length} 处差异`);
  if (theme.length) {
    console.log('  ' + pad('+新增', 8) + pad('-删除', 8) + pad('方向', 12) + pad('个人化', 8) + '文件');
    for (const r of theme) {
      if (r.binary) {
        console.log('  ' + pad('二进制', 8) + pad('二进制', 8) + pad(LABEL[r.state], 12) + pad('?', 8) + r.file);
        continue;
      }
      console.log(
        '  ' + pad(r.added, 8) + pad(r.deleted, 8) +
        pad(LABEL[r.state], 12) + pad(r.personal ? '是' : '-', 8) + r.file,
      );
    }
  }
  console.log('');

  const contentHeads = content.filter((r) => !r.file.startsWith('src/content/blog/'));
  const blogPosts = content.filter((r) => r.file.startsWith('src/content/blog/'));

  console.log(`【内容与配置】${content.length} 处不同（模板本就该与正式站不同，不算漂移）`);
  for (const r of contentHeads) {
    console.log('  ' + pad(r.binary ? '二进制' : `+${r.added}/-${r.deleted}`, 14) + pad(LABEL[r.state], 12) + r.file);
  }
  if (blogPosts.length) {
    console.log(`  另有文章目录 ${blogPosts.length} 处差异（博客 ${blogPosts.filter((r) => r.state === 'only-blog').length} 篇独有，模板 ${blogPosts.filter((r) => r.state === 'only-starter').length} 篇独有）`);
    if (has('--verbose')) {
      for (const r of blogPosts) console.log('    ' + pad(LABEL[r.state], 12) + r.file);
    } else {
      console.log('    用 --verbose 逐条查看');
    }
  }
  console.log('');

  const personal = theme.filter((r) => r.personal);
  const both = theme.filter((r) => r.state === 'both');

  console.log('摘要');
  console.log(`  主题代码漂移 ${theme.length} 处：博客多 ${theme.filter((r) => r.state === 'blog-ahead').length}，模板多 ${theme.filter((r) => r.state === 'starter-ahead').length}，两边都改 ${both.length}，仅一侧有 ${theme.filter((r) => r.state.startsWith('only')).length}`);
  console.log(`  ${personal.length} 处涉及个人信息，整目录覆盖会把去个人化的改动带回来`);
  if (both.length) {
    console.log(`  ${both.length} 处两侧都改过，只能逐个合并，不能批量覆盖`);
  }
  console.log('');
}

main();
