import { useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useState } from 'react';
import { Alert } from 'react-native';
import {
  coinsFrom,
  iconsFrom,
  iconsUrl,
  isIconTable,
  isPriceTable,
  isSavings,
  pricesFrom,
  pricesUrl,
  searchUrl,
  type Coin,
  type Icons,
  type Prices,
  type Savings,
} from '@/lib/savings';

// Where Ahorros lives (ARCHITECTURE.md § Savings): only on this phone, never in Supabase; the only
// thing that leaves it is the list of coin ids sent to CoinGecko for their prices. Shared by the
// tab and the wallet screen, which is why it isn't inside a screen like Ingresos' storage.

const savingsKey = 'savings';
const pricesKey = 'savingsPrices';

// ponytail: everything in one SecureStore value, rewritten on every change; a handful of wallets
// plus ~30 bytes a day is fine for years. Move to expo-sqlite if it ever gets slow.
async function loadSavings(): Promise<Savings> {
  const stored = await SecureStore.getItemAsync(savingsKey);

  if (stored === null) return { wallets: [], days: [] };

  // Never treat unreadable data as empty: the next save would erase it.
  const unreadable = new Error(
    'Los ahorros guardados no se pueden leer. Podés reemplazarlos con Importar.',
  );

  let savings: unknown;

  try {
    savings = JSON.parse(stored);
  } catch {
    throw unreadable;
  }

  if (!isSavings(savings)) throw unreadable;

  return savings;
}

// One queue for every screen that writes (the tab stays mounted under the wallet screen), so two
// read-modify-writes never interleave and one edit never overwrites another.
let queue: Promise<Savings | null> = Promise.resolve(null);

/** Runs `compute`, checks what it gives, stores it; the saved savings, or `null` after an alert. */
function write(compute: () => Promise<Savings>): Promise<Savings | null> {
  queue = queue.then(async () => {
    try {
      const next = await compute();

      // Never store what the next read would refuse: that would lock the savings for good.
      if (!isSavings(next)) throw new Error('No se pudo guardar: los datos no son válidos.');

      await SecureStore.setItemAsync(savingsKey, JSON.stringify(next));

      return next;
    } catch (error) {
      // SAFETY: loadSavings, isSavings' caller above and expo-secure-store all throw Error.
      Alert.alert('Error', (error as Error).message);

      return null;
    }
  });

  return queue;
}

/**
 * The stored savings, read again every time the screen gets focus (the other screen may have
 * changed them). `savings` is `null` until read, and if the read failed (`unreadable`): nothing
 * can be saved over data we couldn't read, except by `replace`, which Importar uses.
 */
export function useSavings() {
  const [savings, setSavings] = useState<Savings | null>(null);
  const [unreadable, setUnreadable] = useState(false);

  useFocusEffect(
    useCallback(() => {
      loadSavings()
        .then((loaded) => {
          setSavings(loaded);
          setUnreadable(false);
        })
        .catch((error: Error) => {
          setUnreadable(true);
          Alert.alert('Error', error.message);
        });
    }, []),
  );

  /** Applies `change` on top of what is stored right now, saves, shows it; `null` if it failed. */
  const update = useCallback(async (change: (current: Savings) => Savings) => {
    const saved = await write(async () => change(await loadSavings()));

    if (saved) setSavings(saved);

    return saved;
  }, []);

  /** Stores `next` over whatever is there, readable or not. */
  const replace = useCallback(async (next: Savings) => {
    const saved = await write(async () => next);

    if (saved) {
      setSavings(saved);
      setUnreadable(false);
    }

    return saved;
  }, []);

  return { savings, unreadable, update, replace };
}

/** The last prices fetched and when (ISO), to show while offline. */
export type StoredPrices = { usd: Prices; at: string };

function isStoredPrices(value: unknown): value is StoredPrices {
  return (
    typeof value === 'object' &&
    value !== null &&
    'at' in value &&
    typeof value.at === 'string' &&
    'usd' in value &&
    isPriceTable(value.usd)
  );
}

/** `null` without stored prices; unreadable ones count as none, since they are only a cache. */
export async function loadPrices(): Promise<StoredPrices | null> {
  try {
    const stored: unknown = JSON.parse((await SecureStore.getItemAsync(pricesKey)) ?? 'null');

    return isStoredPrices(stored) ? stored : null;
  } catch {
    return null;
  }
}

export async function savePrices(prices: StoredPrices): Promise<void> {
  await SecureStore.setItemAsync(pricesKey, JSON.stringify(prices));
}

type Answer = { ok: boolean; status: number; body: string };

/**
 * A CoinGecko request, answer body included, that gives up after 10 seconds: Expo's `fetch`
 * resolves when the headers arrive, so a timer cleared there would leave a stalled body hanging.
 * Failures are Spanish, since they are shown as is.
 */
async function request(url: string): Promise<string> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 10_000);
  let reply: Answer;

  try {
    const response = await fetch(url, { signal: abort.signal });

    reply = { ok: response.ok, status: response.status, body: await response.text() };
  } catch {
    throw new Error(
      abort.signal.aborted
        ? 'CoinGecko tardó demasiado en responder.'
        : 'No se pudo conectar con CoinGecko.',
    );
  } finally {
    clearTimeout(timer);
  }

  if (!reply.ok) throw new Error(`CoinGecko respondió ${reply.status}.`);

  return reply.body;
}

/** Today's dollar price of each coin. A coin CoinGecko doesn't know is left out. */
export async function fetchPrices(ids: string[]): Promise<Prices> {
  return pricesFrom(await request(pricesUrl(ids)));
}

const iconsKey = 'savingsIcons';

/** The logos stored so far; unreadable ones count as none, since they are only a cache. */
export async function loadIcons(): Promise<Icons> {
  try {
    const stored: unknown = JSON.parse((await SecureStore.getItemAsync(iconsKey)) ?? '{}');

    return isIconTable(stored) ? stored : {};
  } catch {
    return {};
  }
}

export async function saveIcons(icons: Icons): Promise<void> {
  await SecureStore.setItemAsync(iconsKey, JSON.stringify(icons));
}

/** The logos of these coins; one CoinGecko doesn't have a proper one for is left out. */
export async function fetchIcons(ids: string[]): Promise<Icons> {
  return iconsFrom(await request(iconsUrl(ids)));
}

/** The coins matching a name or symbol, best match first. */
export async function searchCoins(query: string): Promise<Coin[]> {
  return coinsFrom(await request(searchUrl(query)));
}
