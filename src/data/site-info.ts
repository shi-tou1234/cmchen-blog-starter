/** 站点基础信息：标题、标语（首页封面副标题）与建站日期（用于计算站点运行天数） */
export type SiteInfo = {
  title: string
  slogan: string
  createdAt: string
}

const siteInfo: SiteInfo = {
  title: "我的博客",
  slogan: "",
  createdAt: "2026-08-09",
}

export default siteInfo
