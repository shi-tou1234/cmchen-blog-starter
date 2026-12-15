/**
 * 后台「站点设置」面板事件：读取/保存关于页文案与时间线、个人介绍、关于特质、工具栏链接、
 * 联系方式、博客指南、站点信息、首页封面签名等。
 * 配置实际存放在 src/data/*.ts 与 src/content/spec/about/*.md，这里把表单输入转成对应源码再经 GitHub API 提交。
 */
import {
  setMsg,
  getToken,
  getBranch,
  getFileMeta,
  upsertFile,
  uploadAboutMusicFile,
  decodeFileContent,
  parseAboutPersonalFromTs,
  buildAboutPersonalTs,
  parseAboutProfileFromTs,
  buildAboutProfileTs,
  parseToolsLinksFromTs,
  buildToolsLinksTs,
  parseBlogGuideContentFromTs,
  buildBlogGuideContentTs,
  parseHeaderContactFromTs,
  buildHeaderContactTs,
  parseSiteInfoFromTs,
  buildSiteInfoTs,
  parseHomeCoverSignaturesFromTs,
  buildHomeCoverSignaturesTs,
} from "./core";
import {
  ABOUT_PERSONAL_PATH,
  ABOUT_PROFILE_PATH,
  ABOUT_SPEC_PATH_PREFIX,
  BLOG_GUIDE_CONTENT_PATH,
  HEADER_CONTACT_PATH,
  SITE_INFO_PATH,
  HOME_COVER_PATH,
} from "./constants";

// ===== Data conversion helpers =====

/** 站点时间线对象数组 → 文本域格式：每行「日期|内容」 */
function timelineToTextarea(items: { date?: string; content?: string[] }[]) {
  if (!Array.isArray(items)) return "";
  const lines: string[] = [];
  for (const item of items) {
    const date = String(item?.date || "").trim();
    const contents = Array.isArray(item?.content) ? item!.content : [String(item?.content || "").trim()];
    for (const c of contents) {
      const text = String(c || "").trim();
      if (date && text) lines.push(`${date}|${text}`);
    }
  }
  return lines.join("\n");
}

/** 文本域「日期|内容」多行 → 时间线数组，同一天的多条内容合并到同一项的 content 数组 */
function textareaToTimeline(raw: string) {
  const lines = String(raw || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const grouped = new Map<string, string[]>();
  const order: string[] = [];

  for (const line of lines) {
    const [date, ...rest] = line.split("|");
    const d = String(date || "").trim();
    const c = rest.join("|").trim();
    if (!d || !c) continue;
    if (!grouped.has(d)) {
      grouped.set(d, []);
      order.push(d);
    }
    grouped.get(d)!.push(c);
  }

  return order.map((date) => ({ date, content: grouped.get(date)! }));
}

/** 音乐曲目数组 → 文本域格式：每行「标题|歌手|URL」 */
function musicToTextarea(items: { title?: string; artist?: string; url?: string }[]) {
  if (!Array.isArray(items)) return "";
  return items
    .map((item) => `${String(item?.title || "").trim()}|${String(item?.artist || "").trim()}|${String(item?.url || "").trim()}`)
    .filter((line) => !line.startsWith("||"))
    .join("\n");
}

/** 文本域「标题|歌手|URL」多行 → 曲目数组，丢弃缺少标题或 URL 的行 */
function textareaToMusic(raw: string) {
  return String(raw || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [title, artist, ...rest] = line.split("|");
      return { title: String(title || "").trim(), artist: String(artist || "").trim(), url: rest.join("|").trim() };
    })
    .filter((item) => item.title && item.url);
}

/** 规整旅行城市列表：支持字符串简写或对象，只保留已到访项，去重后按省份/城市排序 */
function normalizeTravelCities(items: any[]) {
  if (!Array.isArray(items)) return [];
  const map = new Map<string, { province: string; city: string; visited: boolean }>();
  items.forEach((item) => {
    if (!item) return;
    if (typeof item === "string") {
      const text = item.trim();
      if (!text) return;
      map.set(`${text.toLowerCase()}|${text.toLowerCase()}`, { province: text, city: text, visited: true });
      return;
    }
    const visited = item?.visited !== false;
    if (!visited) return;
    const province = String(item?.province || item?.parent || item?.city || item?.name || "").trim();
    const city = String(item?.city || item?.name || item?.province || "").trim();
    if (!province && !city) return;
    const finalProvince = province || city;
    const finalCity = city || province;
    const key = `${finalProvince.toLowerCase()}|${finalCity.toLowerCase()}`;
    map.set(key, { province: finalProvince, city: finalCity, visited: true });
  });
  return Array.from(map.values()).sort((a, b) => {
    const byProvince = a.province.localeCompare(b.province, "zh-Hans-CN", { sensitivity: "base" });
    if (byProvince !== 0) return byProvince;
    return a.city.localeCompare(b.city, "zh-Hans-CN", { sensitivity: "base" });
  });
}

