import { AUTH_STATE_CHANGED_EVENT, getAuthDebugState } from '../auth/client';
import { getActiveWorldId, WORLD_CONTEXT_CHANGED_EVENT } from '../worlds/clientContext';

// Mirrors PENDING_ROOM_WALLET_KEY in ../mint/pendingRoomWallet so pendingRoomWallet stays out of the boot chunk.
const PENDING_ROOM_WALLET_KEY = 'wamp:pending-room-wallet:v1';
const PENDING_ROOM_WALLET_UPDATED_EVENT = 'wamp:pending-room-wallet-updated';

function hasStoredPendingWallet(): boolean {
  try {
    const raw = window.localStorage.getItem(PENDING_ROOM_WALLET_KEY);
    return typeof raw === 'string' && raw.length > 2 && raw !== '[]';
  } catch {
    // Storage unavailable (e.g. private browsing): fall back to loading the store for in-memory entries.
    return true;
  }
}

export function installPendingRoomWalletRecovery(): () => void {
  let destroyed = false;
  let loadedNotify: (() => void) | null = null;
  let loadedCancel: (() => void) | null = null;
  let loadStarted = false;
  let notifyPendingAfterLoad = false;

  const startLoad = (notifyAfterLoad: boolean) => {
    if (destroyed) return;
    if (notifyAfterLoad) notifyPendingAfterLoad = true;
    if (loadedNotify) {
      if (notifyAfterLoad) loadedNotify();
      return;
    }
    if (loadStarted) return;
    loadStarted = true;
    void Promise.all([
      import('../mint/pendingRoomWallet'),
      import('../mint/roomWalletRecoveryLifecycle'),
      import('../mint/roomWalletRecoveryRuntime'),
    ])
      .then(([{ getPendingRoomWalletStore }, { RoomWalletRecoveryLifecycle }, { getRoomWalletRecovery }]) => {
        if (destroyed) return;
        const lifecycle = new RoomWalletRecoveryLifecycle({
          store: getPendingRoomWalletStore,
          enabled: () => document.visibilityState === 'visible' && document.documentElement.dataset.wallet === 'yes' && !getActiveWorldId(),
          identity: () => {
            const auth = getAuthDebugState();
            return {
              userId: auth.authenticated ? auth.user?.id ?? null : null,
              wallet: auth.authenticated ? auth.user?.walletAddress?.toLowerCase() ?? null : null,
            };
          },
          check: (pending, signal) => getRoomWalletRecovery().check(pending, signal),
        });
        loadedNotify = () => { void lifecycle.notify(); };
        loadedCancel = () => lifecycle.cancel();
        if (notifyPendingAfterLoad) {
          notifyPendingAfterLoad = false;
          loadedNotify();
        }
      })
      .catch((error: unknown) => {
        loadStarted = false;
        console.error('Room wallet recovery failed to load.', error);
      });
  };

  const ensureLoadedAndNotify = () => {
    if (destroyed) return;
    if (loadedNotify) {
      loadedNotify();
      return;
    }
    if (
      document.visibilityState !== 'visible'
      || document.documentElement.dataset.wallet !== 'yes'
      || getActiveWorldId()
      || !hasStoredPendingWallet()
    ) {
      return;
    }
    startLoad(true);
  };

  const warmForPendingUpdate = () => {
    if (destroyed || document.documentElement.dataset.wallet !== 'yes') return;
    startLoad(false);
  };

  const storage = (event: StorageEvent) => { if (event.key === PENDING_ROOM_WALLET_KEY) ensureLoadedAndNotify(); };
  const cancel = () => { loadedCancel?.(); };
  const events = ['focus', AUTH_STATE_CHANGED_EVENT, WORLD_CONTEXT_CHANGED_EVENT, 'wallet-gate'];
  for (const event of events) window.addEventListener(event, ensureLoadedAndNotify);
  window.addEventListener(PENDING_ROOM_WALLET_UPDATED_EVENT, warmForPendingUpdate);
  document.addEventListener('visibilitychange', ensureLoadedAndNotify);
  window.addEventListener('storage', storage);
  window.addEventListener('pagehide', cancel);
  ensureLoadedAndNotify();
  return () => {
    destroyed = true;
    cancel();
    for (const event of events) window.removeEventListener(event, ensureLoadedAndNotify);
    window.removeEventListener(PENDING_ROOM_WALLET_UPDATED_EVENT, warmForPendingUpdate);
    document.removeEventListener('visibilitychange', ensureLoadedAndNotify);
    window.removeEventListener('storage', storage);
    window.removeEventListener('pagehide', cancel);
  };
}
