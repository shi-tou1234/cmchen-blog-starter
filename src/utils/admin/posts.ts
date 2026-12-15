/**
 * 后台「文章管理」主模块：
 * - 文章列表加载/选择、分类选项加载与主/子/三级分类联动
 * - 编辑器载入、保存与发布（保存前比对远端 SHA 防覆盖）、PDF/图片上传、Markdown 片段插入
 * - 本地草稿：按「分支 + 文章/新建 + 语言」分作用域保存恢复点，带自动保存、覆盖前备份与恢复
 * - 实时预览 iframe 的 postMessage 同步、本地 .md 导入、删除前扫描与确认
 * 所有交互入口由 initPostHandlers() 统一绑定。
 */
import {
  setMsg,
  getToken,
  getBranch,
  saveGitHubDraft,
  getFileMeta,
  adminService,
  listBlogMarkdownEntries,
  uploadBlogAssetFile,
  renderPdfPagesToImages,
  savePreviewDraft,
  applyPreviewResult,
  consumePreviewResultKey,
  getPreviewPageUrl,
  categoryOptionMeta,
  setCategoryOptionMeta,
  decodeFileContent,
  getNowDateTimeLocal,
  normalizeSlug,
  toIsoDateTime,
  buildPostMarkdown,
  getPrimaryCategoryFromItems,
  normalizeCategoryItems,
  extractCategoriesFromMarkdown,
  parsePostFrontmatter,
} from "./core";
import {
  CATEGORY_OPTIONS_LIMIT,
  CATEGORY_CACHE_KEY,
  CATEGORY_CACHE_TTL,
  REPO_OWNER,
  REPO_NAME,
  POST_DRAFT_STORE_KEY,
} from "./constants";
import { createModalController, type ModalController } from "../modal";
import { baseUrl } from "@utils/url-utils";

// 旧版单键草稿的迁移源：读到后并入新的按作用域草稿仓库
const LEGACY_POST_DRAFT_KEY = "cmchen_admin_post_draft";

// ===== Post list item 渲染（替代原 <option>） =====

interface PostListItemMeta {
  title?: string;
  pubDate?: string;
  pinned?: boolean;
  category?: string;
}

function renderPostListItem(entry: { path: string; slug: string; lang: string }, meta?: PostListItemMeta) {
  const item = document.createElement("div");
  item.className = "post-list-item";
  item.dataset.path = entry.path;
  item.setAttribute("role", "option");
  item.tabIndex = 0;

  const titleRow = document.createElement("div");
  titleRow.className = "post-list-item-title";

  if (meta?.pinned) {
    const pin = document.createElement("span");
    pin.className = "post-list-item-pin";
    pin.textContent = "📌";
    pin.title = "已置顶";
    titleRow.appendChild(pin);
  }

  const titleText = document.createElement("span");
  titleText.textContent = meta?.title || entry.slug;
  titleText.title = entry.path;
  titleRow.appendChild(titleText);

  const metaRow = document.createElement("div");
  metaRow.className = "post-list-item-meta";

  const langTag = document.createElement("span");
  langTag.textContent = entry.lang;
  metaRow.appendChild(langTag);

  if (meta?.pubDate) {
    const dateTag = document.createElement("span");
    dateTag.textContent = String(meta.pubDate).slice(0, 10);
    metaRow.appendChild(dateTag);
  }

  if (meta?.category) {
    const catTag = document.createElement("span");
    catTag.textContent = meta.category;
    metaRow.appendChild(catTag);
  }

  item.appendChild(titleRow);
  item.appendChild(metaRow);
  return item;
}

function updatePostListItem(path: string, meta: PostListItemMeta) {
  const container = (document.getElementById("post-select") as HTMLElement | null);
  if (!container) return;
  const item = container.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`);
  if (!item) return;
  const newItem = renderPostListItem(
    { path, slug: item.dataset.slug || "", lang: item.dataset.lang || "" },
    meta
  );
  // 保留 dataset
  newItem.dataset.slug = item.dataset.slug || "";
  newItem.dataset.lang = item.dataset.lang || "";
  // 保留选中状态
  if (item.classList.contains("is-selected")) newItem.classList.add("is-selected");
  item.replaceWith(newItem);
}

function setSelectedPostPath(path: string) {
  const container = (document.getElementById("post-select") as HTMLElement | null);
  if (!container) return;
  container.querySelectorAll<HTMLElement>(".post-list-item").forEach((el) => {
    el.classList.toggle("is-selected", el.dataset.path === path);
  });
}

/** 当前选中的文章路径（空字符串表示正在新建） */
function getSelectedPostPath(): string {
  const container = (document.getElementById("post-select") as HTMLElement | null);
  return container?.querySelector<HTMLElement>(".post-list-item.is-selected")?.dataset.path || "";
}

// ===== 本地草稿：按「新建草稿 / 文章 + 语言」分别保存恢复点 =====

type PostDraft = ReturnType<typeof collectPostDraft>;

interface DraftStore {
  activeScope: string;
  drafts: Record<string, PostDraft>;
  backups: Record<string, PostDraft[]>;
}

function collectPostDraft() {
  const get = (id: string) => (document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null)?.value || "";
  const pinnedEl = (document.getElementById("post-pinned") as HTMLInputElement | null) as HTMLInputElement | null;
  const revision = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return {
    title: get("post-title"),
    slug: get("post-slug"),
    lang: get("post-lang"),
    date: get("post-date"),
    desc: get("post-desc"),
    cover: get("post-cover"),
    category: get("post-category"),
    subcategory: get("post-subcategory"),
    subcategory2: get("post-subcategory2"),
    content: get("post-content"),
    pinned: pinnedEl?.checked || false,
    updatedAt: Date.now(),
    revision,
    baseSha: activePostVersion?.sha || VERSION_UNKNOWN,
  };
}

type AutosaveStatus = "idle" | "saving" | "saved" | "error";

function setAutosaveStatus(status: AutosaveStatus) {
  const statusEl = document.getElementById("post-autosave-status");
  const retryBtn = document.getElementById("post-autosave-retry");
  if (retryBtn instanceof HTMLButtonElement) retryBtn.hidden = status !== "error";
  if (!statusEl) return;
  statusEl.dataset.status = status;
  const time = new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  statusEl.textContent =
    status === "saving" ? "正在保存…" :
    status === "saved" ? `已保存到此设备 ${time}` :
    status === "error" ? "保存失败 · 请重试" : "";
}

/** 单篇文章草稿的作用域键：分支 + 文章路径 */
function getPostDraftScope(path: string, branch: string): string {
  return `post:${(branch || "main").trim()}:${path}`;
}

/** 当前编辑器对应的草稿作用域：已选文章按文章路径，否则按「新建：分支:语言」；同一路径在不同分支的草稿互相隔离 */
function getDraftScope(branch?: string): string {
  const selected = getSelectedPostPath();
  // 草稿按分支隔离：同一路径在不同分支可能是两篇完全不同的文章
  const branchKey = ((branch ?? getBranch()) || "main").trim();
  if (selected) return getPostDraftScope(selected, branchKey);
  const lang = ((document.getElementById("post-lang") as HTMLSelectElement | null)?.value || "zh-cn").trim();
  return `new:${branchKey}:${lang}`;
}

// 当前编辑器内容实际属于哪个恢复点。切分支或异步载入时不能靠 DOM 临时推断。
let activeDraftScope = "";
let editorEpoch = 0;
let lastEditorDraftRevision = "";
let editorLoadId = 0;
let postListId = 0;
let activePostVersion: { path: string; branch: string; sha?: string } | null = null;

// A restored draft must carry the SHA it was based on, not the latest remote SHA.
const VERSION_UNKNOWN = "";

/** 读取本地草稿仓库（含旧版单键草稿迁移、损坏数据备份）；任何异常都降级为空仓库，不中断后台操作 */
function readDraftStore(): DraftStore {
  const empty: DraftStore = { activeScope: "", drafts: {}, backups: {} };
  try {
    const raw = localStorage.getItem(POST_DRAFT_STORE_KEY);
    let parsed: Partial<DraftStore> | null = null;
    try {
      parsed = raw ? JSON.parse(raw) : null;
    } catch {
      // 存坏了也不能把原文丢掉，留一份证据供排查
      if (raw) {
        try { localStorage.setItem(`${POST_DRAFT_STORE_KEY}_corrupt_${Date.now()}`, raw); } catch { /* 存储不可用 */ }
      }
    }
    const store: DraftStore = {
      activeScope: typeof parsed?.activeScope === "string" ? parsed.activeScope : "",
      drafts: parsed?.drafts && typeof parsed.drafts === "object" ? parsed.drafts : {},
      backups: parsed?.backups && typeof parsed.backups === "object" ? parsed.backups : {},
    };
    const retainBackups = (scope: string, drafts: PostDraft[]) => {
      const backups = store.backups[scope] ?? [];
      const seen = new Set(backups.map((item) => JSON.stringify(item)));
      for (const draft of drafts) {
        const key = JSON.stringify(draft);
        if (seen.has(key)) continue;
        seen.add(key);
        backups.push(draft);
      }
      store.backups[scope] = backups;
    };

    const branch = (getBranch() || "main").trim();
    const legacyRaw = localStorage.getItem(LEGACY_POST_DRAFT_KEY);
    if (legacyRaw) {
      try {
        const legacy = JSON.parse(legacyRaw) as PostDraft;
        if (typeof legacy?.content !== "string") throw new Error("草稿格式无效");
        const scope = `new:${branch}:${legacy.lang || "zh-cn"}`;
        const current = store.drafts[scope];
        if (!current) store.drafts[scope] = legacy;
        else if (JSON.stringify(current) !== JSON.stringify(legacy)) retainBackups(scope, [legacy]);
        // 持久化成功后才能清理旧键，避免迁移中断后失去草稿。
        localStorage.setItem(POST_DRAFT_STORE_KEY, JSON.stringify(store));
        localStorage.removeItem(LEGACY_POST_DRAFT_KEY);
      } catch { /* 旧稿无效或存储失败时保留原键 */ }
    }

    const nextScope = (scope: string) => {
      if (/^new:(zh-cn|en)$/.test(scope)) return `new:${branch}:${scope.slice(4)}`;
      if (scope.startsWith("post:src/content/blog/")) return `post:${branch}:${scope.slice(5)}`;
      return null;
    };
    let migrated = false;
    for (const [scope, draft] of Object.entries(store.drafts)) {
      const target = nextScope(scope);
      if (!target) continue;
      const current = store.drafts[target];
      if (!current) store.drafts[target] = draft;
      else if (JSON.stringify(current) !== JSON.stringify(draft)) retainBackups(target, [draft]);
      delete store.drafts[scope];
      migrated = true;
    }
    for (const [scope, backups] of Object.entries(store.backups)) {
      const target = nextScope(scope);
      if (!target) continue;
      retainBackups(target, backups);
      delete store.backups[scope];
      migrated = true;
    }
    const activeTarget = nextScope(store.activeScope);
    if (activeTarget) {
      store.activeScope = activeTarget;
      migrated = true;
    }
    if (migrated) localStorage.setItem(POST_DRAFT_STORE_KEY, JSON.stringify(store));
    return store;
  } catch {
    return empty;
  }
}

function writeDraftStore(store: DraftStore, silent = false): boolean {
  try {
    localStorage.setItem(POST_DRAFT_STORE_KEY, JSON.stringify(store));
    if (!silent) setAutosaveStatus("saved");
    return true;
  } catch (err) {
    console.warn("[admin] 草稿保存失败:", err);
    setAutosaveStatus("error");
    return false;
  }
}

/** 把草稿恢复到编辑器表单（标题、slug、语言、日期、描述、封面、分类、正文、置顶） */
function applyDraft(draft: PostDraft) {
  const setVal = (id: string, val: string) => {
    const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
    if (el && typeof val === "string") el.value = val;
  };
  setVal("post-title", draft.title || "");
  setVal("post-slug", draft.slug || "");
  setVal("post-lang", draft.lang || "zh-cn");
  setVal("post-date", draft.date || "");
  setVal("post-desc", draft.desc || "");
  setVal("post-cover", draft.cover || "");
  setVal("post-category", draft.category || "");
  setVal("post-subcategory", draft.subcategory || "");
  setVal("post-subcategory2", draft.subcategory2 || "");
  setVal("post-content", draft.content || "");
  const pinnedEl = document.getElementById("post-pinned");
  if (pinnedEl instanceof HTMLInputElement) pinnedEl.checked = !!draft.pinned;
  syncSubcategoryOptions?.();
}

/** 把编辑器当前内容保存到指定/当前作用域的草稿恢复点 */
function savePostDraftLocally(scope?: string): boolean {
  const store = readDraftStore();
  const key = scope || activeDraftScope || store.activeScope || getDraftScope();
  activeDraftScope = key;
  store.activeScope = key;
  const draft = collectPostDraft();
  store.drafts[key] = draft;
  const saved = writeDraftStore(store);
  if (saved) lastEditorDraftRevision = draft.revision;
  return saved;
}

function setActiveDraftScope(scope: string) {
  activeDraftScope = scope;
  const store = readDraftStore();
  store.activeScope = scope;
  writeDraftStore(store, true);
}

/** 恢复指定/当前作用域的草稿到编辑器；若它对应正在编辑的文章，同时把基准 SHA 回退为草稿记录的值 */
function loadPostDraftLocally(scope?: string): boolean {
  const store = readDraftStore();
  const key = scope || activeDraftScope || getDraftScope();
  const draft = store.drafts[key];
  if (!draft) return false;
  applyDraft(draft);
  if (activePostVersion && key === getPostDraftScope(activePostVersion.path, activePostVersion.branch)) {
    activePostVersion.sha = draft.baseSha || undefined;
  }
  activeDraftScope = key;
  store.activeScope = key;
  writeDraftStore(store);
  return true;
}

/** 覆盖式操作（导入、回填）前先把当前内容留成恢复点 */
function backupDraftForOverwrite(scope: string) {
  const store = readDraftStore();
  const current = collectPostDraft();
  store.backups[scope] = [current, ...(store.backups[scope] || [])].slice(0, 3);
  if (!writeDraftStore(store)) throw new Error("恢复点保存失败，未覆盖当前草稿");
  const btn = document.getElementById("restore-draft-backup-btn");
  if (btn instanceof HTMLElement) btn.hidden = false;
}

function restoreDraftBackup() {
  const store = readDraftStore();
  const scope = activeDraftScope || store.activeScope || getDraftScope();
  const backup = store.backups[scope]?.[0];
  if (!backup) return false;
  store.backups[scope] = store.backups[scope].slice(1);
  store.drafts[scope] = backup;
  if (!writeDraftStore(store)) return false;
  applyDraft(backup);
  pendingEditorDraft = false;
  autoSaveDebounced.cancel();
  editorEpoch += 1;
  if (activePostVersion) activePostVersion.sha = backup.baseSha || undefined;
  const btn = document.getElementById("restore-draft-backup-btn");
  if (btn instanceof HTMLElement) btn.hidden = store.backups[scope]?.length ? false : true;
  pushContentToPreview();
  return true;
}

// ===== 实时预览 iframe postMessage =====

function getAdminPageTheme() {
  const rootTheme = document.documentElement.getAttribute("data-theme");
  if (rootTheme === "dark") return "dark";
  if (rootTheme === "light") return "light";
  if (window.matchMedia("(prefers-color-scheme: dark)").matches) return "dark";
  return "light";
}

/** 把当前正文、资源前缀与主题推送给预览 iframe（同源限定，仅 admin-preview-update 消息） */
function pushContentToPreview() {
  const iframe = document.querySelector<HTMLIFrameElement>("#post-preview-iframe");
  if (!iframe?.contentWindow) return;
  const content = document.querySelector<HTMLTextAreaElement>("#post-content")?.value ?? "";
  iframe.contentWindow.postMessage(
    { type: "admin-preview-update", content, assetBase: getPreviewAssetBase(), theme: getAdminPageTheme() },
    window.location.origin
  );
}

function getPreviewAssetBase(): string {
  const slug = document.querySelector<HTMLInputElement>("#post-slug")?.value.trim();
  if (!slug) return "";
  const branch = getBranch();
  return `https://cdn.jsdelivr.net/gh/${encodeURIComponent(REPO_OWNER)}/${encodeURIComponent(REPO_NAME)}@${encodeURIComponent(branch)}/src/content/blog/${encodeURIComponent(slug)}/`;
}