function travelCitiesToStorage(items: any[]) {
  return JSON.stringify(normalizeTravelCities(items));
}

function storageToTravelCities(raw: string) {
  const text = String(raw || "").trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    return normalizeTravelCities(parsed);
  } catch {
    const fallback = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [province, , , visitedText] = line.split("|");
        return {
          province: String(province || "").trim(),
          city: String(province || "").trim(),
          visited: visitedText === "1" || /^true$/i.test(String(visitedText || "")),
        };
      })
      .filter((item) => item.province);
    return normalizeTravelCities(fallback);
  }
}

// ===== Event handler initialization =====

interface SettingFiles {
  read(_path: string): Promise<string>;
  save(_path: string, _content: string, _message: string): Promise<unknown>;
}

/**
 * 为一对 load-/save- 按钮绑定统一处理流程：读取 Token/分支，提供 read/save 两个文件操作，
 * 把返回的提示写入对应提示区，出错时展示错误信息；load 按钮带 data-setting-load 供批量加载。
 */
function bindSetting(action: string, run: (_files: SettingFiles) => Promise<string>) {
  const name = action.replace(/^(load|save)-/, "");
  const button = document.getElementById(action + "-btn");
  if (!button) return;
  if (action.startsWith("load-")) button.dataset.settingLoad = "";
  button.addEventListener("click", async () => {
    const msg = document.getElementById(name + "-msg");
    try {
      const token = getToken();
      const branch = getBranch();
      if (!token) throw new Error("请先填写 GitHub Token");
      const result = await run({
        async read(path) {
          const meta = await getFileMeta(path, token, branch);
          return decodeFileContent(meta?.content || "");
        },
        save: (path, content, message) => upsertFile(path, content, message, token, branch),
      });
      setMsg(msg, result);
    } catch (error) {
      setMsg(msg, String(error), true);
    }
  });
}

function field(id: string) {
  return document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
}

// 纯文本设置只声明一次字段、控件和必填提示，加载与保存共用映射。
function bindTextSettings<K extends string>(
  name: string, label: string, path: string, message: string,
  parse: (_source: string) => Record<K, string>,
  build: (_values: Record<K, string>) => string,
  fields: Record<K, [string, string]>,
) {
  bindSetting("load-" + name, async ({ read }) => {
    const values = parse(await read(path));
    for (const key in fields) field(fields[key][0]).value = values[key] || "";
    return label + "加载成功";
  });
  bindSetting("save-" + name, async ({ save }) => {
    const values = {} as Record<K, string>;
    for (const key in fields) {
      const [id, hint] = fields[key];
      const value = field(id)?.value.trim();
      if (!value) throw new Error("请填写" + hint);
      values[key] = value;
    }
    await save(path, build(values), message);
    return label + "保存成功";
  });
}

