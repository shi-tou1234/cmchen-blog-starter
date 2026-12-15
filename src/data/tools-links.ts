/** 工具栏页（/tools）展示的外部工具与站点链接；icon 对应 astro-icon 图标名，color 为图标底色渐变 */
export interface ToolLink {
  name: string
  url: string
  icon: string
  description: string
  color?: string
}

const toolsLinks: ToolLink[] = []

export default toolsLinks
