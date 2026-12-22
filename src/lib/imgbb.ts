export async function compressImageToJpegBase64(
  file: File,
  maxDimension = 1400,
  quality = 0.84
): Promise<{ base64: string; mimeType: string; width: number; height: number }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذر قراءة الصورة المختارة'));
      el.src = objectUrl;
    });

    let { naturalWidth: width, naturalHeight: height } = img;
    if (width > maxDimension || height > maxDimension) {
      if (width >= height) {
        height = Math.round((height / width) * maxDimension);
        width = maxDimension;
      } else {
        width = Math.round((width / height) * maxDimension);
        height = maxDimension;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('تعذر معالجة الصورة في المتصفح');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.split(',')[1] || '';
    if (!base64) throw new Error('فشل ضغط الصورة');
    return { base64, mimeType: 'image/jpeg', width, height };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function uploadImageViaProxy(
  file: File,
  sessionToken: string
): Promise<string> {
  const cleanToken = String(sessionToken || '').trim();
  if (!cleanToken) {
    throw new Error('يرجى تسجيل الدخول كمدير لرفع الصور');
  }
  const { base64, mimeType } = await compressImageToJpegBase64(file);
  const res = await fetch('/api/upload-image', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cleanToken}`,
    },
    body: JSON.stringify({
      imageBase64: base64,
      mimeType,
      filename: file.name || 'image.jpg',
    }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload?.url) {
    throw new Error(payload?.error || 'تعذر رفع الصورة عبر الخادم');
  }
  const returnedUrl = String(payload.url || '').trim();
  if (returnedUrl.startsWith('data:') || returnedUrl.startsWith('blob:')) {
    throw new Error('تم رفض رابط الصورة (لا يُسمح بـ data أو base64)');
  }
  try {
    const parsed = new URL(returnedUrl);
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'https:' || !(host === 'i.ibb.co' || host.endsWith('.ibb.co'))) {
      throw new Error('الرابط العائد من خدمة رفع الصور غير صالح');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('خدمة رفع الصور')) throw err;
    throw new Error('الرابط العائد من خدمة رفع الصور غير صالح');
  }
  return returnedUrl;
}
