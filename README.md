# cmchen-blog-starter

**cmchen-blog 的初始化版本（Starter）** —— 功能齐全、内容为空，克隆即可开始搭建你的博客。

博客在线预览：<https://shi-tou1234.github.io/cmchen-blog-starter/>

后台在线预览：<https://shi-tou1234.github.io/cmchen-blog-starter/admin/>


## 功能特性

### 核心博客功能
- **Markdown 文章管理**：基于 Astro Content Collections，支持 Frontmatter 元数据
- **文章分类与标签**：灵活的分类体系，支持多级分类和标签
- **归档页面**：按时间线展示所有文章，支持按归档筛选浏览
- **RSS 订阅**：自动生成 RSS feed（`/rss.xml`），支持 RSS 阅读器订阅
- **阅读进度条** 与 **阅读时间估算**
- **文章置顶**：支持重要文章置顶展示

### 界面与交互
- **响应式设计**：适配桌面端、平板和移动端
- **主题系统**：明亮（暖纸色）/ 暗黑（暖深色）/ 跟随系统三种模式，切换时以按钮为圆心的圆形揭示过渡，尊重 `prefers-reduced-motion`
- **字号调节**：正文字号 80%–150% 滑杆调节，偏好写入 localStorage；调整时以阅读线上的可见段落为锚点保持阅读位置，菜单支持 Esc 退出
- **公式推导浮层**：桌面悬停或键盘聚焦、移动端点按公式弹出推导过程；Esc 或点击外部关闭，长推导在浮层内滚动不遮挡公式
- **文章列表**：单列卡片，封面与文字共享连续画面，桌面端偶数张镜像、图文左右交替，手机端保持上图下文；封面按 610 / 768 / 1200 三档候选图输出，首屏两张直接绘制并提高抓取优先级，其余懒加载、错峰入场；无封面或图片加载失败时收拢为纯文字卡片；分类与封面解析统一在列表层完成，卡片组件只负责渲染
- **移动归档**：标题正常换行、两行摘要直接显示，点击文章进入阅读；桌面保留悬停展开摘要，大屏触摸设备同样常显摘要
- **阅读进度**：文章顶部进度条、浮动按钮进度环和目录百分比共用同一份滚动数据。图片加载或字号调整改变正文高度时，进度自动更新。
- **文章目录**：手机首次展开目录时生成列表，横屏达到 768px 后启用平板或桌面目录。两套目录共用正文标题和锚点，切换章节时只更新前后两个条目的高亮。
- **沉浸阅读**：文章页双击正文进入全屏阅读模式
- **全文搜索**：基于 Pagefind 的本地搜索，带搜索历史与 `/`、`Ctrl/Cmd+K` 快捷键，无结果时引导浏览全部归档
- **动效**：Astro View Transitions 页面过渡、基于 IntersectionObserver 的卡片入场动画，弹层退场与按压手感统一，不做常驻背景动画

### 高级功能
- **数学公式渲染**：完整支持 LaTeX（KaTeX）与 Typst 公式
- **自定义 Markdown 组件**：音乐卡片、GitHub 卡片、引用块、推导过程浮层、提示框（Note / Tip / Important / Caution / Warning）
- **自定义行内与块语法**：下划线、剧透模糊、彩虹文字、拼音注音、脚注、引用卡片
- **代码高亮**：Shiki 语法高亮
- **分享按钮**：文章页一键复制链接，便于分享
- **社交分享卡片**：完整的 Open Graph / Twitter Card 支持，分享到社交平台时展示标题、描述与封面预览图
- **评论加载状态**：Giscus 评论加载中显示提示，加载失败时提供「重新加载」按钮
- **搜索空状态引导**：无结果时给出「换个关键词试试」提示与「浏览全部归档」入口
- **相关阅读**：文末（评论前）列出最多 4 篇同分类文章
- **界面文案**：中文文案集中在 `src/i18n/language/zh-cn.ts`，键名与插值参数由 TypeScript 检查

### 自定义 Markdown 语法

在标准 Markdown 与 GFM 之上，支持以下自定义语法（样式可嵌套，如 `!!==模糊彩虹==!!`）：

