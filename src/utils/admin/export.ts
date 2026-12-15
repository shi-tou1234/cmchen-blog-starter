/**
 * 后台导出：把仓库中的全部文章打包为 ZIP（CSV 元数据表或按语言分目录的 Markdown 原文件）。
 * 下载过程带超时与换页中止，任一文章读取失败时整体报错，不产出残缺压缩包。
 */
import {
  setMsg,
  getToken,
  getBranch,
  saveGitHubDraft,
  getFileMeta,
  listBlogMarkdownEntries,
  decodeFileContent,
  extractCategoriesFromMarkdown,
  sanitizeFileName,
  parsePostFrontmatter,
} from "./core";

/** 给异步任务加超时与页面级中止（lifetime）保护，超时或换页时以 reject 结束 */
async function withTimeout<T>(work: Promise<T>, ms: number, message: string, signal: AbortSignal): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        abort = () => reject(signal.reason);
        if (signal.aborted) return abort();
        signal.addEventListener("abort", abort, { once: true });
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    if (abort) signal.removeEventListener("abort", abort);
  }
}

/** CSV 字段转义：含逗号、引号或换行时用双引号包裹并转义内部引号 */
function escapeCsvField(value: string) {
  const str = String(value || "");
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

type ExportFormat = "csv" | "markdown";

/**
 * 执行一次导出：按需加载 CDN 上的 JSZip，6 并发拉取文章正文，更新进度条后生成并下载 ZIP。
 * csv：每篇一行元数据 + 汇总表；markdown：按中文/English 目录保存原文。
 */
async function exportPosts(format: ExportFormat, msgEl: HTMLElement | null, lifetime: AbortSignal) {
  const progressWrap = document.getElementById("export-progress-wrap");
  const progressBar = document.getElementById("export-progress-bar");
  const progressText = document.getElementById("export-progress-text");
  const token = getToken();
  const branch = getBranch();

  if (!token) {
    setMsg(msgEl, "请先填写 GitHub Token", true);
    return;
  }

  setMsg(msgEl, "正在加载 JSZip 库...");
  saveGitHubDraft();
  if (progressWrap) progressWrap.classList.remove("hidden");
  if (progressBar) progressBar.style.width = "0%";
  if (progressText) progressText.textContent = "0 / 0";

  // 类型声明见 src/types/jszip-cdn.d.ts
  const { default: JSZip } = await withTimeout(
    import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm').catch(() => {
      throw new Error("JSZip 库加载失败，请检查网络连接");
    }),
    15000,
    "JSZip 库加载超时，请重试",
    lifetime,
  );
  lifetime.throwIfAborted();

  setMsg(msgEl, "正在获取文章列表...");
  const entries = await withTimeout(listBlogMarkdownEntries(token, branch), 30000, "获取文章列表超时，请重试", lifetime);
  lifetime.throwIfAborted();
  if (entries.length === 0) throw new Error("没有找到可导出的文章");

  setMsg(msgEl, `正在获取 ${entries.length} 篇文章内容...`);
  if (progressText) progressText.textContent = `0 / ${entries.length}`;

  const total = entries.length;
  const posts: ((typeof entries)[number] & { markdown: string })[] = [];
  const failed: string[] = [];
  let nextIndex = 0;
  let completed = 0;
  const entryWorkers = Array.from({ length: Math.min(6, total) }, async () => {
    while (!lifetime.aborted && nextIndex < total) {
      const index = nextIndex++;
      const entry = entries[index];
      try {
        const meta = await withTimeout(getFileMeta(entry.path, token, branch), 15000, "获取文章正文超时", lifetime);
        if (lifetime.aborted) return;
        if (typeof meta?.content !== "string") throw new Error("文章正文不可用");
        posts[index] = { ...entry, markdown: decodeFileContent(meta.content) };
      } catch {
        if (lifetime.aborted) return;
        failed.push(entry.path);
      }
      completed++;
      if (progressBar) progressBar.style.width = `${Math.round((completed / total) * 100)}%`;
      if (progressText) progressText.textContent = `${completed} / ${total}`;
    }
  });
  await withTimeout(Promise.all(entryWorkers), 60000, "获取文章正文超时，请重试", lifetime);
  lifetime.throwIfAborted();
  if (failed.length) {
    throw new Error(`有 ${failed.length} 篇文章未能读取（如 ${failed[0]}），未生成不完整的压缩包，请重试`);
  }

  setMsg(msgEl, "正在生成压缩包...");
  const zip = new JSZip();

  if (format === "csv") {
    const csvRows: string[][] = [["title", "slug", "lang", "date", "description", "category"]];
    for (const post of posts) {
      const { frontmatter } = parsePostFrontmatter(post.markdown);
      const categories = extractCategoriesFromMarkdown(post.markdown);
      const row = [
        escapeCsvField(frontmatter.title || ""),
        post.slug,
        post.lang,
        frontmatter.pubDate || "",
        escapeCsvField(frontmatter.description || ""),
        escapeCsvField(categories.join(" / ")),
      ];
      csvRows.push(row);
      const langDir = post.lang === "zh-cn" ? "中文" : "English";
      const filePath = `${langDir}/${sanitizeFileName(post.slug)}.csv`;
      zip.file(filePath, `\uFEFF${row.join(",")}\n`);
    }
    const csvContent = csvRows.map((r) => r.join(",")).join("\n");
    zip.file("_全部元数据汇总.csv", `\uFEFF${csvContent}\n`);
  } else if (format === "markdown") {
    for (const post of posts) {
      const langDir = post.lang === "zh-cn" ? "中文" : "English";
      const filePath = `${langDir}/${sanitizeFileName(post.slug)}.md`;
      zip.file(filePath, post.markdown);
    }
  }

  const zipBlob = await withTimeout(zip.generateAsync({ type: "blob" }), 30000, "生成压缩包超时，请重试", lifetime);
  lifetime.throwIfAborted();
  downloadBlob(zipBlob as Blob, `blog-export-${Date.now()}.zip`);
  setMsg(msgEl, `导出成功：${posts.length} 篇文章已打包为 ZIP（按语言分目录，每篇独立文件）`);
}

/** 绑定导出按钮：同一时间只允许一个导出任务，离开页面时中止进行中的请求 */
export function initExportHandlers() {
  const csvButton = document.querySelector<HTMLButtonElement>("#export-csv-btn");
  const markdownButton = document.querySelector<HTMLButtonElement>("#export-markdown-btn");
  if (!csvButton || !markdownButton || csvButton.dataset.exportBound === "true") return;
  csvButton.dataset.exportBound = "true";
  const buttons = [csvButton, markdownButton];
  const msgEl = document.getElementById("export-msg");
  const progressWrap = document.getElementById("export-progress-wrap");
  let running = false;
  const runExport = async (format: ExportFormat) => {
    if (running) return;
    running = true;
    const lifetime = new AbortController();
    document.addEventListener("astro:before-swap", () => lifetime.abort(), { signal: lifetime.signal });
    for (const button of buttons) {
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
    }
    try {
      await exportPosts(format, msgEl, lifetime.signal);
    } catch (error) {
      if (!lifetime.signal.aborted) {
        setMsg(msgEl, `导出失败：${error instanceof Error ? error.message : String(error)}`, true);
      }
    } finally {
      lifetime.abort();
      running = false;
      progressWrap?.classList.add("hidden");
      for (const button of buttons) {
        button.disabled = false;
        button.removeAttribute("aria-busy");
      }
    }
  };

  csvButton.addEventListener("click", () => void runExport("csv"));
  markdownButton.addEventListener("click", () => void runExport("markdown"));
}
