/** 由文章目录名生成稳定的封面文件名：sha256 前 20 位十六进制 + .webp */
import { createHash } from 'node:crypto';

export function coverFilename(postDirectory) {
  return createHash('sha256').update(postDirectory).digest('hex').slice(0, 20) + '.webp';
}