| 语法 | 效果 |
| --- | --- |
| `++文本++` | 下划线 |
| `!!文本!!` | 模糊/剧透遮蔽，悬停或点击后清晰 |
| `==文本==` | 彩虹文字 |
| `{汉字}(hàn\|zì)` | 拼音注音（ruby），支持逐字 `\|` 分隔 |
| `[^1]` | 脚注，文末自动生成编号列表并支持跳回 |
| `:::quote` | 引用卡片，`<right>—— 出处</right>` 右对齐落款 |
| `:::note` / `:::tip` / `:::important` / `:::warning` / `:::caution` | 提示框，支持自定义标题 |
| `:::derivation` | 推导容器（hover 浮层展示） |
| `::music{id="歌曲ID"}` | 音乐卡片 |
| `::github{repo="用户名/仓库名"}` | GitHub 仓库卡片 |
| `$...$` / `$$...$$` | KaTeX 数学公式 |
| ` ```typst ` 代码块 | Typst 公式/图形渲染（typst.ts） |

### 管理后台
- **GitHub 集成**：通过 GitHub API 在线管理文章
- **文章管理**：在线创建、编辑、删除文章；列表与分类加载按目录树版本复用，刷新时只重读新增或改动的正文
- **站点设置**：动态修改标题、头像、签名、关于、工具栏链接等
- **安全配置**：JSON 文件访问密码保护
- **数据导出**、**文章实时预览与回填**、**PDF 转图片**、**文件上传**

### 数据可视化
- **旅行地图**：中国省份 / 城市访问标记（ECharts）
- **Git 提交热力图**：GitHub 贡献图风格的提交频率可视化

## 技术栈

- [Astro](https://astro.build) + Tailwind CSS + TypeScript
- KaTeX / Typst 数学渲染、Shiki 代码高亮、Pagefind 搜索
- ECharts 地图、Giscus 评论
- pnpm 包管理器

## 快速开始

```bash
# 1. 安装依赖
pnpm install

# 2. 本地开发（http://localhost:4321）
pnpm dev

# 3. 新建文章（生成 src/content/blog/<目录名>/zh-cn.md）
pnpm newpost <目录名>

# 4. 构建生产版本（含 Pagefind 索引）
pnpm build

# 5. 本地预览构建产物
pnpm preview

