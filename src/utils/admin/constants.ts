/**
 * 后台公共常量：
 * - localStorage 键名（会话、GitHub Token/分支/API 端点、预览草稿、限速记录、信任端点等）
 * - 仓库路径常量（站点设置/关于页数据对应的源码文件位置），后台通过这些路径经 GitHub API 读写
 */
import { externalUrlsConfig } from '@/config'

export const SESSION_KEY = "cmchen_admin_ok";
export const ADMIN_GH_TOKEN_KEY = "cmchen_admin_gh_token";
export const ADMIN_GH_TOKEN_REMEMBER_KEY = "cmchen_admin_gh_token_remember";
export const ADMIN_GH_BRANCH_KEY = "cmchen_admin_gh_branch";
export const ADMIN_GH_API_URL_KEY = "cmchen_admin_api_url";
export const getPreviewDraftKey = (sessionId: string) => `cmchen_admin_preview_draft:${sessionId}`;
export const getPreviewResultKey = (sessionId: string) => `cmchen_admin_preview_result:${sessionId}`;
export const getPreviewContentKey = (sessionId: string) => `markdown-preview-content:${sessionId}`;
export const getActivePreviewSessionKey = (scope: string, branch: string) =>
  `cmchen_admin_preview_session:${JSON.stringify([scope, branch])}`;
// 编辑器草稿按「新建草稿/文章 + 语言」分别存恢复点，互不影响
export const POST_DRAFT_STORE_KEY = "cmchen_admin_post_drafts_v2";
// 登录失败限速（SEC-3）：localStorage 持久化失败计数与锁定截止时间
export const LOGIN_ATTEMPTS_KEY = "cmchen_admin_login_attempts";
// 已确认信任的自定义 API 代理源（SEC-5）：切换端点前需显式确认，避免 Token 被发往陌生地址
export const TRUSTED_API_HOSTS_KEY = "cmchen_admin_trusted_api_hosts";

export const REPO_OWNER = externalUrlsConfig.githubRepo.split('/')[0];
export const REPO_NAME = externalUrlsConfig.githubRepo.split('/')[1];
export const GITHUB_API_DEFAULT = externalUrlsConfig.githubApi;

export const ADMIN_SECURITY_PATH = "public/admin-security.json";
export const HEADER_CONTACT_PATH = "src/data/header-contact.ts";
export const ABOUT_PROFILE_PATH = "src/data/about-profile.ts";
export const ABOUT_PERSONAL_PATH = "src/data/about-personal.ts";
export const ABOUT_SPEC_PATH_PREFIX = "src/content/spec/about";
export const BLOG_GUIDE_CONTENT_PATH = "src/data/blog-guide-content.ts";
export const SITE_INFO_PATH = "src/data/site-info.ts";
export const HOME_COVER_PATH = "src/data/home-cover.ts";

export const CATEGORY_OPTIONS_LIMIT = 50;
export const CATEGORY_CACHE_KEY = "cmchen_admin_category_cache_v3";
export const CATEGORY_CACHE_TTL = 3600000;

export const PREVIEW_TOOL_PATH = "admin-preview/index.html";
