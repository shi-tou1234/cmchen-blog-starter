export function baseUrl(path: string) {
  return ("/" + import.meta.env.BASE_URL + "/" + path).replace(/\/+/g, "/");
}

// 绝对地址保持原样，相对封面路径以文章目录为基准。
export function blogCoverUrl(path: string, blogName: string) {
  if (!path || /^(?:https?:\/\/|\/)/i.test(path)) return path || '';
  return ['content/blog', blogName, path.replace(/^\.\//, '')].join('/').replace(/\/+/g, '/');
}
