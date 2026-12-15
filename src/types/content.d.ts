/** 带语言回退标记的博客条目视图，供模板判断当前显示的是否为回退语言 */
export interface BlogEntryWithLocaleStatus {
  id: string;
  data: {
    title: string;
    [key: string]: any;
  };
  [key: string]: any;
}
