import {createHash} from 'node:crypto';
import path from 'node:path';
import {DATA_DIR} from './db';
export function drawingMaterialRoot(bookId:string) {
  return path.join(DATA_DIR,'drawing-materials',createHash('sha256').update(bookId).digest('hex'));
}
