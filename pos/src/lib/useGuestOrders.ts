import { useEffect } from 'react';
import { showToast } from '@trevo/ui';
import { subscribeToChannels } from './realtime';
import { refreshGuestOrders } from './guest-orders';
import { playChime } from './useKotReady';

/** Realtime event published when a guest sends an order that waits for a waiter. */
const GUEST_ORDER_EVENT = 'trevo_guest_order';

/**
 * Keeps the list of waiting guest orders fresh (every 15 s, and at once when the server says a new one arrived) and
 * tells the waiter with a toast, a vibration and a chime. Mount once inside the signed-in app.
 */
export function useGuestOrderAlerts(): void {
  useEffect(() => {
    void refreshGuestOrders();
    const timer = window.setInterval(() => void refreshGuestOrders(), 15000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(
    () =>
      subscribeToChannels<{ table?: string; summary?: string }>([GUEST_ORDER_EVENT], (p) => {
        void refreshGuestOrders();
        showToast.success(`${p?.table ? `Table ${p.table}` : 'A guest'} sent an order. Open Tables to accept it.`);
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate([200, 100, 200]);
        playChime();
      }),
    [],
  );
}
