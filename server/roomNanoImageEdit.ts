import { createRequire } from 'node:module';

export type RoomNanoOperation = 'mask-edit' | 'upscale';

interface PngPixels {
  width: number;
  height: number;
  data: Buffer;
}

const { PNG } = createRequire(import.meta.url)('pngjs') as {
  PNG: { sync: { read(bytes: Buffer): PngPixels; write(image: PngPixels): Buffer } };
};

const pngSignature = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

function dimensions(bytes: Buffer) {
  if (bytes.length < 33 || !bytes.subarray(0, 16).equals(pngSignature))
    throw Error('Завантажте коректне PNG-зображення.');
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (!width || !height || width > 16_384 || height > 16_384 || width * height > 16_777_216)
    throw Error('PNG перевищує допустимі розміри для цієї операції.');
  return { width, height };
}

export function validateRoomNanoReferences(
  operation: RoomNanoOperation, references: string[], imageSize: string,
) {
  const images = references.map(reference => {
    const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(reference);
    if (!match) throw Error('Для цієї операції потрібні PNG-зображення.');
    const bytes = Buffer.from(match[1], 'base64');
    const { width, height } = dimensions(bytes);
    return { bytes, width, height };
  });
  const [base, mask] = images;
  if (operation === 'upscale') {
    if (images.length !== 1 || !['2K', '4K', '8K'].includes(imageSize))
      throw Error('Для апскейлу оберіть один PNG і розмір 2K, 4K або 8K.');
    if (Math.min(base.width, base.height) < 16 ||
        Math.max(base.width, base.height) > 8 * Math.min(base.width, base.height))
      throw Error('Непідтримувані розміри зображення для апскейлу.');
    const patches = Math.ceil(base.width / 32) * Math.ceil(base.height / 32);
    if (imageSize === '8K' && patches <= 2048 && Math.max(base.width, base.height) < 4096)
      throw Error('Для 8K оберіть кадр щонайменше 2K.');
    // Decode before sending the chargeable request to catch damaged PNGs.
    PNG.sync.read(base.bytes);
    return;
  }
  if (images.length !== 2 || !['1K', '2K'].includes(imageSize) ||
      base.width !== mask.width || base.height !== mask.height ||
      base.width * base.height > 5_242_880)
    throw Error('Для правки потрібні кадр 1K або 2K і маска того самого розміру.');
  PNG.sync.read(base.bytes);
  const { data } = PNG.sync.read(mask.bytes);
  let hasEditablePixels = false;
  for (let offset = 0; offset < data.length; offset += 4) {
    const shade = data[offset];
    if ((shade !== 0 && shade !== 255) || data[offset + 1] !== shade ||
        data[offset + 2] !== shade || data[offset + 3] !== 255)
      throw Error('Маска має бути непрозорою і містити лише чорний і білий.');
    if (shade === 255) hasEditablePixels = true;
  }
  if (!hasEditablePixels) throw Error('Виділіть область для правки.');
}

export function preserveUnmaskedPixels(base: string, mask: string, generated: Buffer) {
  // Inputs have been decoded and the mask validated before the provider call.
  const baseImage = PNG.sync.read(Buffer.from(base.slice('data:image/png;base64,'.length), 'base64'));
  const maskImage = PNG.sync.read(Buffer.from(mask.slice('data:image/png;base64,'.length), 'base64'));
  const outputSize = dimensions(generated);
  if (outputSize.width !== baseImage.width || outputSize.height !== baseImage.height)
    throw Error('Nano Banana 3 повернула кадр іншого розміру. Правку не збережено.');
  const edited = PNG.sync.read(generated);
  for (let offset = 0; offset < edited.data.length; offset += 4) {
    if (maskImage.data[offset] === 255)
      edited.data.copy(baseImage.data, offset, offset, offset + 4);
  }
  return PNG.sync.write(baseImage);
}
