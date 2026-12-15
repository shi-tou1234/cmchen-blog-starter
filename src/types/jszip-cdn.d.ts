/** 后台导出功能按需从 jsDelivr CDN 加载 JSZip 时的模块类型声明 */
declare module 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm' {
  const JSZip: any;
  export default JSZip;
}