/** 绑定后台「站点设置」区域所有加载/保存按钮与上传逻辑 */
export function initSiteSettingsHandlers() {
  // About markdown
  bindSetting("load-about-markdown", async ({ read }) => {
    const lang = (field("about-lang")?.value || "zh-cn").trim();

    const path = `${ABOUT_SPEC_PATH_PREFIX}/${lang}.md`;
    const content = await read(path);
    const input = field("about-markdown-content");

    if (input) input.value = content;
    return `已加载 ${lang} 文本`;
  });

  bindSetting("save-about-markdown", async ({ save }) => {
    const lang = (field("about-lang")?.value || "zh-cn").trim();

    const content = field("about-markdown-content")?.value || "";
    const path = `${ABOUT_SPEC_PATH_PREFIX}/${lang}.md`;
    await save(path, content, `about: update markdown ${lang}`);
    return `已保存 ${lang} 文本`;
  });

  // Timeline
  bindSetting("load-about-timeline", async ({ read }) => {
    const content = await read(ABOUT_PERSONAL_PATH);
    const parsed = parseAboutPersonalFromTs(content);

    const timelineInput = field("about-timeline-content");

    if (timelineInput) timelineInput.value = timelineToTextarea(parsed?.siteTimeline || []);
    return "网站记录加载成功";
  });

  bindSetting("save-about-timeline", async ({ read, save }) => {
    const content = await read(ABOUT_PERSONAL_PATH);
    const parsed = parseAboutPersonalFromTs(content);
    parsed.siteTimeline = textareaToTimeline(field("about-timeline-content")?.value || "");

    const nextContent = buildAboutPersonalTs(parsed);
    await save(ABOUT_PERSONAL_PATH, nextContent, "about: update site timeline");
    return "网站记录保存成功";
  });

  // About personal
  bindSetting("load-about-personal", async ({ read }) => {
    const content = await read(ABOUT_PERSONAL_PATH);
    const parsed = parseAboutPersonalFromTs(content);

    const introEl = field("about-personal-intro");

    const musicEl = field("about-personal-music");

    const travelEl = field("about-personal-travel-cities");

    if (introEl) introEl.value = parsed?.intro || "";
    if (musicEl) musicEl.value = musicToTextarea(parsed?.musicTracks || []);
    if (travelEl) {
      travelEl.value = travelCitiesToStorage(parsed?.travelCities || []);
      document.dispatchEvent(new CustomEvent("travel-map-refresh", {
        detail: { inputId: "about-personal-travel-cities" },
      }));
    }
    return "关于我的一些事情加载成功";
  });

  bindSetting("save-about-personal", async ({ read, save }) => {
    const content = await read(ABOUT_PERSONAL_PATH);
    const parsed = parseAboutPersonalFromTs(content);

    parsed.intro = field("about-personal-intro")?.value.trim() || "";
    parsed.musicTracks = textareaToMusic(field("about-personal-music")?.value || "");
    parsed.travelCities = storageToTravelCities(field("about-personal-travel-cities")?.value || "[]");

    const nextContent = buildAboutPersonalTs(parsed);
    await save(ABOUT_PERSONAL_PATH, nextContent, "about: update personal block");
    return "关于我的一些事情保存成功";
  });

  // Upload about music
  document.getElementById("upload-about-music-btn")?.addEventListener("click", async () => {
    const msgEl = (document.getElementById("about-personal-msg") as HTMLElement | null);

    try {
      const token = getToken();
      const branch = getBranch();
      const fileInput = document.querySelector<HTMLInputElement>("#about-music-files");
      const files = fileInput?.files;
      if (!token) throw new Error("请先填写 GitHub Token");
      if (!files || files.length === 0) throw new Error("请先选择 MP3 文件");

      const musicTextarea = field("about-personal-music");

      let appended = 0;
      for (const file of files) {
        const isMp3 = file.type === "audio/mpeg" || /\.mp3$/i.test(file.name);
        if (!isMp3) continue;
        const uploaded = await uploadAboutMusicFile({ file, token, branch });
        const title = uploaded.name.replace(/\.mp3$/i, "");
        const line = `${title}|Unknown Artist|${uploaded.url}`;
        if (musicTextarea) {
          const current = musicTextarea.value.trim();
          musicTextarea.value = current ? `${current}\n${line}` : line;
        }
        appended += 1;
      }

      const countEl = document.getElementById("about-music-files-count");

      if (fileInput) fileInput.value = "";
      if (countEl) countEl.textContent = "未选择文件";

      if (appended === 0) throw new Error("所选文件中没有可上传的 MP3");
      setMsg(msgEl, `已上传 ${appended} 个 MP3，并追加到音乐列表。请点击"保存"写入关于页配置。`);
    } catch (error) {
      setMsg(msgEl, String(error), true);
    }
  });

  // About profile
  bindTextSettings("about-profile", "关于特质", ABOUT_PROFILE_PATH, "about: update profile",
    parseAboutProfileFromTs, buildAboutProfileTs, {
      mbti: ["about-mbti", " MBTI"],
      mbtiLink: ["about-mbti-link", " MBTI 介绍链接"],
      major: ["about-major", "所学专业"],
      majorLink: ["about-major-link", "专业百科链接"],
      recentDoing: ["about-recent-doing", "最近在做"],
      recentReading: ["about-recent-reading", "最近读书"],
    });

  // Tools links
  bindSetting("load-tools-links", async ({ read }) => {
    const path = "src/data/tools-links.ts";
    const content = await read(path);
    const links = parseToolsLinksFromTs(content);
    field("tools-links-content").value = JSON.stringify(links, null, 2);
    return "工具链接加载成功";
  });

  bindSetting("save-tools-links", async ({ save }) => {
    const raw = field("tools-links-content")?.value || "[]";

    const links = JSON.parse(raw);
    if (!Array.isArray(links)) throw new Error("工具链接内容必须是 JSON 数组");

    links.forEach((item: any, index: number) => {
      if (typeof item?.name !== "string" || typeof item?.url !== "string" || typeof item?.icon !== "string" || typeof item?.description !== "string") {
        throw new Error(`第 ${index + 1} 条工具链接格式不正确`);
      }
      if (item.color !== undefined && typeof item.color !== "string") {
        throw new Error(`第 ${index + 1} 条工具链接的 color 字段必须是字符串`);
      }
    });

    const path = "src/data/tools-links.ts";
    const content = buildToolsLinksTs(links);
    await save(path, content, "tools: update links");
    return "工具链接保存成功";
  });

  // Insert tools link template
  document.getElementById("insert-tools-link-template-btn")?.addEventListener("click", () => {
    const msgEl = (document.getElementById("tools-links-msg") as HTMLElement | null);

    try {
      const textarea = document.getElementById("tools-links-content") as HTMLTextAreaElement | null;
      const raw = (textarea?.value || "[]").trim();
      const links = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(links)) throw new Error("工具链接内容必须是 JSON 数组");

      links.push({
        name: "示例工具名",
        url: "https://example.com",
        icon: "fa6-solid:link",
        description: "请填写工具描述",
        color: ""
      });

      if (textarea) textarea.value = JSON.stringify(links, null, 2);
      setMsg(msgEl, "已插入工具链接模板，请修改后点击保存");
    } catch (error) {
      setMsg(msgEl, String(error), true);
    }
  });

  // Color picker
  function getGradientFromSliders() {
    const hue = parseInt(field("color-hue-slider")?.value || "235");
    const sat = parseInt(field("color-sat-slider")?.value || "45");
    const light = parseInt(field("color-light-slider")?.value || "46");
    const hue2 = (hue + 40) % 360;
    const light2 = Math.max(25, Math.min(60, light - 4));
    const sat2 = Math.max(20, Math.min(70, sat - 3));
    return `linear-gradient(-45deg, hsl(${hue}, ${sat}%, ${light}%) 0%, hsl(${hue2}, ${sat2}%, ${light2}%) 100%)`;
  }

  const presets = document.querySelectorAll<HTMLElement>(".gradient-preset-btn");
  function showGradient(gradient: string, selected?: HTMLElement) {
    const preview = document.getElementById("color-preview");
    const text = document.getElementById("color-preview-text");
    if (preview) preview.style.background = gradient;
    if (text) text.textContent = gradient;
    for (const btn of presets) btn.style.borderColor = btn === selected ? "var(--link-color)" : "transparent";
  }

  for (const channel of ["hue", "sat", "light"]) {
    field("color-" + channel + "-slider")?.addEventListener("input", () => showGradient(getGradientFromSliders()));
  }
  for (const btn of presets) {
    btn.addEventListener("click", () => {
      if (btn.dataset.grad) showGradient(btn.dataset.grad, btn);
    });
  }

  document.getElementById("apply-gradient-btn")?.addEventListener("click", function() {
    const textarea = document.getElementById("tools-links-content") as HTMLTextAreaElement | null;
    if (!textarea) return;
    const gradText = document.getElementById("color-preview-text")?.textContent || "";
    if (!gradText) return;

    const raw = textarea.value;
    if (!raw.trim()) {
      setMsg(document.getElementById("tools-links-msg"), "请先在文本框中输入 JSON 数据", true);
      return;
    }

    let links: any[];
    try {
      links = JSON.parse(raw);
      if (!Array.isArray(links)) throw new Error("not array");
    } catch {
      setMsg(document.getElementById("tools-links-msg"), "JSON 解析失败，请检查格式", true);
      return;
    }

    // 只数外层数组的分隔符，跳过字符串及嵌套对象，保留原始光标偏移。
    let depth = 0;
    let targetIndex = 0;
    for (const token of raw.matchAll(/"(?:\\.|[^"\\])*"|[{}[\],]/g)) {
      if (token.index >= textarea.selectionStart) break;
      switch (token[0]) {
        case "[": case "{": depth++; break;
        case "]": case "}": depth--; break;
        case ",": if (depth === 1) targetIndex++; break;
      }
    }

    if (!links[targetIndex] || typeof links[targetIndex] !== "object" || Array.isArray(links[targetIndex])) {
      setMsg(document.getElementById("tools-links-msg"), "未找到可应用颜色的条目", true);
      return;
    }

    links[targetIndex].color = gradText;
    textarea.value = JSON.stringify(links, null, 2);
    setMsg(document.getElementById("tools-links-msg"), `已将颜色应用到第 ${targetIndex + 1} 条「${links[targetIndex].name}」`);
  });

  // Header contact
  bindTextSettings("header-contact", "联系方式", HEADER_CONTACT_PATH, "header: update contact links",
    parseHeaderContactFromTs, buildHeaderContactTs, {
      githubUrl: ["header-github", " GitHub 首页链接"],
      email: ["header-email", "邮箱地址"],
    });

  // Blog guide
  bindSetting("load-blog-guide", async ({ read }) => {
    const content = await read(BLOG_GUIDE_CONTENT_PATH);
    const guide = parseBlogGuideContentFromTs(content);

    field("blog-guide-zh-title").value = guide?.["zh-cn"]?.title || "";
    field("blog-guide-zh-subtitle").value = guide?.["zh-cn"]?.subtitle || "";
    field("blog-guide-zh-items").value = (guide?.["zh-cn"]?.items || []).join("\n");

    field("blog-guide-en-title").value = guide?.en?.title || "";
    field("blog-guide-en-subtitle").value = guide?.en?.subtitle || "";
    field("blog-guide-en-items").value = (guide?.en?.items || []).join("\n");
    return "博客介绍弹窗内容加载成功";
  });

  bindSetting("save-blog-guide", async ({ save }) => {
    const zhTitle = field("blog-guide-zh-title")?.value.trim() || "";
    const zhSubtitle = field("blog-guide-zh-subtitle")?.value.trim() || "";
    const zhItems = (field("blog-guide-zh-items")?.value || "").split(/\r?\n/).map((line: string) => line.trim()).filter(Boolean);

    const enTitle = field("blog-guide-en-title")?.value.trim() || "";
    const enSubtitle = field("blog-guide-en-subtitle")?.value.trim() || "";
    const enItems = (field("blog-guide-en-items")?.value || "").split(/\r?\n/).map((line: string) => line.trim()).filter(Boolean);

    if (!zhTitle || !zhSubtitle || zhItems.length === 0) throw new Error("请完整填写中文弹窗内容");
    if (!enTitle || !enSubtitle || enItems.length === 0) throw new Error("请完整填写英文弹窗内容");

    const content = buildBlogGuideContentTs({
      "zh-cn": { title: zhTitle, subtitle: zhSubtitle, items: zhItems },
      en: { title: enTitle, subtitle: enSubtitle, items: enItems },
    });

    await save(BLOG_GUIDE_CONTENT_PATH, content, "guide: update blog guide content");
    return "博客介绍弹窗内容保存成功";
  });

  // Site info（标题/标语/创建时间）
  bindTextSettings("site-info", "站点信息", SITE_INFO_PATH, "site: update site info",
    parseSiteInfoFromTs, buildSiteInfoTs, {
      title: ["site-info-title", "站点标题"],
      slogan: ["site-info-slogan", "网站标语"],
      createdAt: ["site-info-created-at", "创建时间（格式 YYYY-MM-DD）"],
    });

  // 首页签名（打字机）
  bindSetting("load-home-cover", async ({ read }) => {
    const content = await read(HOME_COVER_PATH);
    const signatures = parseHomeCoverSignaturesFromTs(content);
    const textarea = document.getElementById("home-cover-signatures") as HTMLTextAreaElement | null;
    if (textarea) textarea.value = signatures.join("\n");
    return "首页签名加载成功";
  });

  bindSetting("save-home-cover", async ({ save }) => {
    const textarea = document.getElementById("home-cover-signatures") as HTMLTextAreaElement | null;
    const lines = (textarea?.value || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length === 0) throw new Error("请至少填写一条签名");

    const content = buildHomeCoverSignaturesTs(lines);
    await save(HOME_COVER_PATH, content, "cover: update home signatures");
    return `首页签名保存成功（${lines.length} 条）`;
  });
}

// 统一加载入口：触发所有设置模块的"加载"按钮，登录后自动调用
export function loadAllSiteSettings() {
  const token = getToken();
  if (!token) return;
  document.querySelectorAll<HTMLButtonElement>('button[data-setting-load]').forEach(button => button.click());
}
