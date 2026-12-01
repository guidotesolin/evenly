// Pure helpers for Ahorros (ARCHITECTURE.md § Savings); `npm run savings:smoke` checks them. Its only
// import, `shared.ts`, has none either, so Node can run the smoke with plain type stripping.
// Storage lives in `savings-store`.
import { shiftDay } from './shared.ts';

/** What an amount shows while the eye in the header has amounts hidden. */
export const HIDDEN = '••••';

/** Pesos and cash dollars; any other `asset` is a CoinGecko coin id (`bitcoin`). */
export const PESOS = 'ARS';
export const DOLLARS = 'USD';

/** How much of one asset a wallet holds. `symbol` is what the rows show (`BTC`). */
export type Balance = { asset: string; symbol: string; amount: number };

/** A wallet (`cartera`). Names are unique ignoring case; the route identifies a wallet by position. */
export type Wallet = { name: string; emoji?: string; balances: Balance[] };

/** The total of all wallets on one day (`YYYY-MM-DD`), in dollars. */
export type DayTotal = { day: string; usd: number };

/** Everything Ahorros stores on the phone. */
export type Savings = { wallets: Wallet[]; days: DayTotal[] };

/** Dollars per coin, by CoinGecko id. */
export type Prices = Record<string, number>;

/** A coin to pick. `image` is its CoinGecko logo, when it has one. */
export type Coin = { id: string; symbol: string; name: string; image?: string };

/** Logo addresses by CoinGecko coin id. */
export type Icons = Record<string, string>;

// A quadrillion of anything: far past real savings, and low enough that amount × price stays finite.
const MAX_AMOUNT = 1e15;

function isAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= MAX_AMOUNT;
}

