import { CACHE_NAMESPACE } from './brand';
import { clearCatalogCache } from './catalogCache';
import { supabase } from './supabase';

const CHANNEL_NAME = `${CACHE_NAMESPACE}-catalog-sync`;
const WINDOW_EVENT = 'aya-salah-gallery:catalog-invalidate';

export function broadcastCatalogInvalidation(options?: { notifySameTab?: boolean }): void {
  const notifySameTab = options?.notifySameTab ?? true;
  void clearCatalogCache();
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage({ type: 'invalidate', at: Date.now() });
      ch.close();
    }
  } catch {
    // ignore unsupported BroadcastChannel
  }
  if (notifySameTab) {
    try {
      window.dispatchEvent(new CustomEvent(WINDOW_EVENT));
    } catch {
      // ignore
    }
  }
}

export function subscribeCatalogSync(onInvalidate: () => void): () => void {
  let timer: number | null = null;
  const trigger = () => {
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = null;
      onInvalidate();
    }, 350);
  };

  let bc: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(CHANNEL_NAME);
      bc.onmessage = (e) => {
        if (e.data?.type === 'invalidate') trigger();
      };
    }
  } catch {
    // ignore
  }

  const onWindowEvent = () => trigger();
  window.addEventListener(WINDOW_EVENT, onWindowEvent);

  const realtimeChannel = supabase
    .channel(`${CACHE_NAMESPACE}-pulse-watch`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'store_pulse' },
      () => trigger()
    )
    .subscribe();

  return () => {
    if (timer !== null) window.clearTimeout(timer);
    window.removeEventListener(WINDOW_EVENT, onWindowEvent);
    if (bc) bc.close();
    void supabase.removeChannel(realtimeChannel);
  };
}
