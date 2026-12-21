export type PrintPaperPreset = '57mm' | '58mm' | '80mm' | '110mm' | 'a5' | 'a4' | 'custom';
export type PrintOrientation = 'portrait' | 'landscape';

export interface PrintPageConfig {
  preset: PrintPaperPreset;
  widthMm: number;
  /** Use 0 for continuous roll (auto height) on thermal printers */
  heightMm: number;
  orientation: PrintOrientation;
  marginMm: number;
  isThermalRoll: boolean;
}

export const PRINT_PRESET_OPTIONS: {
  value: PrintPaperPreset;
  label: string;
  widthMm: number;
  heightMm: number;
  isThermalRoll: boolean;
}[] = [
  { value: '57mm', label: 'إيصال حراري 57mm', widthMm: 57, heightMm: 0, isThermalRoll: true },
  { value: '58mm', label: 'إيصال حراري 58mm', widthMm: 58, heightMm: 0, isThermalRoll: true },
  { value: '80mm', label: 'إيصال حراري 80mm', widthMm: 80, heightMm: 0, isThermalRoll: true },
  { value: '110mm', label: 'رول حراري 110mm', widthMm: 110, heightMm: 0, isThermalRoll: true },
  { value: 'a5', label: 'ورق A5 (148×210mm)', widthMm: 148, heightMm: 210, isThermalRoll: false },
  { value: 'a4', label: 'ورق A4 (210×297mm)', widthMm: 210, heightMm: 297, isThermalRoll: false },
  { value: 'custom', label: 'مقاس مخصص (يدوي mm)', widthMm: 80, heightMm: 0, isThermalRoll: true },
];

const DYNAMIC_STYLE_ID = 'aya-salah-dynamic-print-page';

export function resolvePrintPageConfig(
  preset: PrintPaperPreset,
  customWidthMm: number,
  customHeightMm: number,
  orientation: PrintOrientation
): PrintPageConfig {
  const safeCustomW = Math.max(40, Math.min(350, Math.round(Number(customWidthMm) || 80)));
  const rawCustomH = Number(customHeightMm);
  const safeCustomH =
    Number.isFinite(rawCustomH) && rawCustomH > 0
      ? Math.max(40, Math.min(500, Math.round(rawCustomH)))
      : 0;

  if (preset === 'custom') {
    const isThermalRoll = safeCustomH === 0;
    const widthMm = orientation === 'landscape' && safeCustomH > 0 ? safeCustomH : safeCustomW;
    const heightMm = orientation === 'landscape' && safeCustomH > 0 ? safeCustomW : safeCustomH;
    return {
      preset,
      widthMm,
      heightMm,
      orientation,
      marginMm: widthMm <= 115 ? 2 : 8,
      isThermalRoll,
    };
  }

  const found = PRINT_PRESET_OPTIONS.find((opt) => opt.value === preset) || PRINT_PRESET_OPTIONS[5];
  if (found.isThermalRoll) {
    return {
      preset: found.value,
      widthMm: found.widthMm,
      heightMm: 0,
      orientation: 'portrait',
      marginMm: 2,
      isThermalRoll: true,
    };
  }

  const widthMm = orientation === 'landscape' ? found.heightMm : found.widthMm;
  const heightMm = orientation === 'landscape' ? found.widthMm : found.heightMm;
  return {
    preset: found.value,
    widthMm,
    heightMm,
    orientation,
    marginMm: 8,
    isThermalRoll: false,
  };
}

/**
 * Injects an exact `@page` rule right before invoking Google Chrome's print dialog
 * so thermal rolls (57/58/80/110mm), A5, A4, or custom manual mm dimensions print cleanly without clipping.
 */
export function triggerChromePrint(config: PrintPageConfig, targetSelector = '.print-area'): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const existing = document.getElementById(DYNAMIC_STYLE_ID);
  if (existing) existing.remove();

  const sizeValue =
    config.heightMm > 0
      ? `${config.widthMm}mm ${config.heightMm}mm`
      : `${config.widthMm}mm auto`;

  const styleEl = document.createElement('style');
  styleEl.id = DYNAMIC_STYLE_ID;
  styleEl.setAttribute('media', 'print');
  styleEl.textContent = `
@page {
  size: ${sizeValue};
  margin: ${config.marginMm}mm;
}
@media print {
  .print-area {
    width: ${Math.max(36, config.widthMm - config.marginMm * 2)}mm !important;
    max-width: ${Math.max(36, config.widthMm - config.marginMm * 2)}mm !important;
    font-size: ${config.widthMm <= 60 ? '10px' : config.widthMm <= 85 ? '11px' : '12px'} !important;
    padding: ${config.widthMm <= 85 ? '2mm' : '4mm'} !important;
  }
}
`;
  document.head.appendChild(styleEl);

  const cleanup = () => {
    const el = document.getElementById(DYNAMIC_STYLE_ID);
    if (el) el.remove();
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);

  // Give browser layout engine one frame to apply @page style before opening print dialog
  const sourcePrintArea = document.querySelector<HTMLElement>(targetSelector);

  const portalId = 'aya-print-portal';
  const existingPortal = document.getElementById(portalId);
  if (existingPortal) existingPortal.remove();

  if (sourcePrintArea) {
    const portal = document.createElement('div');
    portal.id = portalId;
    portal.setAttribute('dir', 'rtl');
    const cloned = sourcePrintArea.cloneNode(true) as HTMLElement;
    cloned.style.width = `${Math.max(36, config.widthMm - config.marginMm * 2)}mm`;
    cloned.style.maxWidth = `${Math.max(36, config.widthMm - config.marginMm * 2)}mm`;
    cloned.style.margin = '0 auto';
    portal.appendChild(cloned);
    document.body.appendChild(portal);
    document.body.classList.add('aya-printing-portal');
  }

  let cleaned = false;
  const fullCleanup = () => {
    if (cleaned) return;
    cleaned = true;
    const styleNode = document.getElementById(DYNAMIC_STYLE_ID);
    if (styleNode) styleNode.remove();
    const portalNode = document.getElementById(portalId);
    if (portalNode) portalNode.remove();
    document.body.classList.remove('aya-printing-portal');
    window.removeEventListener('afterprint', fullCleanup);
  };
  window.removeEventListener('afterprint', cleanup);
  window.addEventListener('afterprint', fullCleanup);

  window.setTimeout(() => {
    window.print();
    // Safety fallback in case a browser doesn't fire afterprint reliably
    window.setTimeout(fullCleanup, 60000);
  }, 60);
}