// debounce 工具：flush 用于切页签、跳出预览、离开页面时立即落盘
function debounce<T extends (...args: any[]) => void>(fn: T, wait: number) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastArgs: any[] = [];
  const wrapped = (...args: any[]) => {
    lastArgs = args;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...lastArgs);
    }, wait);
  };
  wrapped.flush = () => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
    fn(...lastArgs);
  };
  wrapped.cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  wrapped.isPending = () => timer !== null;
  return wrapped;
}

const pushPreviewDebounced = debounce(pushContentToPreview, 300);
let pendingEditorDraft = false;
function savePendingEditorDraft() {
  if (!pendingEditorDraft) return;
  if (!savePostDraftLocally()) throw new Error("当前草稿无法落盘，请先重试保存或复制正文");
  pendingEditorDraft = false;
  autoSaveTimer.cancel();
}
const autoSaveTimer = debounce(() => {
  try { savePendingEditorDraft(); } catch { /* 状态已由草稿保存更新；不丢待保存标记 */ }
}, 1000);
const autoSaveDebounced = Object.assign(
  () => {
    pendingEditorDraft = true;
    setAutosaveStatus("saving");
    autoSaveTimer();
  },
  {
    flush: () => autoSaveTimer.flush(),
    cancel: () => autoSaveTimer.cancel(),
    isPending: () => autoSaveTimer.isPending(),
  },
);

/** 提交类操作统一防连点：按钮禁用 + aria-busy，结束后一定恢复 */
async function runExclusive(button: HTMLElement | null, task: () => Promise<void>): Promise<void> {
  if (button instanceof HTMLButtonElement) {
    if (button.disabled) return;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
  }
  try {
    await task();
  } finally {
    if (button instanceof HTMLButtonElement) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }
}

// 在正文 textarea 光标处插入（有选中则替换选中），无有效光标时回退到结尾。
// 插入后把光标放到片段末尾并聚焦，方便继续录入。
function insertSnippetAtCaret(textarea: HTMLTextAreaElement, insertion: string) {
  const start = textarea.selectionStart ?? 0;
  const end = textarea.selectionEnd ?? start;
  const hasValidCaret = document.activeElement === textarea || textarea.value.length === 0 || start > 0;
  let before: string;
  let after: string;
  if (hasValidCaret) {
    before = textarea.value.slice(0, start);
    after = textarea.value.slice(end);
  } else {
    before = textarea.value;
    after = "";
  }
  textarea.value = before + insertion + after;
  const newPos = before.length + insertion.length;
  textarea.setSelectionRange(newPos, newPos);
  textarea.focus();
}

// 在上传区旁的缩略图容器里展示一张图片预览（本地 objectURL，与预览 iframe 无关）。
function addUploadThumb(name: string, url: string) {
  const container = (document.getElementById("post-upload-thumbs") as HTMLElement | null);
  if (!container) return;
  const item = document.createElement("div");
  item.className = "post-upload-thumb";
  item.title = name;

  const img = document.createElement("img");
  img.src = url;
  img.alt = name;

  const close = document.createElement("button");
  close.type = "button";
  close.className = "post-upload-thumb-remove";
  close.textContent = "×";
  close.title = "移除预览";
  close.addEventListener("click", () => {
    URL.revokeObjectURL(url);
    item.remove();
  });

  item.appendChild(img);
  item.appendChild(close);
  container.appendChild(item);
}

// ===== 本地 Markdown 文件导入 =====

const MARKDOWN_FILE_EXT_RE = /\.(md|markdown)$/i;

function isMarkdownFile(file: File): boolean {
  // Windows 下 .md 的 MIME 通常为空，因此以扩展名为主、MIME 为辅
  return MARKDOWN_FILE_EXT_RE.test(file.name) || /^text\/(markdown|x-markdown)$/i.test(file.type || "");
}

