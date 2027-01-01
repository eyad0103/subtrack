export const ICON_MAX_BYTES = 2 * 1024 * 1024;
export const ICON_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type IconMime = (typeof ICON_TYPES)[number];

export function detectImageType(bytes: Uint8Array): IconMime | null {
  if (bytes.length >= 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.length >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return 'image/webp';
  }
  return null;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read that image. Try a different PNG, JPEG, or WebP file.'));
    img.src = url;
  });
}

export async function fileToIconDataUrl(file: File): Promise<string> {
  if (!ICON_TYPES.includes(file.type as IconMime)) {
    throw new Error('Unsupported image type. Use PNG, JPEG, or WebP.');
  }
  if (file.size > ICON_MAX_BYTES) {
    throw new Error('Image is too large. Maximum size is 2 MB.');
  }
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const detected = detectImageType(head);
  if (!detected) {
    throw new Error('Unsupported image type. Use PNG, JPEG, or WebP.');
  }
  if (detected !== file.type) {
    throw new Error('The file content does not match its image type.');
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    if (!img.naturalWidth || !img.naturalHeight) {
      throw new Error('Could not read that image.');
    }
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not process that image.');
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
    const out = canvas.toDataURL('image/webp', 0.85);
    return out.startsWith('data:image/') ? out : canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}
