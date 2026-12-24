import React, { useState } from 'react';
import { Download, Share, X, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'light' | 'dark';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'light' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  const buttonClasses =
    variant === 'dark'
      ? 'inline-flex min-h-[38px] min-w-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#1E563B] bg-[#0B3322] px-2.5 py-2 text-xs font-bold text-[#FBD148] shadow-xs transition hover:border-[#FBD148]/60 hover:bg-[#0F422C] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FBD148] sm:px-3'
      : 'inline-flex min-h-[38px] min-w-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#D6C7BE] bg-white px-2.5 py-2 text-xs font-bold text-[#350D19] shadow-xs transition hover:bg-[#EAE0D5] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] sm:px-3';

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        aria-label="تثبيت تطبيق المتجر"
        className={buttonClasses}
        title="تثبيت تطبيق المتجر"
      >
        <Download className="h-4 w-4 shrink-0" />
        <span className="hidden sm:inline">تثبيت المتجر</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="تثبيت تطبيق المتجر"
          className={buttonClasses}
        >
          <Download className="h-4 w-4 shrink-0" />
          <span className="hidden sm:inline">تثبيت المتجر</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-2xl border border-[#E7DED8] bg-white p-6 text-[#1F1216] shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-[#4A1525]">تثبيت المتجر على iPhone</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="rounded-lg p-1.5 text-[#5C474E] hover:bg-[#FAF7F5]"
                  aria-label="إغلاق"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#5C474E]">
                1. اضغط على زر <Share className="inline h-4 w-4 mx-1 text-[#D97706]" />{' '}
                <strong>مشاركة</strong> في متصفح Safari.
                <br />
                2. مرر للأسفل واختر <strong>إضافة إلى الشاشة الرئيسية</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-xl bg-[#4A1525] py-2.5 text-sm font-semibold text-white transition hover:bg-[#6B1D34]"
              >
                حسناً
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[90] flex items-center gap-2 rounded-xl border border-[#EA580C]/40 bg-white px-4 py-2 text-xs font-semibold text-[#1F1216] shadow-lg">
      <WifiOff className="h-4 w-4 shrink-0 text-[#EA580C]" />
      <span>وضع عدم الاتصال — يتم عرض البيانات المحفوظة مؤقتاً</span>
    </div>
  );
};