function getSelectedMarkdownFiles(): File[] {
  const input = document.getElementById("post-files") as HTMLInputElement | null;
  return Array.from(input?.files || []).filter(isMarkdownFile);
}

/** 同步「已选择 N 个文件」提示，以及「导入 MD 到正文」按钮的可用状态 */
function updatePostFilesSelectionUI() {
  const input = document.getElementById("post-files") as HTMLInputElement | null;
  const count = input?.files?.length || 0;
  const mdCount = getSelectedMarkdownFiles().length;
  const countEl = document.getElementById("post-files-count") as HTMLElement | null;
  if (countEl) {
    countEl.textContent = count > 0
      ? `已选择 ${count} 个文件${mdCount > 0 ? `（含 ${mdCount} 个 MD）` : ""}`
      : "未选择文件";
  }
  const importBtn = document.getElementById("import-md-btn") as HTMLButtonElement | null;
  if (importBtn) importBtn.disabled = mdCount === 0;
}

/** 优先按 UTF-8 读取；出现 replacement char 时回退 GB18030（兼容 Windows 导出的中文 md） */
async function readMarkdownFileText(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const decoded = new TextDecoder("utf-8").decode(buffer).replace(/^\uFEFF/, "");
  if (!decoded.includes("\uFFFD")) return decoded;
  try {
    const legacy = new TextDecoder("gb18030").decode(buffer).replace(/^\uFEFF/, "");
    return legacy.includes("\uFFFD") ? decoded : legacy;
  } catch {
    return decoded;
  }
}

/** 把本地 .md 的 frontmatter 与正文导入编辑器；文件本身不上传，保存文章时才提交 */
async function importMarkdownFileToEditor() {
  const msgEl = document.getElementById("post-msg") as HTMLElement | null;
  const mdFiles = getSelectedMarkdownFiles();
  if (mdFiles.length === 0) {
    setMsg(msgEl, "请先通过「选择文件」选中 .md 文件", true);
    return;
  }

  const titleEl = document.getElementById("post-title") as HTMLInputElement | null;
  const contentEl = document.getElementById("post-content") as HTMLTextAreaElement | null;
  const hasDraft = Boolean(titleEl?.value.trim() || contentEl?.value.trim());
  if (hasDraft && !window.confirm("导入会用该 MD 文件替换当前编辑器中的标题、正文与发布信息，是否继续？")) return;

  const file = mdFiles[0];
  const editorTarget = editorTargetSnapshot();
  try {
    setMsg(msgEl, `正在导入 ${file.name} ...`);
    // 统一换行，保证 frontmatter 解析能兼容 CRLF 文件
    const raw = (await readMarkdownFileText(file)).replace(/\r\n?/g, "\n");
    assertEditorTargetUnchanged(editorTarget);
    const { frontmatter, content } = parsePostFrontmatter(raw);
    const categories = extractCategoriesFromMarkdown(raw);
    savePendingEditorDraft();
    backupDraftForOverwrite(editorTarget.scope);
    editorEpoch += 1;
    const setVal = (id: string, value: string) => {
      const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
      if (el) el.value = value;
    };

    const fallbackTitle = file.name.replace(MARKDOWN_FILE_EXT_RE, "").trim();
    const rootCategory = categories[0] || frontmatter.category || "";
    setVal("post-title", frontmatter.title || fallbackTitle);
    setVal("post-slug", frontmatter.slugId || "");
    setVal("post-date", toDateTimeLocalValue(frontmatter.pubDate || "") || getNowDateTimeLocal());
    setVal("post-desc", frontmatter.description || "");
    setVal("post-cover", frontmatter.image || "");
    setVal("post-category", rootCategory);
    setVal("post-subcategory", categories[1] || "");
    setVal("post-subcategory2", categories[2] || "");
    setVal("post-content", (content || "").trim());

    const pinnedEl = document.getElementById("post-pinned") as HTMLInputElement | null;
    if (pinnedEl) pinnedEl.checked = String(frontmatter.pinned || "").toLowerCase() === "true";

    const categorySelect = document.getElementById("post-category-select") as HTMLSelectElement | null;
    if (categorySelect instanceof HTMLSelectElement) {
      categorySelect.value = rootCategory;
      if (categorySelect.value !== rootCategory) categorySelect.value = "";
    }
    syncSubcategoryOptions();

    pushContentToPreview();
    autoSaveDebounced();

    const extra = mdFiles.length > 1 ? `；共检测到 ${mdFiles.length} 个 MD，仅导入第一个` : "";
    setMsg(msgEl, `已导入 ${file.name} 到编辑器${extra}。文件仍保留在选择框中，需要作为附件可再点「上传资源」`);
  } catch (error) {
    setMsg(msgEl, `导入失败：${String(error)}`, true);
  }
}

// ===== Post helper functions =====

function initPostDateDefault() {
  const input = (document.getElementById("post-date") as HTMLInputElement | null);
  if (input && !input.value) {
    input.value = getNowDateTimeLocal();
  }
}

function toDateTimeLocalValue(isoLikeValue: string) {
  if (!isoLikeValue) return "";
  const date = new Date(isoLikeValue);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function normalizeCategoryOptionList(categories: string[]) {
  return [...new Set((categories || []).map((item) => String(item).trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "zh-Hans-CN", { sensitivity: "base" }))
    .slice(0, CATEGORY_OPTIONS_LIMIT);
}

function findChildrenForCategory(category: string): string[] {
  const children = categoryOptionMeta.subcategoriesByRoot[category] || [];
  if (children.length > 0) return children;
  const matchedKey = Object.keys(categoryOptionMeta.subcategoriesByRoot).find(
    (key) => key.toLowerCase() === category.toLowerCase()
  );
  return matchedKey ? categoryOptionMeta.subcategoriesByRoot[matchedKey] : [];
}

function renderSubcategoryOptions(parentCategory: string) {
  const subcategoryDatalist = (document.getElementById("post-subcategory-options") as HTMLInputElement | null);
  if (!(subcategoryDatalist instanceof HTMLDataListElement)) return;
  const subcategories = normalizeCategoryOptionList(findChildrenForCategory(parentCategory));
  subcategoryDatalist.innerHTML = "";
  subcategories.forEach((category) => {
    const option = document.createElement("option");
    option.value = category;
    subcategoryDatalist.appendChild(option);
  });
}

function renderSubsubcategoryOptions(parentCategory: string) {
  const subsubcategoryDatalist = (document.getElementById("post-subcategory2-options") as HTMLInputElement | null);
  if (!(subsubcategoryDatalist instanceof HTMLDataListElement)) return;
  const subcategories = normalizeCategoryOptionList(findChildrenForCategory(parentCategory));
  subsubcategoryDatalist.innerHTML = "";
  subcategories.forEach((category) => {
    const option = document.createElement("option");
    option.value = category;
    subsubcategoryDatalist.appendChild(option);
  });
}

function syncSubcategoryOptions() {
  const rootCategory = (((document.getElementById("post-category") as HTMLInputElement | null) as HTMLInputElement | null)?.value || "").trim();
  const middleCategory = (((document.getElementById("post-subcategory") as HTMLInputElement | null) as HTMLInputElement | null)?.value || "").trim();
  renderSubcategoryOptions(rootCategory);
  renderSubsubcategoryOptions(middleCategory);
}

function renderCategoryOptions(meta: { topLevelCategories: string[]; subcategoriesByRoot: Record<string, string[]> }) {
  const categoryDatalist = (document.getElementById("post-category-options") as HTMLInputElement | null);
  const categorySelect = (document.getElementById("post-category-select") as HTMLSelectElement | null);
  const nextMeta = meta || { topLevelCategories: [], subcategoriesByRoot: {} };
  setCategoryOptionMeta(nextMeta);
  const unique = normalizeCategoryOptionList(nextMeta.topLevelCategories);

  if (categoryDatalist instanceof HTMLDataListElement) {
    categoryDatalist.innerHTML = "";
    unique.forEach((category) => {
      const option = document.createElement("option");
      option.value = category;
      categoryDatalist.appendChild(option);
    });
  }

  if (categorySelect instanceof HTMLSelectElement) {
    categorySelect.innerHTML = "";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "手动输入新大分类";
    categorySelect.appendChild(placeholder);
    unique.forEach((category) => {
      const option = document.createElement("option");
      option.value = category;
      option.textContent = category;
      categorySelect.appendChild(option);
    });
  }

  syncSubcategoryOptions();
}

function sanitizeMarkdownImageAlt(content: string) {
  return String(content || "").replace(/!\[[^\]]*\]\(([^)]+)\)/g, (_matched, url) => `![](${url})`);
}

