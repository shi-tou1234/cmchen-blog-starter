import { createHash } from 'node:crypto';

export function coverFilename(postDirectory) {
  return createHash('sha256').update(postDirectory).digest('hex').slice(0, 20) + '.webp';
}
