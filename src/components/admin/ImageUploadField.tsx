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
  placeholder = 'https://i.ibb.co/... أو /header-1.jpeg',
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const url = await uploadImageViaProxy(file, sessionToken);
      onChange(url);
    } catch (err) {
      setError((err as Error).message || 'فشل رفع الصورة');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="space-y-2 rounded-xl border border-[#E2E8F0] bg-white p-3">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-bold text-[#1E293B]">{label}</label>
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 hover:underline cursor-pointer"
          >
            <X className="h-3 w-3" />
            <span>مسح</span>
          </button>
        )}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="flex h-14 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#DBEAFE] bg-[#F0F9FF]">
          {value ? (
            <img
              src={value}
              alt={label}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : (
            <ImageIcon className="h-5 w-5 text-slate-300" />
          )}
        </div>

        <div className="flex flex-1 flex-col gap-2">
          <input
            type="text"
            dir="ltr"
            value={value}
            onChange={(e) => {
              const v = e.target.value;
              if (v.startsWith('data:') || v.startsWith('blob:')) {
                setError('لا يُسمح بحفظ صور base64 أو blob مباشرة، استخدم الرفع أو رابط خارجي.');
                return;
              }
              setError(null);
              onChange(v);
            }}
            placeholder={placeholder}
            className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs focus:border-[#2563EB] focus:bg-white focus:outline-none"
          />

          <div className="flex items-center gap-2">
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
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-[#1D4ED8] disabled:opacity-60 cursor-pointer"
            >
              {uploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              <span>{uploading ? 'جاري الرفع...' : 'رفع صورة (ImgBB)'}</span>
            </button>
          </div>
        </div>
      </div>

      {error && <p className="text-[11px] font-semibold text-red-600">{error}</p>}
    </div>
  );
};