async function loadCategoryOptions(
  preloadedEntries: { path: string; slug: string; lang: string }[],
  onEntryParsed?: (entry: { path: string; slug: string; lang: string }, markdown: string, frontmatter: Record<string, string>) => void
) {
  const token = getToken();
  const branch = getBranch();
  if (!token) {
    renderCategoryOptions({ topLevelCategories: [], subcategoriesByRoot: {} });
    return;
  }

  // 缓存命中时，仅复用分类元数据；列表项的标题/日期/置顶信息仍需逐篇拉取（轻量回填）
  let cacheHit = false;
  try {
    const cached = localStorage.getItem(CATEGORY_CACHE_KEY);
    if (cached) {
      const cache = JSON.parse(cached);
      if (cache && cache.branch === branch && (Date.now() - cache.ts) < CATEGORY_CACHE_TTL && cache.topLevelCategories && cache.topLevelCategories.length > 0) {
        renderCategoryOptions(cache);
        cacheHit = true;
      }
    }
  } catch (err) { console.warn("[admin] 分类缓存读取失败:", err); }

  try {
    const entries = preloadedEntries && preloadedEntries.length > 0
      ? preloadedEntries
      : await listBlogMarkdownEntries(token, branch).catch(() => []);
    const categorySet = new Set<string>();
    const subcategoriesByRoot: Record<string, Set<string>> = {};

    const CONCURRENCY = 6;
    const entryQueue = [...entries];
    const processEntry = async (entry: { path: string; slug: string; lang: string }) => {
      try {
        const meta = await getFileMeta(entry.path, token, branch, true);
        const markdown = decodeFileContent(meta?.content || "");
        const cats = normalizeCategoryItems(extractCategoriesFromMarkdown(markdown));
        const rootCategory = getPrimaryCategoryFromItems(cats);
        if (rootCategory) {
          categorySet.add(rootCategory);
          for (let index = 0; index < cats.length - 1; index += 1) {
            const parent = cats[index];
            const child = cats[index + 1];
            if (!parent || !child || parent === child) continue;
            if (!subcategoriesByRoot[parent]) subcategoriesByRoot[parent] = new Set();
            subcategoriesByRoot[parent].add(child);
          }
        }
        // 回填列表项的标题/日期/置顶信息
        if (onEntryParsed) {
          const fm = parsePostFrontmatter(markdown).frontmatter;
          onEntryParsed(entry, markdown, fm);
        }
      } catch (err) { console.warn("[admin] 单篇文章分类提取失败:", entry?.path, err); }
    };
    const entryWorkers: Promise<void>[] = [];
    const runEntryWorker = async () => {
      while (entryQueue.length > 0) {
        const entry = entryQueue.shift();
        if (!entry) break;
        await processEntry(entry);
      }
    };
    for (let i = 0; i < Math.min(CONCURRENCY, entries.length); i++) {
      entryWorkers.push(runEntryWorker());
    }
    await Promise.all(entryWorkers);

    // 缓存未命中时才写入；命中时跳过避免覆盖未拉取到的完整分类
    if (!cacheHit) {
      const categoryMeta = {
        topLevelCategories: Array.from(categorySet),
        subcategoriesByRoot: Object.fromEntries(
          Object.entries(subcategoriesByRoot).map(([rootCategory, values]) => [rootCategory, Array.from(values)])
        ),
      };
      renderCategoryOptions(categoryMeta);
      try {
        localStorage.setItem(CATEGORY_CACHE_KEY, JSON.stringify({
          branch,
          ts: Date.now(),
          topLevelCategories: categoryMeta.topLevelCategories,
          subcategoriesByRoot: categoryMeta.subcategoriesByRoot,
        }));
      } catch (err) { console.warn("[admin] 分类缓存写入失败:", err); }
    }
  } catch (err) {
    console.warn("[admin] 加载分类选项失败:", err);
    if (!cacheHit) renderCategoryOptions({ topLevelCategories: [], subcategoriesByRoot: {} });
  }
}

function clearPostEditor() {
  const titleInput = (document.getElementById("post-title") as HTMLInputElement | null);
  const slugInput = (document.getElementById("post-slug") as HTMLInputElement | null);
  const langInput = (document.getElementById("post-lang") as HTMLSelectElement | null);
  const dateInput = (document.getElementById("post-date") as HTMLInputElement | null);
  const descInput = (document.getElementById("post-desc") as HTMLInputElement | null);
  const coverInput = (document.getElementById("post-cover") as HTMLInputElement | null);
  const categoryInput = (document.getElementById("post-category") as HTMLInputElement | null);
  const subcategoryInput = (document.getElementById("post-subcategory") as HTMLInputElement | null);
  const subcategory2Input = (document.getElementById("post-subcategory2") as HTMLInputElement | null);
  const contentInput = (document.getElementById("post-content") as HTMLTextAreaElement | null);
  const categorySelect = (document.getElementById("post-category-select") as HTMLSelectElement | null);

  if (titleInput) titleInput.value = "";
  if (slugInput) slugInput.value = "";
  if (langInput) langInput.value = "zh-cn";
  if (dateInput) dateInput.value = getNowDateTimeLocal();
  if (descInput) descInput.value = "";
  if (coverInput) coverInput.value = "";
  if (categoryInput) categoryInput.value = "";
  if (subcategoryInput) subcategoryInput.value = "";
  if (subcategory2Input) subcategory2Input.value = "";
  if (categorySelect instanceof HTMLSelectElement) categorySelect.value = "";
  if (contentInput) contentInput.value = "";
  const pinnedCheckbox = (document.getElementById("post-pinned") as HTMLInputElement | null);
  if (pinnedCheckbox instanceof HTMLInputElement) pinnedCheckbox.checked = false;
  syncSubcategoryOptions();
}

function getSelectedPostSlug() {
  const selectedPath = getSelectedPostPath();
  if (!selectedPath) return "";
  const matched = selectedPath.match(/^src\/content\/blog\/(.+)\/(zh-cn|en)\.md$/);
  return matched?.[1] || "";
}

function isTimestampFallbackSlug(slug: string) {
  return /^post-\d{10,}$/.test(slug);
}

function assertEditorTargetUnchanged(target: ReturnType<typeof editorTargetSnapshot>) {
  if (editorEpoch !== target.epoch || activeDraftScope !== target.scope ||
      getBranch().trim() !== target.branch || getSelectedPostPath() !== target.selectedPath ||
      getToken() !== target.token ||
      (document.getElementById("post-slug") as HTMLInputElement | null)?.value !== target.slug ||
      (document.getElementById("post-lang") as HTMLSelectElement | null)?.value !== target.lang) {
    throw new Error("编辑目标在等待期间发生变化，本次结果未写入；请在当前文章中重试");
  }
}

function editorTargetSnapshot() {
  return {
    scope: activeDraftScope || getDraftScope(),
    branch: getBranch().trim(),
    selectedPath: getSelectedPostPath(),
    epoch: editorEpoch,
    token: getToken(),
    slug: (document.getElementById("post-slug") as HTMLInputElement | null)?.value,
    lang: (document.getElementById("post-lang") as HTMLSelectElement | null)?.value,
  };
}

function ensurePostSlug(options: { allowSelected?: boolean } = {}) {
  const slugInput = (document.getElementById("post-slug") as HTMLInputElement | null);
  const title = (((document.getElementById("post-title") as HTMLInputElement | null) as HTMLInputElement | null)?.value || "").trim();
  const titleSlug = normalizeSlug(title);
  const currentSlug = normalizeSlug(slugInput?.value || "");
  if (currentSlug && !(isTimestampFallbackSlug(currentSlug) && titleSlug)) {
    if (slugInput) slugInput.value = currentSlug;
    return currentSlug;
  }
  // 新建模式下只单击列表项不会把正文载入编辑器；此时绝不能借用选中文章的 slug。
  if (options.allowSelected && activeDraftScope.startsWith("post:")) {
    const selectedSlug = normalizeSlug(getSelectedPostSlug());
    if (selectedSlug && !(isTimestampFallbackSlug(selectedSlug) && titleSlug)) {
      if (slugInput) slugInput.value = selectedSlug;
      return selectedSlug;
    }
  }
  const fallbackSlug = titleSlug || `post-${Date.now()}`;
  if (slugInput) slugInput.value = fallbackSlug;
  return fallbackSlug;
}

// ===== Core post functions =====

/** 后台文章列表的加载入口：拉取全部 Markdown 条目、渲染列表与分类选项，并用请求序号丢弃过期响应 */
export async function loadPostList() {
  const msgEl = (document.getElementById("post-msg") as HTMLElement | null);
  const selectEl = (document.getElementById("post-select") as HTMLElement | null);
  const token = getToken();
  const branch = getBranch();
  const request = ++postListId;
  const isCurrent = () => request === postListId && getBranch() === branch && getToken() === token;

  if (!token) {
    if (selectEl) selectEl.innerHTML = "";
    setMsg(msgEl, "请先填写 GitHub Token 后再加载文章列表", true);
    return;
  }

  setMsg(msgEl, "加载文章列表中...");
  saveGitHubDraft();
  let entries: { path: string; slug: string; lang: string }[] = [];
  try {
    entries = await listBlogMarkdownEntries(token, branch);
  } catch (err: any) {
    if (!isCurrent()) return;
    // 鉴权类错误（401/403）不应静默回退，需提示用户重新登录
    const status = err?.status || err?.response?.status;
    if (status === 401 || status === 403) {
      console.warn("[admin] token 已失效或无权限，请重新登录:", err);
      setMsg(msgEl, "登录已失效，请重新登录", "error" as any);
      if (selectEl) selectEl.innerHTML = "";
      return;
    }
    console.warn("[admin] 文章列表加载失败:", err);
    setMsg(msgEl, "文章列表加载失败，请检查网络后重试", true);
    if (selectEl) selectEl.innerHTML = "";
    return;
  }

  if (!isCurrent()) return;
  const selectedPath = getSelectedPostPath();
  // 渲染列表项（初始仅 slug + lang，后续异步回填标题/日期/分类/置顶）
  if (selectEl) {
    selectEl.innerHTML = "";
    if (entries.length === 0) {
      const empty = document.createElement("div");
      empty.className = "post-list-empty";
      empty.textContent = "暂无文章";
      selectEl.appendChild(empty);
    } else {
      entries.forEach((entry) => {
        const item = renderPostListItem(entry);
        item.dataset.slug = entry.slug;
        item.dataset.lang = entry.lang;
        selectEl.appendChild(item);
      });
    }
  }

  setSelectedPostPath(selectedPath);
  const enrichCallback = (entry: { path: string; slug: string; lang: string }, _markdown: string, fm: Record<string, string>) => {
    if (!isCurrent()) return;
    updatePostListItem(entry.path, {
      title: fm.title,
      pubDate: fm.pubDate,
      pinned: (fm.pinned as any) === "true" || (fm.pinned as any) === true,
      category: extractCategoriesFromMarkdown(_markdown)[0] || "",
    });
  };

  setMsg(msgEl, `已加载 ${entries.length} 篇文章`);
  await loadCategoryOptions(entries, enrichCallback).catch(() => {});
}