/** A day's total in dollars: zero is a real total (every wallet emptied). */
function isDayUsd(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** `YYYY-MM-DD` naming a day that exists (`2026-13-45` doesn't). */
function isDay(text: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && shiftDay(text, 0) === text;
}

function isBalance(value: unknown): value is Balance {
  return (
    typeof value === 'object' &&
    value !== null &&
    'asset' in value &&
    isText(value.asset) &&
    'symbol' in value &&
    isText(value.symbol) &&
    'amount' in value &&
    isAmount(value.amount)
  );
}

// A flag, a family or a keycap is several code points: 16 UTF-16 units is room for any of them.
const EMOJI_UNITS = 16;

/** A wallet's emoji as stored: some text with no whitespace. */
function isEmoji(value: unknown): value is string {
  return (
    typeof value === 'string' && value !== '' && value.length <= EMOJI_UNITS && !/\s/.test(value)
  );
}

function isWallet(value: unknown): value is Wallet {
  return (
    typeof value === 'object' &&
    value !== null &&
    'name' in value &&
    isText(value.name) &&
    // Optional: wallets made before emojis, or without one, have no `emoji` at all.
    (!('emoji' in value) || isEmoji(value.emoji)) &&
    'balances' in value &&
    Array.isArray(value.balances) &&
    value.balances.every(isBalance)
  );
}

function isDayTotal(value: unknown): value is DayTotal {
  return (
    typeof value === 'object' &&
    value !== null &&
    'day' in value &&
    typeof value.day === 'string' &&
    isDay(value.day) &&
    'usd' in value &&
    isDayUsd(value.usd)
  );
}

/**
 * Whether a value is well-formed savings: checked on every read, and before every write so nothing
 * is stored that the next read would refuse. The store refuses a whole stored value that isn't,
 * rather than dropping the bad part: the next save would erase it for good.
 */
export function isSavings(value: unknown): value is Savings {
  return (
    typeof value === 'object' &&
    value !== null &&
    'wallets' in value &&
    Array.isArray(value.wallets) &&
    value.wallets.every(isWallet) &&
    'days' in value &&
    Array.isArray(value.days) &&
    value.days.every(isDayTotal)
  );
}

/** A wallet's name as stored: whitespace runs (a pasted tab included) become one space. */
export function cleanName(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * What was typed in the emoji field, as stored: no whitespace, at most eight code points, and
 * `undefined` when nothing is left (the wallet then shows its initial).
 */
// ponytail: any text is taken as the emoji (cut to eight code points); there is no single-grapheme
// check, as in Conceptos. Add one (Intl.Segmenter) if letters typed there ever become a problem.
export function cleanEmoji(text: string): string | undefined {
  const emoji = Array.from(text.replace(/\s+/g, '')).slice(0, 8).join('');

  return emoji === '' ? undefined : emoji;
}

/** A wallet, with its `emoji` only when it has one (an absent emoji is no key, not `undefined`). */
export function makeWallet(name: string, emoji: string | undefined, balances: Balance[]): Wallet {
  return emoji ? { name, emoji, balances } : { name, balances };
}

/** Whether another wallet (not the one at `skip`) already has this name, ignoring case. */
export function hasWallet(wallets: Wallet[], name: string, skip: number = -1): boolean {
  return wallets.some(
    (wallet, at) => at !== skip && wallet.name.toLowerCase() === name.toLowerCase(),
  );
}

/** `1 cartera`, `2 carteras`. */
export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** The time of an ISO instant on this phone's clock, `09:05`: not `Intl`, whose 12-hour form varies. */
export function timeLabel(iso: string): string {
  const time = new Date(iso);

  return `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
}

/** Digits with an optional decimal part after a comma or a dot: no sign, exponent or base prefix. */
function parseDecimal(text: string): number | null {
  const trimmed = text.trim();

  if (!/^\d+([.,]\d+)?$/.test(trimmed)) return null;

  const value = Number(trimmed.replace(',', '.'));

  return Number.isFinite(value) ? value : null;
}

/**
 * An amount as typed: `0,01657`, `1500000`. `null` if it isn't one, or isn't above zero (or past
 * the cap).
 */
// ponytail: no thousands separators, since `1.500` can't be told from one and a half; the sheet
// shows the amount formatted under the field instead. Accept them if typing long peso amounts
// without dots turns out to be error-prone.
export function parseAmount(text: string): number | null {
  const value = parseDecimal(text);

  return value !== null && value > 0 && value <= MAX_AMOUNT ? value : null;
}

/**
 * A number as plain decimal text, every digit and never an exponent (`1e-9` is `0.000000001`):
 * what the edit field and the export file need to give the amount back exactly.
 */
function plain(amount: number): string {
  const [mantissa = '0', exponent = '0'] = amount.toExponential().split('e');
  const digits = mantissa.replace('.', '');
  const shift = Number(exponent);

  if (shift < 0) return `0.${'0'.repeat(-shift - 1)}${digits}`;

  if (digits.length - 1 <= shift) return digits + '0'.repeat(shift - digits.length + 1);

  return `${digits.slice(0, shift + 1)}.${digits.slice(shift + 1)}`;
}

/** An amount as `parseAmount` reads it back, to prefill the field: `0,01657`, every decimal kept. */
export function amountField(amount: number): string {
  return plain(amount).replace('.', ',');
}

/**
 * `0,01657 BTC`, `1.500.000 ARS`. Twelve significant digits: it cleans the noise of summed floats
 * (`0,1 + 0,2`) without hiding a small holding (`0,000000001`).
 */
export function formatAmount(amount: number, symbol: string): string {
  const [whole = '0', fraction] = plain(Number(amount.toPrecision(12))).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  return `${grouped}${fraction ? `,${fraction}` : ''} ${symbol}`;
}

/**
 * What a balance is worth in dollars: pesos at the reference rate, coins at their price. `null`
 * when the rate or the price is missing, or the result isn't a finite number, so it is shown apart
 * instead of counting as zero.
 */
export function valueUsd(balance: Balance, prices: Prices, rate: number | null): number | null {
  let value: number | null = null;

  if (balance.asset === DOLLARS) value = balance.amount;
  else if (balance.asset === PESOS) value = rate ? balance.amount / rate : null;
  // Own keys only: a coin called `constructor` must not find `Object`'s.
  else if (Object.hasOwn(prices, balance.asset))
    value = balance.amount * (prices[balance.asset] ?? 0);

  return value !== null && Number.isFinite(value) ? value : null;
}

/**
 * The dollars a set of balances adds up to, with what couldn't be valued apart: pesos without a
 * rate (`pesos`) and the symbols of coins without a price (`unpriced`).
 */
export function savingsTotals(balances: Balance[], prices: Prices, rate: number | null) {
  let usd = 0;
  let pesos = 0;
  const unpriced = new Set<string>();

  for (const balance of balances) {
    const value = valueUsd(balance, prices, rate);

    if (value !== null) usd += value;
    else if (balance.asset === PESOS) pesos += balance.amount;
    else unpriced.add(balance.symbol);
  }

  return { usd, pesos, unpriced: [...unpriced] };
}

/** One balance per asset across every wallet, amounts added up. */
export function balancesByAsset(wallets: Wallet[]): Balance[] {
  const merged = new Map<string, Balance>();

  for (const balance of wallets.flatMap((wallet) => wallet.balances)) {
    const known = merged.get(balance.asset);

    merged.set(balance.asset, { ...balance, amount: balance.amount + (known?.amount ?? 0) });
  }

  return [...merged.values()];
}

const byDay = (a: DayTotal, b: DayTotal) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0);

/** `days` with that day's total set (the day's last value wins), oldest first. */
export function withDay(days: DayTotal[], day: string, usd: number): DayTotal[] {
  return [...days.filter((item) => item.day !== day), { day, usd }].sort(byDay);
}

/**
 * The chart: one column per calendar day, the last `count` up to `today`. A day without a total
 * has `usd: null` and no height (a gap). Heights go from 0.1 to 1 between the lowest and the
 * highest day shown, not from zero: the total moves well under 1% a day and would read as flat.
 */
export function chartColumns(days: DayTotal[], today: string, count: number) {
  const totalOf = new Map(days.map((item) => [item.day, item.usd]));

  const shown = Array.from({ length: count }, (_, index) => {
    const day = shiftDay(today, index - count + 1);

    return { day, usd: totalOf.get(day) ?? null };
  });

  const values = shown.flatMap((column) => (column.usd === null ? [] : [column.usd]));
  const min = Math.min(...values);
  const range = Math.max(...values) - min;

  return shown.map((column) => {
    if (column.usd === null) return { ...column, height: 0 };

    return { ...column, height: range === 0 ? 1 : 0.1 + (0.9 * (column.usd - min)) / range };
  });
}

// CoinGecko's public API, no key (ARCHITECTURE.md § Savings).
const API = 'https://api.coingecko.com/api/v3';

/** The assets that need a price: every coin, once. */
export function coinIds(wallets: Wallet[]): string[] {
  const ids = wallets
    .flatMap((wallet) => wallet.balances)
    .flatMap(({ asset }) => (asset === PESOS || asset === DOLLARS ? [] : [asset]));

  return [...new Set(ids)].sort();
}

/**
 * The coins offered before searching: the ones held in CoinMarketCap's tracker, which Ahorros
 * replaces, by how much was in them, then the ones added since (`XAUT`). Ids are CoinGecko's,
 * checked against its API.
 */
// ponytail: the logos are CoinGecko's own addresses, written down so the picker has them before any
// request; if CoinGecko moves them, the round shows the initial instead. Ask `iconsUrl` again (it
// is what any other coin does) if that happens.
const LOGOS = 'https://coin-images.coingecko.com/coins/images';

export const SUGGESTED_COINS: Coin[] = [
  { id: 'tether', symbol: 'USDT', name: 'Tether', image: `${LOGOS}/325/large/Tether.png` },
  { id: 'usd-coin', symbol: 'USDC', name: 'USDC', image: `${LOGOS}/6319/large/USDC.png` },
  { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', image: `${LOGOS}/1/large/bitcoin.png` },
  { id: 'ethereum', symbol: 'ETH', name: 'Ethereum', image: `${LOGOS}/279/large/ethereum.png` },
  { id: 'binancecoin', symbol: 'BNB', name: 'BNB', image: `${LOGOS}/825/large/bnb-icon2_2x.png` },
  {
    id: 'nexo',
    symbol: 'NEXO',
    name: 'NEXO',
    image: `${LOGOS}/3695/large/CG-nexo-token-200x200_2x.png`,
  },
  { id: 'cardano', symbol: 'ADA', name: 'Cardano', image: `${LOGOS}/975/large/cardano.png` },
  {
    id: 'tether-gold',
    symbol: 'XAUT',
    name: 'Tether Gold',
    image: `${LOGOS}/10481/large/logo.png`,
  },
];

/**
 * A coin's logo: the one stored for it, or a suggested coin's own. `undefined` when there is none
 * (the row then shows the initial).
 */
export function coinImage(asset: string, icons: Icons): string | undefined {
  if (Object.hasOwn(icons, asset)) return icons[asset];

  return SUGGESTED_COINS.find((coin) => coin.id === asset)?.image;
}

/** What a row shows when it has no logo: a flag for pesos, a bill for dollars, else the initial. */
export function assetIcon(asset: string, symbol: string): string {
  if (asset === PESOS) return '🇦🇷';

  if (asset === DOLLARS) return '💵';

  return symbol.charAt(0).toUpperCase();
}

/** The coins held that have no logo yet (the ones to ask CoinGecko for), once each. */
export function missingIcons(wallets: Wallet[], icons: Icons): string[] {
  return coinIds(wallets).filter((id) => coinImage(id, icons) === undefined);
}

/** The suggested coins whose name or symbol contains what was typed: all of them when nothing was. */
export function suggestCoins(query: string): Coin[] {
  const text = query.trim().toLowerCase();

  return SUGGESTED_COINS.filter(
    (coin) => coin.name.toLowerCase().includes(text) || coin.symbol.toLowerCase().includes(text),
  );
}

export function pricesUrl(ids: string[]): string {
  return `${API}/simple/price?ids=${encodeURIComponent(ids.join(','))}&vs_currencies=usd`;
}

/** `/coins/markets` for these coins: the only call that answers with their logos in bulk. */
export function iconsUrl(ids: string[]): string {
  return `${API}/coins/markets?vs_currency=usd&ids=${encodeURIComponent(ids.join(','))}&per_page=250&page=1&sparkline=false`;
}

export function searchUrl(query: string): string {
  return `${API}/search?query=${encodeURIComponent(query.trim())}`;
}

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function isPriced(value: unknown): value is { usd: number } {
  return isObject(value) && 'usd' in value && isAmount(value.usd);
}

/** CoinGecko's answer as `T`: anything that isn't JSON, or isn't a `T`, is the same error. */
function parseAnswer<T>(json: string, isAnswer: (value: unknown) => value is T): T {
  let answer: unknown;

  try {
    answer = JSON.parse(json);
  } catch {
    throw new Error('CoinGecko respondió algo inesperado.');
  }

  if (!isAnswer(answer)) throw new Error('CoinGecko respondió algo inesperado.');

  return answer;
}

/**
 * The prices in `/simple/price`'s answer, `{"bitcoin":{"usd":58959}}`. A coin that comes without
 * a usable price is left out (it shows as `Sin precio`) rather than failing the others.
 */
export function pricesFrom(json: string): Prices {
  return Object.fromEntries(
    Object.entries(parseAnswer(json, isObject)).flatMap(([id, item]) =>
      isPriced(item) ? [[id, item.usd]] : [],
    ),
  );
}

/** Stored prices, checked before they are trusted. */
export function isPriceTable(value: unknown): value is Prices {
  return isObject(value) && Object.values(value).every(isAmount);
}

function isCoin(value: unknown): value is Coin {
  return (
    isObject(value) &&
    'id' in value &&
    isText(value.id) &&
    'symbol' in value &&
    isText(value.symbol) &&
    'name' in value &&
    isText(value.name)
  );
}

function isCoinSearch(value: unknown): value is { coins: Coin[] } {
  return (
    isObject(value) && 'coins' in value && Array.isArray(value.coins) && value.coins.every(isCoin)
  );
}

/**
 * A logo address: CoinGecko's image host and nothing else, since it is fetched and stored. Anything
 * else (a file made by hand, an unexpected answer) is not a logo.
 */
function isImageUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 300 &&
    /^https:\/\/(coin-images|assets)\.coingecko\.com\/[\w\-./?=%&]+$/.test(value)
  );
}

/** The coin, with its `large` logo as `image` when the answer has a proper one. */
function withLogo(coin: Coin): Coin {
  const { id, symbol, name } = coin;

  return 'large' in coin && isImageUrl(coin.large)
    ? { id, symbol, name, image: coin.large }
    : { id, symbol, name };
}

/** The coins in `/search`'s answer, best match first, with their logos. */
export function coinsFrom(json: string): Coin[] {
  return parseAnswer(json, isCoinSearch).coins.map(withLogo);
}

/** Stored logos, checked before they are trusted. */
export function isIconTable(value: unknown): value is Icons {
  return isObject(value) && Object.values(value).every(isImageUrl);
}

function isLogoed(value: unknown): value is { id: string; image: string } {
  return (
    isObject(value) &&
    'id' in value &&
    isText(value.id) &&
    'image' in value &&
    isImageUrl(value.image)
  );
}

function isObjectList(value: unknown): value is object[] {
  return Array.isArray(value) && value.every(isObject);
}

/** The logos in `/coins/markets`' answer, by coin id; a coin without a proper one is left out. */
export function iconsFrom(json: string): Icons {
  return Object.fromEntries(
    parseAnswer(json, isObjectList).flatMap((item) =>
      isLogoed(item) ? [[item.id, item.image]] : [],
    ),
  );
}

// `Emoji` came after the first version of the file: one without it still imports.
const WALLETS_HEADER = ['Cartera', 'Moneda', 'Símbolo', 'Cantidad', 'Emoji'];
const WALLETS_HEADER_WITHOUT_EMOJI = WALLETS_HEADER.slice(0, 4);
const DAYS_HEADER = ['Día', 'USD'];

/** A tab or line break inside a cell would shift the columns on the way back in. */
const cell = (text: string) => text.replace(/[\t\r\n]+/g, ' ').trim();

/**
 * What Exportar shares (`ahorros.txt`): tab-separated, a block of balances (a wallet without any
 * is a row with only its name) and a block of daily totals. The wallet's emoji repeats on each of
 * its rows. Amounts are plain decimals with a dot.
 */
export function formatSavingsFile(savings: Savings): string {
  const balances = savings.wallets.flatMap((wallet) => {
    const name = cell(wallet.name);
    const emoji = cell(wallet.emoji ?? '');

    return wallet.balances.length === 0
      ? [[name, '', '', '', emoji].join('\t')]
      : wallet.balances.map(({ asset, symbol, amount }) =>
          [name, cell(asset), cell(symbol), plain(amount), emoji].join('\t'),
        );
  });

  const days = savings.days.map(({ day, usd }) => `${day}\t${plain(usd)}`);

  return [WALLETS_HEADER.join('\t'), ...balances, DAYS_HEADER.join('\t'), ...days].join('\n');
}

/**
 * The inverse of `formatSavingsFile`: the file picked in Importar. Throws, in Spanish (it is shown
 * as is), naming the first bad line, or when the file holds nothing to import. Wallets that differ
 * only in case are one wallet, as in the app.
 */
export function parseSavingsFile(text: string): Savings {
  const wallets = new Map<string, Wallet>();
  const days = new Map<string, number>();
  let block: 'wallets' | 'days' | null = null;

  // A BOM (some editors add one) would hide the first header.
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);

  for (const [index, line] of lines.entries()) {
    const fail = (why: string) => new Error(`Línea ${index + 1}: ${why}`);
    const cells = line.split('\t').map((item) => item.trim());
    const [first = '', second = '', symbol = '', amountCell = '', emojiCell = ''] = cells;

    if (cells.join('') === '') continue;

    // The whole line, not its first cell: a wallet may be called `Cartera` or `Día`.
    const row = cells.join('\t').replace(/\t+$/, '');

    if (row === WALLETS_HEADER.join('\t') || row === WALLETS_HEADER_WITHOUT_EMOJI.join('\t')) {
      block = 'wallets';
    } else if (row === DAYS_HEADER.join('\t')) block = 'days';
    else if (block === null) throw fail('no es un archivo exportado desde Ahorros.');
    else if (block === 'days') {
      const usd = parseDecimal(second);

      if (!isDay(first)) throw fail(`"${first}" no es un día.`);

      if (usd === null) throw fail(`"${second}" no es un total.`);

      days.set(first, usd);
    } else {
      const name = cleanName(first);

      if (name === '') throw fail('falta la cartera.');

      const wallet = wallets.get(name.toLowerCase()) ?? makeWallet(name, undefined, []);
      const emoji = cleanEmoji(emojiCell);

      wallets.set(name.toLowerCase(), wallet);

      // The first row that has one gives the wallet its emoji.
      if (emoji && !wallet.emoji) wallet.emoji = emoji;

      // A wallet without balances: only its name.
      if (second === '' && symbol === '' && amountCell === '') continue;

      const amount = parseAmount(amountCell);

      if (second === '' || symbol === '') throw fail('falta la moneda.');

      if (amount === null) throw fail(`"${amountCell}" no es una cantidad.`);

      if (wallet.balances.some((balance) => balance.asset === second)) {
        throw fail(`${symbol} está dos veces en ${wallet.name}.`);
      }

      wallet.balances.push({ asset: second, symbol, amount });
    }
  }

  if (wallets.size === 0 && days.size === 0) throw new Error('El archivo no tiene ahorros.');

  return {
    wallets: [...wallets.values()],
    days: [...days].map(([day, usd]) => ({ day, usd })).sort(byDay),
  };
}
