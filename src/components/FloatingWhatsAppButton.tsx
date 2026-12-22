import React, { useEffect, useRef, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import type { StoreSettings } from '../types';
import { resolveStoreWhatsAppNumber } from '../lib/whatsapp';

interface FloatingWhatsAppButtonProps {
  settings: StoreSettings;
  hasBottomBar?: boolean;
}

const BTN_MARGIN = 12;
const DRAG_THRESHOLD_PX = 6;

export const FloatingWhatsAppButton: React.FC<FloatingWhatsAppButtonProps> = ({
  settings,
  hasBottomBar = false,
}) => {
  const intl = resolveStoreWhatsAppNumber(settings);
  const href = `https://wa.me/${intl}`;

  const btnRef = useRef<HTMLAnchorElement | null>(null);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const dragState = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });

  const suppressClickRef = useRef(false);

  const clampToViewport = (x: number, y: number) => {
    const el = btnRef.current;
    const width = el?.offsetWidth || 64;
    const height = el?.offsetHeight || 52;
    const maxX = Math.max(BTN_MARGIN, window.innerWidth - width - BTN_MARGIN);
    const maxY = Math.max(BTN_MARGIN, window.innerHeight - height - BTN_MARGIN);
    return {
      x: Math.min(maxX, Math.max(BTN_MARGIN, x)),
      y: Math.min(maxY, Math.max(BTN_MARGIN, y)),
    };
  };

  useEffect(() => {
    const onResize = () => {
      setPosition((prev) => (prev ? clampToViewport(prev.x, prev.y) : prev));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const el = btnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();

    dragState.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
    suppressClickRef.current = false;
    el.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLAnchorElement>) => {
    const state = dragState.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;
    if (!state.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
      state.moved = true;
      setIsDragging(true);
    }

    if (state.moved) {
      const clamped = clampToViewport(state.originX + dx, state.originY + dy);
      setPosition(clamped);
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLAnchorElement>) => {
    const state = dragState.current;
    if (!state.active || state.pointerId !== e.pointerId) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (state.moved) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 200);
    }
    state.active = false;
    state.pointerId = null;
    state.moved = false;
    setIsDragging(false);
  };

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return (
    <a
      ref={btnRef}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="تواصل عبر واتساب"
      title="اسحب لتغيير المكان أو اضغط للتواصل عبر واتساب"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onClick={handleClick}
      draggable={false}
      style={{
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        ...(position
          ? { left: `${position.x}px`, top: `${position.y}px`, bottom: 'auto', right: 'auto' }
          : { left: '20px' }),
      }}
      className={`fixed z-[45] inline-flex items-center gap-2 rounded-full border-2 border-white bg-[#25D366] px-4 py-3 text-sm font-bold text-white shadow-xl transition-shadow hover:bg-[#1ebe5d] hover:shadow-2xl ${
        !position
          ? hasBottomBar
            ? 'bottom-[calc(8.25rem+env(safe-area-inset-bottom,0px))] sm:bottom-24'
            : 'bottom-5'
          : ''
      } ${
        isDragging ? 'cursor-grabbing scale-105 shadow-2xl' : 'cursor-grab animate-wa-float'
      }`}
    >
      {!isDragging && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full bg-[#25D366] animate-wa-pulse-ring"
        />
      )}
      <MessageCircle className="relative z-10 h-5 w-5 shrink-0" />
      <span className="relative z-10 hidden sm:inline">واتساب</span>
    </a>
  );
};