/** 把选中文章的远端内容载入编辑器（保留其 SHA 作为保存基准）；载入前先落盘当前编辑内容，载入期间切走则放弃本次结果 */
async function loadSelectedPostToEditor() {
  const msgEl = (document.getElementById("post-msg") as HTMLElement | null);
  const selectedPath = getSelectedPostPath();
  const token = getToken();
  const branch = getBranch();
  const categorySelect = (document.getElementById("post-category-select") as HTMLSelectElement | null);

  if (!token) throw new Error("请先填写 GitHub Token");
  if (!selectedPath) throw new Error("请先选择文章");

  // 载入前先把正在编辑的内容落盘到它自己的恢复点，避免误双击丢稿
  autoSaveDebounced.flush();
  const editorTarget = editorTargetSnapshot();
  const loadId = ++editorLoadId;
  const meta = await getFileMeta(selectedPath, token, branch, false);
  if (loadId !== editorLoadId) return;
  if (typeof meta?.content !== "string" || !meta.sha) throw new Error("无法读取文章内容及其版本");
  assertEditorTargetUnchanged(editorTarget);
  // 请求期间刚输入的正文仍属于旧编辑器，必须在改表单之前落盘。
  savePendingEditorDraft();

  const rawMarkdown = decodeFileContent(meta.content);
  const { frontmatter, content } = parsePostFrontmatter(rawMarkdown);

  const slugMatched = selectedPath.match(/^src\/content\/blog\/(.+)\/(zh-cn|en)\.md$/);
  const slug = slugMatched?.[1] || "";
  const lang = slugMatched?.[2] || "zh-cn";

  const titleInput = (document.getElementById("post-title") as HTMLInputElement | null);
  const slugInput = (document.getElementById("post-slug") as HTMLInputElement | null);
  const langInput = (document.getElementById("post-lang") as HTMLSelectElement | null);
  const dateInput = (document.getElementById("post-date") as HTMLInputElement | null);
  const descInput = (document.getElementById("post-desc") as HTMLInputElement | null);
  const coverInput = (document.getElementById("post-cover") as HTMLInputElement | null);
  const categoryInput = (document.getElementById("post-category") as HTMLInputElement | null);
  const subcategoryInput = (document.getElementById("post-subcategory") as HTMLInputElement | null);
  const subcategory2Input = (document.getElementById("post-subcategory2") as HTMLInputElement | null);
  const contentInput = (document.getElementById("post-content") as HTMLTextAreaElement | null);

  if (titleInput) titleInput.value = frontmatter.title || "";
  if (slugInput) slugInput.value = slug;
  if (langInput) langInput.value = lang;
  if (dateInput) dateInput.value = toDateTimeLocalValue(frontmatter.pubDate || "") || getNowDateTimeLocal();
  if (descInput) descInput.value = frontmatter.description || "";
  if (coverInput) coverInput.value = frontmatter.image || "";
  if (categoryInput) {
    const parsedCategories = extractCategoriesFromMarkdown(rawMarkdown);
    const currentCategory = parsedCategories[0] || "";
    const subCategory = parsedCategories[1] || "";
    const subCategory2 = parsedCategories[2] || "";
    categoryInput.value = currentCategory;
    if (subcategoryInput) subcategoryInput.value = subCategory;
    if (subcategory2Input) subcategory2Input.value = subCategory2;
    if (categorySelect instanceof HTMLSelectElement) {
      categorySelect.value = currentCategory;
      if (categorySelect.value !== currentCategory) categorySelect.value = "";
    }
    syncSubcategoryOptions();
  }
  if (contentInput) contentInput.value = (content || "").trim();

  const pinnedCheckbox = (document.getElementById("post-pinned") as HTMLInputElement | null);
  if (pinnedCheckbox instanceof HTMLInputElement) {
    pinnedCheckbox.checked = (frontmatter.pinned as any) === "true" || (frontmatter.pinned as any) === true;
  }

  // 切到该文章自己的恢复点：用本次载入时的路径和分支，不能再读当前选中项
  const scope = getPostDraftScope(selectedPath, branch);
  const draft = readDraftStore().drafts[scope];
  // 过期或旧格式草稿保留在此设备；从远端正文开始编辑不会悄悄替换它。
  const restore = !!draft && (draft.baseSha === meta.sha || window.confirm("本地草稿基于不同或未知的远端版本。确定查看本地稿？该版本不能直接覆盖远端。"));
  activePostVersion = { path: selectedPath, branch, sha: meta.sha };
  editorEpoch += 1;
  const restored = restore && loadPostDraftLocally(scope);
  setActiveDraftScope(scope);
  pushContentToPreview();

  setMsg(msgEl, restored
    ? `已载入：${slug} (${lang})，并恢复了该文章的本地草稿`
    : `已载入：${slug} (${lang})`);
}

// ===== Markdown snippet helpers =====

function insertAtCursor(textarea: HTMLTextAreaElement | null, beforeText: string, afterText = "", fallbackSelection = "") {
  if (!textarea) return;
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? textarea.value.length;
  const selected = textarea.value.slice(start, end);
  const inner = selected || fallbackSelection;
  const insertion = `${beforeText}${inner}${afterText}`;
  textarea.setRangeText(insertion, start, end, "end");
  textarea.focus();
}

/** 按工具栏按钮类型向正文插入对应 Markdown/指令片段（粗体、下划线、模糊、彩虹、拼音、脚注、提示框、音乐/GitHub 卡片等） */
function insertMarkdownSnippet(type: string) {
  const textarea = (document.getElementById("post-content") as HTMLTextAreaElement | null) as HTMLTextAreaElement | null;
  if (!textarea || !type) return;

  const snippets: Record<string, () => void> = {
    app: () => insertAtCursor(textarea, "[📱 应用名称](https://example.com)\n\n> 简介：一句话说明这个应用适合做什么。\n"),
    link: () => insertAtCursor(textarea, "[链接标题](https://example.com)"),
    table: () => insertAtCursor(textarea, "| 列1 | 列2 | 列3 |\n| --- | --- | --- |\n| 内容1 | 内容2 | 内容3 |\n"),
    tip: () => insertAtCursor(textarea, ":::tip\n这里填写提示内容\n:::\n"),
    "tip-note": () => insertAtCursor(textarea, ":::note\n这里填写注意内容\n:::\n"),
    "tip-important": () => insertAtCursor(textarea, ":::important\n这里填写重要内容\n:::\n"),
    "tip-warning": () => insertAtCursor(textarea, ":::warning\n这里填写警告内容\n:::\n"),
    "tip-caution": () => insertAtCursor(textarea, ":::caution\n这里填写危险内容\n:::\n"),
    "tip-title": () => insertAtCursor(textarea, ":::tip[自定义标题]\n这里填写提示内容\n:::\n"),
    "formula-inline": () => insertAtCursor(textarea, "$", "$", "a^2+b^2=c^2"),
    "formula-block": () => insertAtCursor(textarea, "$$\n", "\n$$\n", "\\int_a^b f(x)\\,dx"),
    derivation: () => insertAtCursor(textarea, "\n\n:::derivation\n**推导过程：**\n\n在此填写推导内容...\n:::\n\n"),
    "code-inline": () => insertAtCursor(textarea, "`", "`", "code"),
    "code-block": () => insertAtCursor(textarea, "```ts\n", "\n```\n", "console.log('hello')"),
    bold: () => insertAtCursor(textarea, "**", "**", "加粗文本"),
    italic: () => insertAtCursor(textarea, "*", "*", "斜体文本"),
    "heading-2": () => insertAtCursor(textarea, "## 二级标题\n"),
    "heading-3": () => insertAtCursor(textarea, "### 三级标题\n"),
    blockquote: () => insertAtCursor(textarea, "> 这是一段引用\n"),
    ul: () => insertAtCursor(textarea, "- 列表项 1\n- 列表项 2\n"),
    ol: () => insertAtCursor(textarea, "1. 列表项 1\n2. 列表项 2\n"),
    task: () => insertAtCursor(textarea, "- [ ] 待办事项\n- [x] 已完成事项\n"),
    strike: () => insertAtCursor(textarea, "~~", "~~", "删除线文本"),
    hr: () => insertAtCursor(textarea, "\n---\n"),
    // ===== 自定义样式（对照 Momo special 演示文章，一键插入语法模板） =====
    underline: () => insertAtCursor(textarea, "++", "++", "下划线文本"),
    spoiler: () => insertAtCursor(textarea, "!!", "!!", "模糊文本，悬停或点击后清晰"),
    rainbow: () => insertAtCursor(textarea, "==", "==", "彩虹文字"),
    ruby: () => insertAtCursor(textarea, "{汉字}(hàn|zì)"),
    "quote-card": () => insertAtCursor(textarea, "\n:::quote\n在此填写引用内容\n\n<br><right>—— 出处</right>\n:::\n"),
    footnote: () => {
      // 自动选取正文中未占用的脚注编号：光标处插入引用，文末追加定义
      const used = Array.from(textarea.value.matchAll(/\[\^(\d+)\]/g)).map((m) => parseInt(m[1], 10));
      const next = (used.length ? Math.max(...used) : 0) + 1;
      insertAtCursor(textarea, `[^${next}]`);
      textarea.setRangeText(`\n\n[^${next}]: 在此填写脚注内容\n`, textarea.value.length, textarea.value.length, "end");
      textarea.focus();
    },
    "music-card": () => insertAtCursor(textarea, "\n::music{id=\"网易云歌曲ID\"}\n"),
    "github-card": () => insertAtCursor(textarea, "\n::github{repo=\"用户名/仓库名\"}\n"),
  };

  const handler = snippets[type];
  if (!handler) return;
  handler();
}

// ===== Event handler initialization =====

