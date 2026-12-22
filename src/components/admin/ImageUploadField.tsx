import React, { useRef, useState } from 'react';
import { Upload, Loader2, X, Image as ImageIcon } from 'lucide-react';
import { uploadImageViaProxy } from '../../lib/imgbb';

interface ImageUploadFieldProps {
  label: string;
  value: string;
  sessionToken: string;
  onChange: (url: string) => void;
  placeholder?: string;
}

export const ImageUploadField: React.FC<ImageUploadFieldProps> = ({
  label,
  value,
  sessionToken,
  onChange,
  placeholder = 'https://... أو /header-1.jpeg',
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const cleanToken = String(sessionToken || '').trim();
    if (!cleanToken) {
      setError('يرجى تسجيل الدخول كمدير لرفع الصور');
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    setError(null);
    setUploading(true);
    try {
      const url = await uploadImageViaProxy(file, cleanToken);
      onChange(url);
    } catch (err) {
      setError((err as Error).message || 'فشل رفع الصورة');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="box-border min-w-0 space-y-2.5 rounded-xl border border-[#D6C7BE] bg-white p-3">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <label className="truncate text-xs font-extrabold text-[#1F1216]">{label}</label>
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-[#E11D48] hover:bg-[#FFF1F2] cursor-pointer min-h-[28px]"
          >
            <X className="h-3 w-3" />
            <span>مسح</span>
          </button>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-2.5">
        <div className="relative flex aspect-[4/3] w-full max-w-full items-center justify-center overflow-hidden rounded-xl border border-[#E7DED8] bg-[#FAF7F5]">
          {value ? (
            <img
              src={value}
              alt={label}
              referrerPolicy="no-referrer"
              className="h-full w-full object-contain p-1.5"
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-1 text-[#A89298]">
              <ImageIcon className="h-6 w-6" />
              <span className="text-[10px] font-medium">معاينة الصورة</span>
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <input
            type="text"
            dir="ltr"
            value={value}
            onChange={(e) => {
              const v = e.target.value;
              const trimmed = v.trim().toLowerCase();
              if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
                setError('لا يُسمح بحفظ صور base64 أو blob مباشرة، استخدم زر رفع الصورة أو رابط HTTPS.');
                return;
              }
              if (trimmed.startsWith('http://')) {
                setError('يجب استخدام رابط HTTPS آمن فقط (يُمنع http:// لتفادي أخطاء المحتوى المختلط).');
                return;
              }
              setError(null);
              onChange(v);
            }}
            placeholder={placeholder}
            className="box-border min-h-[44px] w-full min-w-0 rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/40"
          />

          <div className="flex min-w-0 items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-3 py-2 text-xs font-bold text-white transition hover:brightness-110 disabled:opacity-60 cursor-pointer"
            >
              {uploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              <span className="truncate">{uploading ? 'جاري الرفع...' : 'رفع الصورة'}</span>
            </button>
          </div>
        </div>
      </div>

      {error && <p className="text-[11px] font-semibold text-[#E11D48]">{error}</p>}
    </div>
  );
};
