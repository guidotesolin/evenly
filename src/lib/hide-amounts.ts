import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';

// The eye in Ahorros' header (ARCHITECTURE.md § Savings): hides every amount in the tab and in the
// wallet screen, per phone, and the choice is kept across restarts. A store rather than state
// because the tab and the wallet screen are both on screen and have to agree, like `show-usd`.

const key = 'hideAmounts';
let hidden = false;

// A tap before the stored value finishes loading wins over it.
let toggled = false;
const listeners = new Set<() => void>();

function emit(value: boolean) {
  hidden = value;
  listeners.forEach((listener) => listener());
}

/** Applied at startup, so amounts hidden last time don't flash on screen. */
export async function loadHideAmounts(): Promise<void> {
  const stored = await SecureStore.getItemAsync(key);

  if (stored !== null && !toggled) emit(stored === 'true');
}

export function setHideAmounts(value: boolean): void {
  toggled = true;
  emit(value);
  // ponytail: kept best effort; a write that fails only means the choice isn't there next launch.
  SecureStore.setItemAsync(key, String(value)).catch(() => undefined);
}

export function useHideAmounts(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    () => hidden,
  );
}
