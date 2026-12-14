export const MAX_IMAGE_DATA_URL_LENGTH = 24_000;
export const MAX_IMAGE_FIELD_LENGTH = 35_000;

export function sanitizeItemImageUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > MAX_IMAGE_FIELD_LENGTH) return '';
  if (trimmed.startsWith('data:image/')) {
    return trimmed;
  }
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

export async function compressImageFileToDataUrl(
  file: File,
  maxChars: number = MAX_IMAGE_DATA_URL_LENGTH
): Promise<string> {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('INVALID_IMAGE_FILE');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('IMAGE_READ_FAILED'));
    };
    reader.onerror = () => reject(new Error('IMAGE_READ_FAILED'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error('IMAGE_LOAD_FAILED'));
    element.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('CANVAS_UNAVAILABLE');
  }

  const sizes = [240, 192, 144, 108, 84];
  const qualities = [0.76, 0.62, 0.48, 0.36];

  for (const maxSide of sizes) {
    const ratio = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round((img.width || maxSide) * ratio));
    const height = Math.max(1, Math.round((img.height || maxSide) * ratio));
    canvas.width = width;
    canvas.height = height;

    // White backdrop preserves visibility for transparent PNGs converted to JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const quality of qualities) {
      const encoded = canvas.toDataURL('image/jpeg', quality);
      if (encoded.length <= maxChars) {
        return encoded;
      }
    }
  }

  // Final aggressive fallback at 64px
  const fallbackRatio = Math.min(1, 64 / Math.max(img.width || 1, img.height || 1));
  canvas.width = Math.max(1, Math.round((img.width || 64) * fallbackRatio));
  canvas.height = Math.max(1, Math.round((img.height || 64) * fallbackRatio));
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const smallest = canvas.toDataURL('image/jpeg', 0.3);
  if (smallest.length > MAX_IMAGE_FIELD_LENGTH) {
    throw new Error('IMAGE_TOO_LARGE');
  }
  return smallest;
}