/** 绑定文章管理区域全部事件：新建/载入/保存/删除、分类联动、上传、片段插入、草稿恢复、分支切换与快捷键 */
export function initPostHandlers() {
  const categorySelect = (document.getElementById("post-category-select") as HTMLSelectElement | null);
  const postSelectEl = (document.getElementById("post-select") as HTMLElement | null);

  initPostDateDefault();
  updatePostFilesSelectionUI();

  // 首次进入后台时恢复「新建草稿」恢复点；文章草稿在载入对应文章时恢复
  const newDraftScope = getDraftScope();
  const restored = loadPostDraftLocally(newDraftScope);
  if (restored) {
    setMsg((document.getElementById("post-msg") as HTMLElement | null), "已恢复上次未保存的新建草稿");
    setTimeout(pushContentToPreview, 100);
  } else {
    // 空白编辑器必须落在当前分支「新建」作用域，不能沿用上一篇文章的恢复点
    setActiveDraftScope(newDraftScope);
  }

  const initialStore = readDraftStore();
  const backupBtn = document.getElementById("restore-draft-backup-btn");
  if (backupBtn instanceof HTMLElement) {
    backupBtn.hidden = !initialStore.backups[initialStore.activeScope || getDraftScope()]?.length;
  }

  // 切页签、隐藏页面、关闭页面前都立即落盘，不等 1 秒防抖
  document.addEventListener("admin:tab-change", () => autoSaveDebounced.flush());
  // 切分支时先把正文存回旧分支，再清空编辑器并恢复新分支的草稿，避免串分支提交
  let editorBranch = getBranch();
  document.addEventListener("admin:branch-change", () => {
    try { savePendingEditorDraft(); } catch (error) {
      const branchInput = document.getElementById("gh-branch") as HTMLInputElement | null;
      if (branchInput) branchInput.value = editorBranch;
      saveGitHubDraft();
      setMsg(document.getElementById("post-msg"), String(error), true);
      return;
    }
    editorBranch = getBranch();
    editorEpoch += 1;
    activePostVersion = null;
    postSelectEl?.replaceChildren();
    const lang = ((document.getElementById("post-lang") as HTMLSelectElement | null)?.value || "zh-cn").trim();
    setSelectedPostPath("");
    clearPostEditor();
    const langInput = (document.getElementById("post-lang") as HTMLSelectElement | null);
    if (langInput) langInput.value = lang;
    const scope = getDraftScope();
    const restored = loadPostDraftLocally(scope);
    setActiveDraftScope(scope);
    const branch = getBranch().trim() || "main";
    setMsg(
      document.getElementById("post-msg") as HTMLElement | null,
      restored
        ? `已切换到分支 ${branch}，并恢复该分支的新建草稿`
        : `已切换到分支 ${branch}，编辑器已重置`,
    );
    pushContentToPreview();
    void loadPostList();
  });
  window.addEventListener("pagehide", () => autoSaveDebounced.flush());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") autoSaveDebounced.flush();
  });

  document.getElementById("post-autosave-retry")?.addEventListener("click", () => {
    if (savePostDraftLocally()) {
      pendingEditorDraft = false;
      autoSaveDebounced.cancel();
    }
  });
  document.getElementById("restore-draft-backup-btn")?.addEventListener("click", () => {
    const ok = restoreDraftBackup();
    setMsg(
      document.getElementById("post-msg") as HTMLElement | null,
      ok ? "已恢复覆盖前的草稿" : "当前没有可恢复的草稿",
      !ok,
    );
  });

  (document.getElementById("about-music-files") as HTMLInputElement | null)?.addEventListener("change", () => {
    const files = ((document.getElementById("about-music-files") as HTMLInputElement | null) as HTMLInputElement | null)?.files;
    const countEl = (document.getElementById("about-music-files-count") as HTMLInputElement | null);
    if (!countEl) return;
    const count = files?.length || 0;
    countEl.textContent = count > 0 ? `已选择 ${count} 个 MP3` : "未选择文件";
  });

  (document.getElementById("post-files") as HTMLInputElement | null)?.addEventListener("change", updatePostFilesSelectionUI);

  (document.getElementById("import-md-btn") as HTMLButtonElement | null)?.addEventListener("click", (event) => {
    const button = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    autoSaveDebounced.flush();
    runExclusive(button, () => importMarkdownFileToEditor()).catch((error) => {
      setMsg(document.getElementById("post-msg") as HTMLElement | null, `导入失败：${String(error)}`, true);
    });
  });

  (document.getElementById("post-cover-file") as HTMLInputElement | null)?.addEventListener("change", () => {
    const files = ((document.getElementById("post-cover-file") as HTMLInputElement | null) as HTMLInputElement | null)?.files;
    const nameEl = (document.getElementById("post-cover-filename") as HTMLElement | null);
    if (!nameEl) return;
    const name = files?.[0]?.name || "";
    nameEl.textContent = name || "未选择";
  });

  (document.getElementById("refresh-post-list-btn") as HTMLInputElement | null)?.addEventListener("click", loadPostList);

  categorySelect?.addEventListener("change", () => {
    const picked = (categorySelect.value || "").trim();
    const inputEl = (document.getElementById("post-category") as HTMLInputElement | null);
    if (inputEl && picked) inputEl.value = picked;
    syncSubcategoryOptions();
  });

  (document.getElementById("post-category") as HTMLInputElement | null)?.addEventListener("input", () => {
    if (!(categorySelect instanceof HTMLSelectElement)) return;
    const value = (((document.getElementById("post-category") as HTMLInputElement | null) as HTMLInputElement | null)?.value || "").trim();
    categorySelect.value = value;
    if (categorySelect.value !== value) categorySelect.value = "";
    syncSubcategoryOptions();
  });

  (document.getElementById("post-subcategory") as HTMLInputElement | null)?.addEventListener("input", () => {
    syncSubcategoryOptions();
  });

  (document.getElementById("load-selected-post-btn") as HTMLInputElement | null)?.addEventListener("click", async () => {
    const msgEl = (document.getElementById("post-msg") as HTMLElement | null);
    try {
      await loadSelectedPostToEditor();
    } catch (error) {
      setMsg(msgEl, String(error), true);
    }
  });

  (document.getElementById("new-post-btn") as HTMLInputElement | null)?.addEventListener("click", () => {
    // 先把当前内容存进它原来的恢复点，再切到「新建草稿」恢复点
    try { savePendingEditorDraft(); } catch (error) {
      setMsg(document.getElementById("post-msg"), String(error), true);
      return;
    }
    editorEpoch += 1;
    activePostVersion = null;
    setSelectedPostPath("");
    const scope = getDraftScope();
    clearPostEditor();
    const restored = loadPostDraftLocally(scope);
    setActiveDraftScope(scope);
    setMsg(
      document.getElementById("post-msg") as HTMLElement | null,
      restored ? "已切换到新建文章模式，并恢复该语言的新建草稿" : "已切换到新建文章模式",
    );
    pushContentToPreview();
  });

  (document.getElementById("open-preview-editor-btn") as HTMLInputElement | null)?.addEventListener("click", () => {
    try {
      savePendingEditorDraft();
      const previewSessionId = savePreviewDraft(activeDraftScope || getDraftScope(), getBranch(), getPreviewAssetBase());
      const previewUrl = getPreviewPageUrl(previewSessionId);
      window.open(previewUrl, "_blank", "noopener,noreferrer");
      setMsg(
        document.getElementById("post-msg") as HTMLElement | null,
        "预览页回填后请切回当前后台标签页确认；若未打开，请允许弹窗后重试",
      );
    } catch (error) {
      setMsg(document.getElementById("post-msg"), `无法启动预览会话：${String(error)}`, true);
    }
  });

  (document.getElementById("apply-preview-content-btn") as HTMLInputElement | null)?.addEventListener("click", () => {
    try { savePendingEditorDraft(); } catch (error) {
      setMsg(document.getElementById("post-msg"), String(error), true);
      return;
    }
    const scope = activeDraftScope || getDraftScope();
    const branch = getBranch();
    const result = applyPreviewResult(scope, branch, () => backupDraftForOverwrite(scope));
    if (!result.applied) {
      setMsg(document.getElementById("post-msg"), result.message, true);
      return;
    }
    const draftSaved = savePostDraftLocally(scope);
    if (draftSaved) consumePreviewResultKey(scope, branch, result.sessionId, result.resultValue);
    pushContentToPreview();
    setMsg(
      document.getElementById("post-msg"),
      draftSaved
        ? result.conflict
          ? "预览版本已回填并保存；回填前的正文已留作恢复点，可点「恢复覆盖前的草稿」撤销"
          : "已从预览页回填 Markdown，并保存到当前草稿"
        : "预览版本已回填到此设备失败：请手动复制正文后立即保存，避免刷新后丢失",
      !draftSaved,
    );
  });

  // 列表项点击：选中；双击/Enter：载入到编辑器
  postSelectEl?.addEventListener("click", (event: MouseEvent) => {
    const target = (event.target as HTMLElement)?.closest<HTMLElement>(".post-list-item");
    if (!target) return;
    const path = target.dataset.path || "";
    if (!path) return;
    setSelectedPostPath(path);
  });

  postSelectEl?.addEventListener("dblclick", (event: MouseEvent) => {
    const target = (event.target as HTMLElement)?.closest<HTMLElement>(".post-list-item");
    if (!target) return;
    const path = target.dataset.path || "";
    if (!path) return;
    setSelectedPostPath(path);
    loadSelectedPostToEditor().catch((error) => {
      setMsg((document.getElementById("post-msg") as HTMLElement | null), String(error), true);
    });
  });

  postSelectEl?.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.key !== "Enter") return;
    const target = (event.target as HTMLElement)?.closest<HTMLElement>(".post-list-item");
    if (!target) return;
    event.preventDefault();
    const path = target.dataset.path || "";
    if (!path) return;
    setSelectedPostPath(path);
    loadSelectedPostToEditor().catch((error) => {
      setMsg((document.getElementById("post-msg") as HTMLElement | null), String(error), true);
    });
  });

  // 搜索过滤
  (document.getElementById("post-search") as HTMLInputElement | null)?.addEventListener("input", (event: Event) => {
    const keyword = ((event.target as HTMLInputElement)?.value || "").trim().toLowerCase();
    postSelectEl?.querySelectorAll<HTMLElement>(".post-list-item").forEach((item) => {
      if (!keyword) {
        item.style.display = "";
        return;
      }
      const slug = (item.dataset.slug || "").toLowerCase();
      const title = (item.querySelector(".post-list-item-title")?.textContent || "").toLowerCase();
      const lang = (item.dataset.lang || "").toLowerCase();
      const matched = slug.includes(keyword) || title.includes(keyword) || lang.includes(keyword);
      item.style.display = matched ? "" : "none";
    });
  });

  // 工具栏按钮 → insertMarkdownSnippet
  document.querySelectorAll<HTMLElement>(".toolbar-btn[data-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const action = btn.dataset.action || "";
      if (!action) return;
      insertMarkdownSnippet(action);
      pushContentToPreview();
      autoSaveDebounced();
    });
  });

  // 正文 textarea：实时推送预览 + 自动保存草稿
  (document.getElementById("post-content") as HTMLTextAreaElement | null)?.addEventListener("input", () => {
    pushPreviewDebounced();
    autoSaveDebounced();
  });

  // 元数据字段变化时也自动保存草稿
  ["post-title", "post-slug", "post-lang", "post-date", "post-desc", "post-cover", "post-category", "post-subcategory", "post-subcategory2"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", autoSaveDebounced);
  });
  (document.getElementById("post-pinned") as HTMLInputElement | null)?.addEventListener("change", autoSaveDebounced);

    // iframe 加载完成后推送初始内容
  const previewIframe = (document.getElementById("post-preview-iframe") as HTMLIFrameElement | null) as HTMLIFrameElement | null;
  if (previewIframe) {
    previewIframe.addEventListener("load", () => {
      // iframe 每次加载（含 reload）都推送当前内容
      pushContentToPreview();
    });
  }

  // 后台主题切换时同步预览 iframe 主题
  const themeObserver = new MutationObserver(() => {
    pushContentToPreview();
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });

  (document.getElementById("insert-iframe-btn") as HTMLInputElement | null)?.addEventListener("click", () => {
    const textarea = (document.getElementById("post-content") as HTMLTextAreaElement | null) as HTMLTextAreaElement | null;
    if (!textarea) return;
    const iframeTpl = `\n<iframe src="https://www.youtube.com/embed/VIDEO_ID" title="Video" frameborder="0" allowfullscreen></iframe>\n`;
    insertSnippetAtCaret(textarea, iframeTpl);
    pushContentToPreview();
    autoSaveDebounced();
  });

  // 上传 cover
  (document.getElementById("upload-cover-btn") as HTMLInputElement | null)?.addEventListener("click", async (event) => {
    const button = event.currentTarget instanceof HTMLButtonElement ? event.currentTarget : null;
    if (button?.disabled) return;
    if (button) { button.disabled = true; button.setAttribute("aria-busy", "true"); }
    const msgEl = (document.getElementById("post-msg") as HTMLElement | null);
    try {
      const token = getToken();
      const branch = getBranch();
      const slug = ensurePostSlug({ allowSelected: true });
      const lang = (((document.getElementById("post-lang") as HTMLSelectElement | null) as HTMLSelectElement | null)?.value || "zh-cn").trim();
      const files = ((document.getElementById("post-cover-file") as HTMLInputElement | null) as HTMLInputElement | null)?.files;

      if (!token) throw new Error("请先填写 GitHub Token");
      if (!files || files.length === 0) throw new Error("请先选择封面图片");

      const file = files[0];
      if (!file.type.startsWith("image/")) throw new Error("请选择图片文件作为封面");

      const editorTarget = editorTargetSnapshot();
      setMsg(msgEl, "正在上传封面图片...");
      const result = await uploadBlogAssetFile({ slug, lang, file, token, branch });
      assertEditorTargetUnchanged(editorTarget);
      const coverPath = `./assets/${result.name}`;
      const coverInput = (document.getElementById("post-cover") as HTMLInputElement | null);
      if (coverInput) coverInput.value = coverPath;
      const fileInput = (document.getElementById("post-cover-file") as HTMLInputElement | null);
      if (fileInput) fileInput.value = "";
      const nameEl = (document.getElementById("post-cover-filename") as HTMLElement | null);
      if (nameEl) nameEl.textContent = "未选择";
      savePostDraftLocally();
      setMsg(msgEl, `封面图片上传成功：${result.name}（已自动填入封面路径）`);
    } catch (error) {
      setMsg(msgEl, String(error), true);
    } finally {
      if (button) { button.disabled = false; button.removeAttribute("aria-busy"); }
    }
  });

  // Upload files
  (document.getElementById("upload-files-btn") as HTMLInputElement | null)?.addEventListener("click", async (event) => {
    const button = event.currentTarget instanceof HTMLButtonElement ? event.currentTarget : null;
    if (button?.disabled) return;
    if (button) { button.disabled = true; button.setAttribute("aria-busy", "true"); }
    const msgEl = (document.getElementById("post-msg") as HTMLElement | null);
    try {
      const token = getToken();
      const branch = getBranch();
      const slug = ensurePostSlug({ allowSelected: true });
      const lang = (((document.getElementById("post-lang") as HTMLSelectElement | null) as HTMLSelectElement | null)?.value || "zh-cn").trim();
      const files = ((document.getElementById("post-files") as HTMLInputElement | null) as HTMLInputElement | null)?.files;

      if (!token) throw new Error("请先填写 GitHub Token");
      if (!files || files.length === 0) throw new Error("请先选择文件");

      const editorTarget = editorTargetSnapshot();
      setMsg(msgEl, `上传中...（${files.length} 个文件）`);

      const uploaded: { name: string; type: string }[] = [];
      const thumbnails: { name: string; file: File }[] = [];
      for (const file of files) {
        assertEditorTargetUnchanged(editorTarget);
        const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
        if (isPdf) {
          setMsg(msgEl, `正在转换 PDF：${file.name}`);
          const imageFiles = await renderPdfPagesToImages(file);
          for (const imageFile of imageFiles) {
            assertEditorTargetUnchanged(editorTarget);
            const result = await uploadBlogAssetFile({ slug, lang, file: imageFile, token, branch });
            uploaded.push(result);
            thumbnails.push({ name: result.name, file: imageFile });
          }
          continue;
        }
        const result = await uploadBlogAssetFile({ slug, lang, file, token, branch });
        uploaded.push(result);
        if (file.type.startsWith("image/")) {
          thumbnails.push({ name: result.name, file });
        }
      }

      assertEditorTargetUnchanged(editorTarget);
      for (const { name, file } of thumbnails) addUploadThumb(name, URL.createObjectURL(file));
      const textarea = (document.getElementById("post-content") as HTMLTextAreaElement | null) as HTMLTextAreaElement | null;
      const snippets = uploaded.map((f) => {
        if (f.type.startsWith("image/")) return `![](./assets/${f.name})`;
        if (f.type.startsWith("video/")) return `<video controls src="./assets/${f.name}"></video>`;
        // .md 等文本资源统一作为附件链接插入正文
        return `[${f.name}](./assets/${f.name})`;
      }).join("\n\n");

      if (snippets && textarea) {
        insertSnippetAtCaret(textarea, `\n\n${snippets}\n`);
      }
      const fileInput = (document.getElementById("post-files") as HTMLInputElement | null);
      if (fileInput) fileInput.value = "";
      updatePostFilesSelectionUI();
      setMsg(msgEl, `上传成功：${uploaded.length} 个文件（目录：${slug}/assets）`);
      pushContentToPreview();
      savePostDraftLocally();
    } catch (error) {
      setMsg(msgEl, `上传失败：${String(error)}。已上传的文件保留在仓库中，可重试未完成的项`, true);
    } finally {
      if (button) { button.disabled = false; button.removeAttribute("aria-busy"); }
    }
  });

  // Publish post
  let lastPublication: { path: string; sha: string } | undefined;
  const verifyButton = document.querySelector<HTMLButtonElement>("#verify-publish-btn");
  verifyButton?.addEventListener("click", async () => {
    const publication = lastPublication;
    if (!publication) return;
    const msgEl = (document.getElementById("post-msg") as HTMLElement | null);
    await runExclusive(verifyButton, async () => {
      setMsg(msgEl, "正在检查线上版本…");
      try {
        const response = await fetch(`${baseUrl('/post-versions.json')}?t=${Date.now()}`, { cache: "no-store" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const versions = await response.json();
        if (lastPublication !== publication) return;
        const deployed = versions?.[publication.path];
        if (deployed?.sha === publication.sha && typeof deployed.url === "string") {
          setMsg(msgEl, `此版本已上线：${new URL(deployed.url, window.location.origin).href}`);
        } else {
          setMsg(msgEl, "当前站点还未部署这份文章版本，可以稍后重新检查");
        }
      } catch (error) {
        if (lastPublication === publication) {
          setMsg(msgEl, `暂时无法读取线上版本（${String(error)}），可以稍后重新检查`, true);
        }
      }
    });
  });

  (document.getElementById("publish-post-btn") as HTMLInputElement | null)?.addEventListener("click", async (event) => {
    const button = event.currentTarget instanceof HTMLButtonElement ? event.currentTarget : null;
    const msgEl = (document.getElementById("post-msg") as HTMLElement | null);
    await runExclusive(button, async () => {
      try {
        autoSaveDebounced.flush();
        const token = getToken();
        const branch = getBranch();
        const lang = (((document.getElementById("post-lang") as HTMLSelectElement | null) as HTMLSelectElement | null)?.value || "zh-cn").trim();
        const title = (((document.getElementById("post-title") as HTMLInputElement | null) as HTMLInputElement | null)?.value || "").trim();
        const dateInput = (((document.getElementById("post-date") as HTMLInputElement | null) as HTMLInputElement | null)?.value || "").trim();
        const date = toIsoDateTime(dateInput) || new Date().toISOString();
        const description = (((document.getElementById("post-desc") as HTMLInputElement | null) as HTMLInputElement | null)?.value || "").trim();
        const image = (((document.getElementById("post-cover") as HTMLInputElement | null) as HTMLInputElement | null)?.value || "").trim();
        const category = (((document.getElementById("post-category") as HTMLInputElement | null) as HTMLInputElement | null)?.value || "").trim();
        const subCategory = (((document.getElementById("post-subcategory") as HTMLInputElement | null) as HTMLInputElement | null)?.value || "").trim();
        const subCategory2 = (((document.getElementById("post-subcategory2") as HTMLInputElement | null) as HTMLInputElement | null)?.value || "").trim();
        const pinnedCheckbox = (document.getElementById("post-pinned") as HTMLInputElement | null);
        const pinned = pinnedCheckbox instanceof HTMLInputElement ? pinnedCheckbox.checked : false;
        const contentInput = (document.getElementById("post-content") as HTMLTextAreaElement | null) as HTMLTextAreaElement | null;
        const content = sanitizeMarkdownImageAlt(contentInput?.value || "");
        if (contentInput) contentInput.value = content;
        const inputSlug = ensurePostSlug();
        const fallbackSlug = normalizeSlug(title);
        const slug = inputSlug || fallbackSlug || `post-${Date.now()}`;

        if (!token) throw new Error("请先填写 GitHub Token");
        if (!title) throw new Error("请填写标题");

        // 已选文章的路径与新 slug 不一致时才要求确认，正常沿用原路径
        const selectedPath = getSelectedPostPath();
        if (selectedPath && activeDraftScope.startsWith("post:") && activeDraftScope !== getPostDraftScope(selectedPath, branch)) {
          throw new Error("当前编辑器内容不属于已选文章，请先重新载入再发布");
        }
        const selectedSlug = getSelectedPostSlug();
        if (selectedPath && selectedSlug && selectedSlug !== slug &&
            !window.confirm(`文章路径将从 ${selectedSlug} 变为 ${slug}，确认继续？`)) return;

        const slugInput = (document.getElementById("post-slug") as HTMLInputElement | null);
        if (slugInput && !slugInput.value.trim()) slugInput.value = slug;

        const markdown = buildPostMarkdown({
          title, date, updatedDate: new Date().toISOString(),
          description, image, category, subCategory, subCategory2,
          slugId: slug, content, pinned,
        });

        const path = `src/content/blog/${slug}/${lang}.md`;
        const target = editorTargetSnapshot();
        const { scope, epoch } = target;
        const previous = activePostVersion;
        const expected = previous?.branch === branch && previous.path === path ? previous : null;
        if (expected && !expected.sha) throw new Error("当前稿件缺少已确认的远端版本，请先另存正文并重新载入");
        setMsg(msgEl, "正在写入仓库…");
        savePendingEditorDraft();
        if (!savePostDraftLocally(scope)) throw new Error("本地快照未保存，未写入仓库");
        const submittedRevision = readDraftStore().drafts[scope]?.revision || "";
        saveGitHubDraft();
        const savedSha = await adminService.savePostVersion(path, markdown, `post: update ${slug}/${lang}`, token, branch, expected?.sha ?? null);

        // 保存返回时仍在编辑原稿：先处理等待中的输入，再比较持久化版本。
        let sameEditor = epoch === editorEpoch && scope === activeDraftScope && branch === getBranch() && token === getToken();
        let localSaveFailed = false;
        if (sameEditor) {
          try { savePendingEditorDraft(); } catch { localSaveFailed = true; }
          // 若保存期间改了路径，不替换编辑归属，但仍保留新输入。
          sameEditor = sameEditor && target.slug === (document.getElementById("post-slug") as HTMLInputElement | null)?.value &&
            target.lang === (document.getElementById("post-lang") as HTMLSelectElement | null)?.value;
        }
        const store = readDraftStore();
        const savedDraft = store.drafts[scope];
        const hasNewerEdit = !!savedDraft && savedDraft.revision !== submittedRevision;
        const nextScope = getPostDraftScope(path, branch);
        if (!localSaveFailed && submittedRevision && savedDraft?.revision === submittedRevision) {
          delete store.drafts[scope];
          localSaveFailed = !writeDraftStore(store, true);
        }
        if (sameEditor && !localSaveFailed) {
          if (scope !== nextScope && hasNewerEdit) {
            // 不覆盖目标恢复点；无法安全迁移时保留原草稿并提示。
            if (store.drafts[nextScope] || savedDraft.revision !== lastEditorDraftRevision) localSaveFailed = true;
            else {
              store.drafts[nextScope] = { ...savedDraft, baseSha: savedSha || VERSION_UNKNOWN };
              delete store.drafts[scope];
              localSaveFailed = !writeDraftStore(store);
            }
          }
          if (scope === nextScope && hasNewerEdit && savedDraft.baseSha === expected?.sha &&
              savedDraft.revision === lastEditorDraftRevision) {
            store.drafts[scope] = { ...savedDraft, baseSha: savedSha || VERSION_UNKNOWN };
            localSaveFailed = !writeDraftStore(store, true);
          }
          if (!localSaveFailed) {
            activePostVersion = { path, branch, sha: savedSha };
            if (scope !== nextScope) editorEpoch += 1;
            setActiveDraftScope(nextScope);
            if (getSelectedPostPath() === selectedPath) setSelectedPostPath(path);
          }
        }
        lastPublication = savedSha ? { path, sha: savedSha } : undefined;
        if (verifyButton) verifyButton.hidden = !lastPublication;
        void loadPostList();
        setMsg(
          msgEl,
          localSaveFailed
            ? `仓库已提交 ${path}，但未能同步本地草稿；请先复制当前正文或重试草稿保存`
            : hasNewerEdit
              ? `已提交 ${path}；请求期间的新修改仍保留在本地草稿`
              : lastPublication
                ? `已提交，等待部署：${path}（点击「检查是否已上线」核验）`
                : `已提交：${path}。仓库响应缺少文章版本，暂时无法核验部署`,
          localSaveFailed,
        );
      } catch (error) {
        setMsg(msgEl, `提交失败：${String(error)}。本地草稿仍在，可直接重试`, true);
      }
    });
  });

  // ===== 危险操作：自定义确认框 + 单次提交整目录删除 =====
  let deleteController: ModalController | null = null;
  let pendingDeleteTask: {
    paths: string[];
    action: (_paths: string[]) => Promise<void>;
    onError: (_error: unknown) => void;
    branch?: string;
  } | null = null;
  let deleteScanId = 0;

  const openDeleteDialog = (
    trigger: HTMLElement | null,
    paths: string[],
    description: string,
    action: (_paths: string[]) => Promise<void>,
    onError: (_error: unknown) => void = () => {},
    branch = "",
  ) => {
    const dialog = document.getElementById("delete-confirm-dialog");
    if (!(dialog instanceof HTMLElement)) {
      if (window.confirm(`${description}（分支 ${branch}）\n${paths.join("\n")}`)) void action(paths).catch(onError);
      return;
    }
    const title = dialog.querySelector("#delete-confirm-title");
    const desc = dialog.querySelector("#delete-confirm-desc");
    const list = dialog.querySelector("#delete-confirm-files");
    const cancelBtn = dialog.querySelector("#delete-confirm-cancel");
    const okBtn = dialog.querySelector("#delete-confirm-ok");
    const backdrop = dialog.querySelector("[data-delete-cancel]");
    if (!(desc instanceof HTMLElement) || !(okBtn instanceof HTMLButtonElement) || !(cancelBtn instanceof HTMLButtonElement)) return;

    // 每次打开都替换整份任务，确认时只读取这一次的路径与回调
    pendingDeleteTask = { paths: [...paths], action, onError, branch };
    if (title) title.textContent = paths.length > 1 ? "确认删除整个目录" : "确认删除文章文件";
    desc.textContent = `${description}${branch ? `（分支 ${branch}）` : ""}。共 ${paths.length} 个文件，取消不会产生任何改动。`;
    if (list instanceof HTMLElement) {
      list.replaceChildren();
      paths.slice(0, 30).forEach((path) => {
        const li = document.createElement("li");
        li.textContent = path;
        list.appendChild(li);
      });
      if (paths.length > 30) {
        const li = document.createElement("li");
        li.textContent = `……以及另外 ${paths.length - 30} 个文件`;
        list.appendChild(li);
      }
    }

    if (!deleteController) {
      deleteController = createModalController(dialog, {
        scrollLockKey: "delete-confirm",
        initialFocus: () => cancelBtn, // 默认聚焦取消
      });
    }
    if (!dialog.dataset.bound) {
      cancelBtn.addEventListener("click", () => deleteController?.close());
      backdrop?.addEventListener("click", () => deleteController?.close());
      okBtn.addEventListener("click", async () => {
        const task = pendingDeleteTask;
        deleteController?.close();
        if (!task) return;
        if (task.branch && task.branch !== getBranch().trim()) {
          task.onError(`删除已取消：确认时的分支是 ${task.branch}，当前已切换到 ${getBranch().trim()}，请重新扫描`);
          return;
        }
        try {
          await runExclusive(okBtn, () => task.action(task.paths));
        } catch (error) {
          task.onError(error);
        }
      });
      dialog.dataset.bound = "1";
    }
    deleteController.open(trigger);
  };

  const requestDelete = async (event: Event, directory: boolean) => {
    const trigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    const msgEl = document.getElementById("post-msg");
    const request = ++deleteScanId;
    pendingDeleteTask = null;
    deleteController?.close();
    try {
      savePendingEditorDraft();
      const target = editorTargetSnapshot();
      const { token, branch } = target;
      const version = activePostVersion;
      if (!token || !version || version.branch !== branch || (target.selectedPath && target.selectedPath !== version.path)) {
        throw new Error("请先载入要删除的文章，再确认删除范围");
      }
      const path = directory ? version.path.slice(0, version.path.lastIndexOf("/")) : version.path;
      setMsg(msgEl, "正在扫描待删除版本…");
      const snapshot = await adminService.scanDeleteSnapshot(path, directory, token, branch);
      if (request !== deleteScanId) return;
      assertEditorTargetUnchanged(target);
      if (snapshot.paths.length === 0) throw new Error(`未找到待删除文件：${path}`);
      openDeleteDialog(
        trigger,
        snapshot.paths,
        `删除${directory ? "目录" : "文件"} ${path}（版本 ${snapshot.commitSha.slice(0, 12)}；本地草稿保留）`,
        async () => {
          if (request !== deleteScanId) throw new Error("删除确认已失效，请重新扫描");
          assertEditorTargetUnchanged(target);
          setMsg(msgEl, "正在提交已确认的删除…");
          await adminService.deleteFilesBatch(snapshot, `post: delete ${path}`, token, () => assertEditorTargetUnchanged(target));
          await loadPostList();
          setMsg(msgEl, `已提交删除：${path}（分支 ${branch}），本地草稿已保留`);
        },
        (error) => setMsg(msgEl, `删除未确认完成：${String(error)}。请重新扫描，不会逐文件续删`, true),
        branch,
      );
    } catch (error) {
      if (request === deleteScanId) setMsg(msgEl, String(error), true);
    }
  };
  document.getElementById("delete-post-btn")?.addEventListener("click", (event) => void requestDelete(event, false));
  document.getElementById("delete-post-all-btn")?.addEventListener("click", (event) => void requestDelete(event, true));
}