# 其他：pnpm check（类型检查）、pnpm lint（ESLint）、pnpm format（Prettier）
# 在 Node.js 24 下运行后台 Markdown 读写回归测试
pnpm test:posts
# 后台列表版本缓存与增量刷新测试
node --test script/post-summaries.test.mjs
```

## 目录结构（节选）

```text
src/
├── components/       # 组件（header/ 头部、control/ 交互控件、admin/ 后台、misc/ 杂项）
├── content/blog/     # 文章（Content Collections，每篇一个目录 + 语言 md）
├── data/             # 关于页时间轴在 about-personal.ts 的 siteTimeline 中，按日期从早到晚追加
├── layouts/          # 布局（Layout / MainPageLayout）
├── pages/            # 路由（首页、文章、归档、关于、工具栏、admin、404）
├── plugins/          # remark/rehype 插件（自定义样式、卡片、Typst 等）
├── styles/           # 全局样式与主题变量（variables.css / markdown.css 等）
└── utils/            # 工具函数（含后台 admin/ 逻辑）
```

## 切页与滚动维护

- 正文段落与卡片由 [reveal.ts](src/utils/reveal.ts) 统一驱动入场，`data-card-reveal` 元素进入视口时淡入，正文标题定位仍按入场前的布局位置计算。引用字体在 [variables.css](src/styles/variables.css) 的 `--font-quote` 中配置，优先使用本机的霞鹜字体，再回退到系统楷体。
- [动效时长和曲线](src/styles/motion.css)由前台和后台共用。按钮按下 80ms，常规反馈 120ms，面板进入 180ms、退出 140ms，列表移位 240ms。拖动和[阅读进度环](src/components/control/ReadingRing.astro)直接跟随输入。新增脚本动画时也要检查系统的“减少动态效果”设置。
- [Markdown 信息卡](src/utils/markdown-cards.ts)在距离视口 800px 内请求元数据。同页相同地址共用一次请求，超时或离开页面时取消。禁用脚本时仍可打开原始链接。修改卡片插件后可运行 `pnpm test:cards`，若本地预览仍使用旧的文章缓存，运行 `pnpm exec astro sync --force` 再构建。
- [切页排版](src/utils/navigation-preload.ts)在过渡结束后从页尾逐帧恢复屏外内容，文章每帧 2 块，其他页面每帧 4 块。历史前进或后退、带锚点的导航及减弱动效模式跳过延迟排版。点击目录、页内链接或归档筛选时立即恢复剩余内容。
- [滚动状态](src/utils/scroll.ts)由 `onPageScroll` 每帧统一分发。组件在 [onPageScoped](src/utils/page-lifecycle.ts) 中订阅，读取 `y`、`max`、`ratio` 或 `percent`。页面交换前清空订阅。正文尺寸变化由 `ResizeObserver` 触发重新测量，窗口缩放时也会刷新。
- [目录标题](src/utils/post-toc.ts)按正文元素缓存。手机与桌面共用 768px 分界，修改时一并核对 [MobileFab](src/components/control/MobileFab.astro) 和 [PostToc](src/components/control/PostToc.astro)。
- [后台列表缓存](src/utils/admin/post-summaries.ts)按路径与目录树 blob SHA 复用显示字段，只有版本变化的文章才重读正文；Contents API 或 CDN 兜底没有 SHA 时不缓存。缓存只在内存中，不保存正文与凭据。改完后运行 `node --test script/post-summaries.test.mjs`。
- [字号调节](src/components/control/FontSizeControl.astro)以阅读线上的可见块为锚点（`elementsFromPoint`）。普通文章随拖动更新正文。超过 160 个顶层元素或 60 个 KaTeX 公式时，拖动只更新样字和百分比，松手后统一排版并校正阅读位置。换页 `before-swap` 时中止旧页监听。[公式推导浮层](src/components/misc/DerivationPopup.astro)区分 `:focus-visible` 与点按，悬停与失焦统一走延迟收起，长推导在浮层内滚动。图片预览的键盘监听挂在 `pageSignal()` 上，换页自动释放。

修改后用生产构建检查普通文章和公式长文。分别测试切页后静置与立即滚动，检查目录跳转、返回恢复、横竖屏切换和回顶。停在文章中段调整字号，确认顶部进度条与当前可见的进度控件同步更新。

## 填充你的内容

本版本已删除所有个人内容，以下路径即为你需要填充内容的地方。

| 内容 | 位置 | 说明 |
| --- | --- | --- |
| **博客文章** | `src/content/blog/<slug>/zh-cn.md` | 每篇文章一个目录，正文为 Markdown。可用 `pnpm newpost <目录名>` 生成，也可通过后台在线创建 |
| **关于页 · 自我介绍** | `src/content/spec/about/zh-cn.md` | 关于页顶部的介绍文案 |
| **关于页 · 个人资料** | `src/data/about-profile.ts` | MBTI、专业、最近在做、最近读书等 |
| **关于页 · 个性化内容** | `src/data/about-personal.ts` | 个人简介、站点时间轴、音乐列表、旅行城市标记 |
| **工具栏链接** | `src/data/tools-links.ts` | 工具栏页展示的常用工具 / 网站卡片 |
| **页头联系方式** | `src/data/header-contact.ts` | GitHub 主页与邮箱（用于页头复制邮箱等交互） |
| **音乐文件** | `public/music/` | 音乐播放器的音频文件，配合 `about-personal.ts` 的 `musicTracks` 使用 |
| **站点信息** | `src/data/site-info.ts`、`src/data/home-cover.ts` | 站点标题、标语、创建时间（已运行天数起点）、首页打字机签名（留空则显示副标题） |

> **文章封面**：`pnpm dev` / `pnpm build` 会自动执行 `script/ensure-post-covers.mjs`，为没有封面的文章按内容 ID 生成唯一文件名 `public/covers/<hash>.webp`。新文章优先从 `script/cover-spares/` 的预留池取图，用完再回退 Pexels CDN 下载并做质量筛选；已有封面不会改变，删除文章时会清理孤儿图片与记录。

## 站点配置

站点级配置集中在 [`src/config.ts`](src/config.ts)：

```ts
import siteInfo from "./data/site-info"

