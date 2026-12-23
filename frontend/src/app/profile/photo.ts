/** Side of the square picture that is uploaded, in pixels (shown at most ~6rem, so plenty for sharp screens). */
export const PHOTO_SIZE = 256;

/**
 * Crops the middle square of a picture and shrinks it to PHOTO_SIZE, as a JPEG.
 * Done in the browser, so a 5 MB phone photo uploads as ~20 KB. Throws if the browser can't read the file.
 */
export async function squarePhoto(file: Blob, size = PHOTO_SIZE): Promise<Blob> {
  const image = await createImageBitmap(file);
  try {
    const side = Math.min(image.width, image.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No canvas');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode'))), 'image/jpeg', 0.85),
    );
  } finally {
    image.close();
  }
}
