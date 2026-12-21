// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from "@tailwindcss/vite";
import icon from 'astro-icon';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkDirective from 'remark-directive';
import rehypeComponents from "rehype-components";

import { AdmonitionComponent } from "./src/plugins/rehype-component-admonition.mjs";
import { parseDirectiveNode } from "./src/plugins/remark-directive-rehype.mjs";
import { MusicCardComponent } from "./src/plugins/rehype-component-music-card.mjs";
import { GithubCardComponent } from './src/plugins/rehype-component-github-card.mjs';
import { QuoteComponent } from "./src/plugins/rehype-component-quote.mjs"
import { DerivationComponent } from './src/plugins/rehype-component-derivation.mjs';
import { customFigurePlugin } from "./src/plugins/rehype-figure-plugin.mjs";
import { remarkCombined } from './src/plugins/remark-combined.mjs';
import { remarkTypst } from './src/plugins/remark-typst.mjs';
import { remarkAutoMath } from './src/plugins/remark-auto-math.mjs';
import { remarkNormalizeLinks } from './src/plugins/remark-normalize-links.mjs';
import { rehypeKatexPaths } from './src/plugins/rehype-katex-paths.mjs';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

// 首页内联 CSS。其它页面用相同的资源路径作 Astro 持久化键，直达时仍加载外链。
async function inlineHomeStyles(/** @type {URL} */ dir, /** @type {Map<string, URL[]>} */ assets) {
  const file = new URL('index.html', dir);
  const html = await readFile(file, 'utf8');
  const head = html.slice(0, html.indexOf('</head>'));
  let updated = head;
  const shared = new Map();
  for (const [tag, href, name] of head.matchAll(/<link rel="stylesheet" href="(\/[\w/-]*_astro\/([\w.-]+\.css))">/g)) {
    const css = await readFile(new URL('_astro/' + name, dir), 'utf8');
    // 相对引用依赖外部 CSS 的目录，不能直接搬进文档。
    if (/<\/style|@import|url\(\s*["']?(?!["']|\/|data:|https?:)/i.test(css)) continue;
    const key = `data-astro-transition-persist="${href}"`;
    updated = updated.replace(tag, () => `<style ${key}>${css}</style>`);
    shared.set(tag, `${tag.slice(0, -1)} ${key}>`);
  }
  if (!shared.size) return;
  await writeFile(file, updated + html.slice(head.length));
  for (const page of [...assets.values()].flat()) {
    if (page.href === file.href || !page.pathname.endsWith('.html')) continue;
    const source = await readFile(page, 'utf8');
    const next = source.replace(/^[\s\S]*?<\/head>/, head =>
      head.replace(/<link rel="stylesheet" href="[^"]+">/g, tag => shared.get(tag) ?? tag));
    if (next !== source) await writeFile(page, next);
  }
}

/** @type {import('astro').AstroIntegration} */
const blogAssets = {
  name: 'blog-assets',
  hooks: {
    'astro:build:setup'({ target, updateConfig, pages }) {
      if (target !== 'client') return;
      // 服务端构建已经产出各路由的 CSS。仅记录外链，内联样式跟随 HTML。
      const routeStyles = Object.fromEntries([...pages.values()].map(({ route, styles }) => [
        route.route,
        styles.flatMap(({ sheet }) => sheet.type === 'external' ? [sheet.src] : []),
      ]));
      // 把共享依赖放入每页都有的入口，HTML 解析时即可发起请求。
      function manualChunks(/** @type {string} */ id) {
        if (/\/astro\/dist\/(transitions|prefetch)\//.test(id) || id.includes('/astro/components/ClientRouter.astro?')) {
          return 'blog-router';
        }
        if (id.includes('/src/components/Header.astro?astro&type=script') ||
            /\/src\/utils\/(back-to-top|copy|modal|page-lifecycle|post-toc|scroll|url-utils|viewport)\.ts$/.test(id)) {
          return 'blog-common';
        }
      }
      updateConfig({
        define: { __BLOG_ROUTE_STYLES__: JSON.stringify(routeStyles) },
        build: { rollupOptions: { output: { manualChunks } } },
      });
    },
    async 'astro:build:done'({ dir, assets }) {
      await inlineHomeStyles(dir, assets);
      const covers = new URL('covers/', dir);
      const cards = new URL('cards/', covers);
      const cache = 'node_modules/.astro/card-covers';
      await Promise.all([cards, cache].map(path => mkdir(path, { recursive: true })));
      const files = (await readdir(covers)).filter(name => /^[a-f0-9]{20}\.webp$/.test(name));
      // 仅为封面池的 1200×630 照片生成候选图，手绘图和正文图片保持原样。
      for (const name of files) {
        const source = await readFile(new URL(name, covers));
        // 文件名来自文章目录，换图时可能不变。用原图内容和编码参数判定缓存。
        const quality = 78;
        const key = createHash('sha256').update(source).digest('hex');
        await Promise.all([610, 768].map(async width => {
          const cached = `${cache}/${key}-${width}-${quality}-${sharp.versions.sharp}.webp`;
          const output = new URL(`${width}-${name}`, cards);
          try {
            await copyFile(cached, output);
          } catch (error) {
            if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
            await sharp(source).resize({ width, withoutEnlargement: true })
              .webp({ quality }).toFile(fileURLToPath(output));
            await copyFile(output, cached + ".tmp");
            await rename(cached + ".tmp", cached);
          }
        }));
      }
    },
  },
};

export default defineConfig({
  site: 'https://shi-tou1234.github.io',
  base: '/cmchen-blog-starter/',
  image: {
    service: {
      entrypoint: 'astro/assets/services/sharp'
    }
  },
  integrations: [blogAssets, icon({
    include: {
      "fa6-brands": ["creative-commons", "github"],
      "fa6-solid": ["align-justify", "arrow-left", "arrow-right", "arrow-up", "box-open", "calculator", "circle", "circle-question", "envelope", "file-lines", "globe", "link", "magnifying-glass", "rss", "table", "text-height"],
      "material-symbols": ["dark-mode-outline-rounded", "radio-button-partial-outline", "wb-sunny-outline-rounded"],
      "simple-icons": ["astro", "github", "gitee", "tailwindcss"]
    }
  })],
  markdown: {
    shikiConfig: {
      theme: 'one-dark-pro', // code theme
      wrap: false
    },
    remarkPlugins: [
      remarkMath,
      remarkNormalizeLinks,
      remarkAutoMath,
      remarkDirective,
      remarkTypst,
      parseDirectiveNode,
      remarkCombined
    ],
    rehypePlugins: [
      [rehypeKatex, {
        // Keep rendering Chinese text in formulas as KaTeX text, and warn on other non-strict input.
        strict: (code, _message, token) =>
          code === 'unicodeTextInMathMode' && /^[\p{Script=Han}\u3000-\u303f\uff00-\uffef]$/u.test(token?.text ?? '')
            ? 'ignore'
            : 'warn',
      }],
      rehypeKatexPaths,
      [customFigurePlugin, { loading: 'lazy', decoding: 'async' }],
      [
        rehypeComponents,
        {
          components: {
            github: GithubCardComponent,
            music: MusicCardComponent,
            quote: QuoteComponent,
            derivation: DerivationComponent,
            note: (x, y) => AdmonitionComponent(x, y, "note"),
            tip: (x, y) => AdmonitionComponent(x, y, "tip"),
            important: (x, y) => AdmonitionComponent(x, y, "important"),
            caution: (x, y) => AdmonitionComponent(x, y, "caution"),
            warning: (x, y) => AdmonitionComponent(x, y, "warning"),
          },
        },
      ],
    ]
  },
  vite: {
    plugins: [tailwindcss()]
  }
});