export const siteConfig: SiteConfig = {
    title: siteInfo.title, // 来自 src/data/site-info.ts
    subTitle: "记录生活与学习",
    favicon: "/favicon/favicon.ico",
    pageSize: 6, // 每页文章数
    blogNavi: { enable: true }, // 文章页底部是否显示博客导航
}

export const profileConfig: ProfileConfig = {
    avatar: "assets/Motues.jpg", // 头像（相对 src 目录）
    name: "你的名字",
    description: "写一句介绍自己的话",
    indexPage: "https://shi-tou1234.github.io/cmchen-blog-starter/", // 你的主页地址
    startYear: 2026,
}

export const licenseConfig: LicenseConfig = {
    enable: true,
    name: "CC BY-NC-SA 4.0",
    url: "https://creativecommons.org/licenses/by-nc-sa/4.0/",
}

export const externalUrlsConfig: ExternalUrlsConfig = {
    githubApi: "https://api.github.com",
    githubRepo: "shi-tou1234/cmchen-blog-starter", // 你的 GitHub 仓库（owner/repo），用于后台管理与提交热力图
    giscusRepoId: "", // Giscus 评论的 repo-id（启用评论时填写）
    giscusCategoryId: "", // Giscus 评论分类 id
    geoDataVBase: "https://geo.datav.aliyun.com/areas_v3/bound", // 地图边界数据源
    geoDataVBaseLegacy: "https://geo.datav.aliyun.com/areas/bound",
}
```

部署地址在 [`astro.config.mjs`](astro.config.mjs) 中配置：

```ts
export default defineConfig({
  site: 'https://shi-tou1234.github.io',
  base: '/cmchen-blog-starter/',
  // ...
})
```

克隆后请把 `site`、`base`、`indexPage`、`githubRepo` 改成你自己的部署地址与仓库。

## 管理后台

后台入口为 `/admin`。**初始化版本默认不设密码，打开即可直接进入后台**；进入后可在「安全」页设置密码，之后登录需要密码。

### 前置：配置 GitHub 连接

后台的在线编辑（文章、站点设置、安全密码）都通过 GitHub API 写入仓库源码，需要先在 **GitHub** 页配置：

1. 到 GitHub 的 `Settings → Developer settings → Personal access tokens` 生成一个具有仓库读写权限的 Token（`Contents: Read and write`）。模板默认指向本仓库。克隆后请修改 `src/config.ts` 中的 `githubRepo`，并在后台填写你自己的 Token。
2. 在后台 **GitHub** 页填入 Token、分支名（默认 `main`），点击保存。
3. Token 只保存在浏览器本地（localStorage / sessionStorage），不会写入仓库。

> 未配置 Token 时只能「加载」，无法「保存」。

### 模块说明

#### 文章
- 在线创建、编辑、删除文章，内容存放在 `src/content/blog/<slug>/zh-cn.md`。
- 支持 Markdown、公式推导浮层、图片上传、PDF 转图片、文章实时预览与回填。
- 编辑器会在当前设备自动保存。点击「保存文章」才会提交到 GitHub。
- 勾选「保存为草稿」后，文章会以 `draft: true` 提交，正式站点构建时会跳过它。**公开仓库中的草稿源码仍然可见**。发布时取消勾选并保存，部署完成后即可在前台查看。
- 导入 Markdown 和编辑已有文章时会读取 YAML 元数据。只改正文会保留原有的草稿状态、`slugId` 和自定义字段。

#### 设置（站点信息与内容）

设置页包含多个子标签，每个模块都是「先点加载读取当前配置，修改后点保存写入仓库」：

| 子标签 | 作用 | 对应文件 |
| --- | --- | --- |
| 站点信息 | 左上角站点标题、标语、创建时间（已运行天数起点）、首页打字机签名 | `src/data/site-info.ts`、`src/data/home-cover.ts` |
| 关于页文本 | 关于页正文 Markdown | `src/content/spec/about/zh-cn.md` |
| 时间线 | 关于页「网站记录」时间轴 | `src/data/about-personal.ts` |
| 个人介绍 | 关于页个人简介、音乐列表、旅行地图城市标记 | `src/data/about-personal.ts` |
| 特质 | MBTI、专业、最近在做、最近读书 | `src/data/about-profile.ts` |
| 工具链接 | 工具栏页的常用工具 / 网站卡片 | `src/data/tools-links.ts` |
| 联系方式 | 页头 GitHub 链接与邮箱 | `src/data/header-contact.ts` |
| 博客介绍 | 手动打开的博客指南内容 | `src/data/blog-guide-content.ts` |

#### 安全
- 未设置密码时后台为开放访问，进入后页面会提示直接进入。
- 首次设置：先在「GitHub」页填好 Token，再到「安全」页直接输入新密码（至少 6 位），点「修改密码」即可（无需填写当前密码）。
- 已设置密码后：再次进入后台需要输入密码；修改密码需先填写当前密码。
- 密码以 PBKDF2-SHA256 哈希保存在 `public/admin-security.json`，请勿提交明文密码。

#### 导出
- 一键导出站点全部数据（文章、配置等），用于备份或迁移。

#### GitHub
- 配置后台使用的 GitHub Token、API 地址与分支；Token 仅保存在浏览器本地。

### 常见问题
- **保存失败 / 提示请填写 Token**：先在「GitHub」页配置 Token。
- **修改后前台没变化**：保存只是写入仓库源码，需要触发部署（推送到 main 触发 GitHub Actions）重新构建后才生效。
- **后台加载不出来内容或者无法保存**：如果使用 Watt Toolkit 加速访问 GitHub，关闭加速后重试。

## 与正式博客保持同步

本模板来自 [cmchen-blog](https://github.com/shi-tou1234/cmchen-blog)，共用同一套主题。两个仓库会各自往前跑，所以需要定期看漂移。

```bash
pnpm drift               # 列出所有差异，按改动量排序
pnpm drift -- --verbose  # 内容差异也逐条列出
pnpm drift -- --json     # 机器可读，便于接脚本
```

工具做三件事：把 `src/` 下的差异分成**主题代码**与**内容配置**（后者本来就该不同），标出每条差异是「博客多」「模板多」还是「两边都改」，并标出哪些改动涉及个人信息。

**为什么不做一键同步**：两边是双向漂移的，直接整目录覆盖会同时丢两样东西——模板里去个人化的改动被带回来，博客里没跟上的模板改进被冲掉。所以只提供审阅，合并仍需逐个文件判断。

可用 `--blog=<路径>` 和 `--starter=<路径>` 指定两个检出。

## 部署

本项目使用 GitHub Actions 自动部署到 GitHub Pages：

1. 修改 [`astro.config.mjs`](astro.config.mjs) 中的 `site` 与 `base`，改为你的实际部署地址（例如 `site: 'https://<你的用户名>.github.io'`、`base: '/<仓库名>/'`）。
2. 将代码推送到你的 GitHub 仓库。
3. 在仓库 Settings → Pages 中，将 Source 设置为 **GitHub Actions**（构建方式选择 GitHub Actions，而不是 Deploy from a branch）。
4. 推送 `main` 分支后，工作流会自动构建并部署。

## 桌面版（Electron）

本项目支持打包为三平台桌面应用（Windows / macOS / Linux）：**启动时先显示内置离线快照并探测 GitHub Pages。线上可用后，若已开始阅读，可自行决定何时切换**，中文搜索两种模式下均可用。

### GitHub Actions 自动发布（推荐）

推送 `v*` 格式的 tag 后，GitHub Actions 自动构建三平台安装包并挂上 Release：

```bash
# 打 tag 并推送 → 自动触发构建并发布 Release
git tag v1.3
git push origin v1.3
```

Release 包含的产物：

| 平台 | 产物 | 说明 |
| --- | --- | --- |
| Windows | `*-Setup*.exe` | NSIS 安装版，运行即装 |
| Windows | `*.exe`（无 Setup） | 便携版，双击即用 |
| macOS | `*-arm64.dmg` | Apple Silicon 芯片（M1/M2/M3/M4） |
| macOS | `*.dmg`（无后缀） | Intel 芯片 |
| Linux | `*.AppImage` | 单文件免安装 |

### 安装指南

#### Windows
1. 从 Release 下载 `*-Setup*.exe`（安装版）或另一个 exe（便携版）
2. 安装版：双击运行，按提示安装；便携版：直接双击运行
3. Windows SmartScreen 可能提示「未知发布者」，选择「仍要运行」即可（当前未签名）

#### macOS
1. 从 Release 下载对应芯片的 `.dmg`：
   - **Apple Silicon**（M 系列）：`*-arm64.dmg`
   - **Intel**：下载另一个 `.dmg`（文件名无 arm64 后缀）
2. 双击 dmg → 拖动 `cmchen-blog-desktop.app` 到 Applications 文件夹
3. **首次打开**：右键选择「打开」→ 弹窗中点「打开」（未签名应用，Gatekeeper 默认拦截）
4. 或终端执行：`xattr -cr /Applications/cmchen-blog-desktop.app`

> 确认自己的芯片类型：左上角苹果菜单 →「关于本机」→ 查看芯片信息

#### Linux
1. 从 Release 下载 `*.AppImage`
2. 赋予执行权限并运行：
   ```bash
   chmod +x cmchen-blog-desktop-*.AppImage
   ./cmchen-blog-desktop-*.AppImage
   ```
3. **Ubuntu 24.04+**：需要先安装 libfuse2
   ```bash
   sudo apt install libfuse2t64
   ```

### 本地打包（Windows）

本机 Windows 可直接打包 Windows 版：

```bash
# 一键打包（桌面形态构建 + 精简 electron 应用）
pnpm run dist:electron
```

产物输出到 `release/`（文件名中的版本号取 `DESKTOP_VERSION` 环境变量，缺省 `0.0.1`；CI 上由 tag 自动透传，两段式短 tag 会自动补零为三段）：
- `cmchen-blog-desktop Setup <版本>.exe`：NSIS 安装版
- `cmchen-blog-desktop <版本>.exe`：便携版，双击即用

> macOS 和 Linux 包需要在对应系统的 GitHub Actions 构建机上自动产出，Windows 本地无法打出。

### 各平台构建环境要求

如果需要在本地自行构建（不使用 GitHub Actions 自动发布），需满足以下环境：

| 平台 | 必需 | 说明 |
| --- | --- | --- |
| 全平台 | Node.js 24+ | 本项目使用 `packageManager` 字段锁定 pnpm 版本 |
| 全平台 | pnpm | 通过 `corepack enable` 启用，版本见 `package.json` |
| 全平台 | npm | 随 Node.js 安装，打包脚本内部用 npm 安装隔离依赖 |
| Windows | 无额外要求 | 打包 NSIS + portable，electron-builder 内置所需工具 |
| macOS | 无额外要求 | 打包 dmg，需 macOS 系统（不能用 Linux 或 Windows 交叉编译） |
| Linux | 无额外要求 | 打包 AppImage，Ubuntu 24.04+ 需 `sudo apt install libfuse2t64` |

> macOS 的 dmg 依赖系统工具 `hdiutil` 和 Apple SDK，**只能在 macOS 上打包**，Windows 和 Linux 均无法交叉编译。GitHub Actions 使用 macOS 构建机（Apple Silicon）解决此限制。

### 实现说明

- 桌面壳基于 [Electron](https://www.electronjs.org/)，启动时先用内置 `serve-handler` 在 127.0.0.1 随机端口托管离线快照，同时探测线上站点
- 线上地址可用环境变量 `DESKTOP_ONLINE_URL` 覆盖（如换自定义域名）
- 采用精简打包策略：staging 目录仅包含 `electron/main.js` + `dist/` + `serve-handler` 运行时依赖（约 12 个包），exe 体积约 **110MB 起**（随站点内容体积变化）
- 搜索（Pagefind）需要 http 源加载，两种模式均已处理
- 只有想让「离线快照」更新时才需要重新打包；在线模式下内容始终最新
- 应用图标在 `electron/icon.png`（≥256 的正方形 PNG），换成自己的图重新打包即可生效
- macOS 和 Linux 包均未签名（无 Apple 开发者账号），需用户手动授权首次打开


## 致谢

- 本项目深受 [motues/Momo](https://github.com/motues/Momo) 启发，并在此基础上进行了深度功能进化。
