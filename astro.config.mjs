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
import { copyFile, mkdir, readdir, readFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

/** @type {import('astro').AstroIntegration} */
const blogAssets = {
  name: 'blog-assets',
  hooks: {
    'astro:build:setup'({ target, updateConfig }) {
      if (target !== 'client') return;
      // 这些小模块在每个页面都被引用，合并后可避免连续的网络往返。
      function manualChunks(/** @type {string} */ id) {
        if (/\/src\/utils\/(back-to-top|copy|modal|page-lifecycle|post-toc|scroll|url-utils|viewport)\.ts$/.test(id)) {
          return 'blog-common';
        }
      }
      updateConfig({ build: { rollupOptions: { output: { manualChunks } } } });
    },
    async 'astro:build:done'({ dir }) {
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

// https://astro.build/config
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