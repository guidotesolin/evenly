// Totals, daily chart, price answers and the export file for Ahorros: `npm run savings:smoke`.
// Made-up amounts (personal figures stay out of the public repo).
import assert from 'node:assert/strict';
import {
  amountField,
  assetIcon,
  balancesByAsset,
  chartColumns,
  cleanEmoji,
  cleanName,
  coinIds,
  coinImage,
  coinsFrom,
  formatAmount,
  formatSavingsFile,
  hasWallet,
  iconsFrom,
  iconsUrl,
  isIconTable,
  isSavings,
  makeWallet,
  missingIcons,
  parseAmount,
  parseSavingsFile,
  plural,
  pricesFrom,
  savingsTotals,
  SUGGESTED_COINS,
  suggestCoins,
  timeLabel,
  valueUsd,
  withDay,
  type Savings,
} from '../src/lib/savings.ts';

const savings: Savings = {
  wallets: [
    {
      name: 'Nexo',
      balances: [
        { asset: 'bitcoin', symbol: 'BTC', amount: 0.5 },
        { asset: 'tether', symbol: 'USDT', amount: 100 },
      ],
    },
    {
      name: 'Colchón',
      balances: [
        { asset: 'USD', symbol: 'USD', amount: 300 },
        { asset: 'ARS', symbol: 'ARS', amount: 150000 },
        { asset: 'bitcoin', symbol: 'BTC', amount: 0.25 },
      ],
    },
    { name: 'Vacía', balances: [] },
  ],
  days: [
    { day: '2026-11-28', usd: 1000 },
    { day: '2026-11-30', usd: 1100 },
  ],
};

const all = savings.wallets.flatMap((wallet) => wallet.balances);
const prices = { bitcoin: 60000, tether: 1 };
const header = 'Cartera\tMoneda\tSímbolo\tCantidad';

// Coins at their price, dollars as they are, pesos at the month's rate.
assert.deepEqual(savingsTotals(all, prices, 1500), {
  usd: 0.75 * 60000 + 100 + 300 + 100,
  pesos: 0,
  unpriced: [],
});

// Without a rate the pesos stay apart instead of counting as zero.
assert.deepEqual(savingsTotals(all, prices, null), { usd: 45400, pesos: 150000, unpriced: [] });

// A coin without a price is named, once, and left out of the total.
assert.deepEqual(savingsTotals(all, { tether: 1 }, 1500), {
  usd: 500,
  pesos: 0,
  unpriced: ['BTC'],
});

// An asset named like an `Object` member has no price: it is not NaN.
const proto = { asset: 'constructor', symbol: 'CTR', amount: 2 };

assert.equal(valueUsd(proto, {}, null), null);

assert.equal(valueUsd({ ...proto, asset: '__proto__' }, prices, null), null);

assert.deepEqual(savingsTotals([proto], prices, null), { usd: 0, pesos: 0, unpriced: ['CTR'] });

// A value that overflows is no value either.
assert.equal(valueUsd({ asset: 'big', symbol: 'BIG', amount: 1e15 }, { big: 1e300 }, null), null);

// The total is the sum of the wallets.
const perWallet = savings.wallets.map((wallet) => savingsTotals(wallet.balances, prices, 1500).usd);

assert.equal(
  perWallet.reduce((sum, usd) => sum + usd, 0),
  savingsTotals(all, prices, 1500).usd,
);

// The split by asset adds the same coin across wallets.
assert.deepEqual(balancesByAsset(savings.wallets), [
  { asset: 'bitcoin', symbol: 'BTC', amount: 0.75 },
  { asset: 'tether', symbol: 'USDT', amount: 100 },
  { asset: 'USD', symbol: 'USD', amount: 300 },
  { asset: 'ARS', symbol: 'ARS', amount: 150000 },
]);

// The quick picks: eight coins, each once, the old tracker's first; typing narrows them
// by name or symbol, ignoring case and spaces, and nothing typed offers all of them.
assert.deepEqual(
  SUGGESTED_COINS.map((coin) => coin.symbol),
  ['USDT', 'USDC', 'BTC', 'ETH', 'BNB', 'NEXO', 'ADA', 'XAUT'],
);

assert.equal(new Set(SUGGESTED_COINS.map((coin) => coin.id)).size, SUGGESTED_COINS.length);

assert.equal(suggestCoins('').length, 8);

assert.equal(suggestCoins('   ').length, 8);

assert.deepEqual(
  suggestCoins('bit').map((coin) => coin.id),
  ['bitcoin'],
);

assert.deepEqual(
  suggestCoins(' NEX ').map((coin) => coin.id),
  ['nexo'],
);

assert.ok(suggestCoins('eth').some((coin) => coin.id === 'ethereum'));

assert.deepEqual(
  suggestCoins('xau').map((coin) => coin.id),
  ['tether-gold'],
);

assert.deepEqual(
  suggestCoins('gold').map((coin) => coin.id),
  ['tether-gold'],
);

assert.deepEqual(suggestCoins('pepe'), []);

// Every quick pick can be stored and priced like any other coin.
const quick = {
  wallets: [
    {
      name: 'Nexo',
      balances: SUGGESTED_COINS.map((coin) => ({ asset: coin.id, symbol: coin.symbol, amount: 1 })),
    },
  ],
  days: [],
};

assert.ok(isSavings(quick));

assert.deepEqual(coinIds(quick.wallets), SUGGESTED_COINS.map((coin) => coin.id).sort());

// Only coins need a price, each once.
assert.deepEqual(coinIds(savings.wallets), ['bitcoin', 'tether']);

// Two days leave two totals; twice on one day leaves one, the last; always oldest first.
assert.deepEqual(withDay(savings.days, '2026-11-30', 1200), [
  { day: '2026-11-28', usd: 1000 },
  { day: '2026-11-30', usd: 1200 },
]);

assert.equal(withDay(savings.days, '2026-11-29', 1050)[1]?.day, '2026-11-29');

assert.equal(withDay(savings.days, '2026-11-01', 5)[0]?.day, '2026-11-01');

// One column per calendar day; the day in between is a gap; the lowest day still shows.
assert.deepEqual(chartColumns(savings.days, '2026-11-30', 4), [
  { day: '2026-11-27', usd: null, height: 0 },
  { day: '2026-11-28', usd: 1000, height: 0.1 },
  { day: '2026-11-29', usd: null, height: 0 },
  { day: '2026-11-30', usd: 1100, height: 1 },
]);

// A day emptied to zero is a column at the bottom, not a gap.
assert.deepEqual(
  chartColumns(
    [
      { day: '2026-11-29', usd: 0 },
      { day: '2026-11-30', usd: 100 },
    ],
    '2026-11-30',
    2,
  ).map((column) => column.height),
  [0.1, 1],
);

// A single day (or equal days) is a full column, not a division by zero.
assert.equal(chartColumns([{ day: '2026-11-30', usd: 5 }], '2026-11-30', 2)[1]?.height, 1);

// The window crosses months.
assert.equal(chartColumns([], '2026-12-01', 2)[0]?.day, '2026-11-30');

// Amounts as typed: comma or dot decimals, nothing else.
assert.equal(parseAmount('0,01657'), 0.01657);

assert.equal(parseAmount(' 1500000 '), 1500000);

assert.equal(parseAmount('0.5'), 0.5);

for (const bad of ['1.500.000', '0', 'abc', '1e308', '0x10', '+5', '.5', '5.', '-1', '']) {
  assert.equal(parseAmount(bad), null, bad);
}

// A quadrillion is the most, so amount × price can't overflow.
assert.equal(parseAmount('1000000000000000'), 1e15);

assert.equal(parseAmount('1000000000000001'), null);

assert.equal(parseAmount('9'.repeat(400)), null);

// Shown whole: every digit of a small holding, grouped thousands, no float noise.
assert.equal(formatAmount(0.01657, 'BTC'), '0,01657 BTC');

assert.equal(formatAmount(1500000, 'ARS'), '1.500.000 ARS');

assert.equal(formatAmount(1e-9, 'PEPE'), '0,000000001 PEPE');

assert.equal(formatAmount(0.1 + 0.2, 'BTC'), '0,3 BTC');

assert.equal(formatAmount(1e15, 'ARS'), '1.000.000.000.000.000 ARS');

// The edit field gets the amount back whole, as `parseAmount` reads it.
for (const amount of [0.01657, 1500000, 0.123456789, 1e-9, 1e-25, 364.57, 1e15, 7]) {
  assert.equal(parseAmount(amountField(amount)), amount);
}

assert.equal(amountField(0.01657), '0,01657');

assert.equal(amountField(1e-9), '0,000000001');

assert.equal(amountField(1500000), '1500000');

// Names, wallets and counts.
assert.equal(cleanName('  Mi \t  cartera\n'), 'Mi cartera');

assert.equal(hasWallet(savings.wallets, 'nexo'), true);

assert.equal(hasWallet(savings.wallets, 'Nexo', 0), false);

assert.equal(hasWallet(savings.wallets, 'Otra'), false);

assert.equal(plural(1, 'cartera', 'carteras'), '1 cartera');

assert.equal(plural(2, 'día', 'días'), '2 días');

assert.equal(plural(0, 'día', 'días'), '0 días');

// A 24-hour clock on the phone's own time zone, whatever that is.
assert.equal(timeLabel(new Date(2026, 10, 30, 9, 5).toISOString()), '09:05');

assert.equal(timeLabel(new Date(2026, 10, 30, 0, 0).toISOString()), '00:00');

// Exportar → Importar gives back the same savings, the empty wallet and tiny amounts included.
const tiny = {
  wallets: [{ name: 'Fría', balances: [{ asset: 'pepe', symbol: 'PEPE', amount: 1e-7 }] }],
  days: [{ day: '2026-11-30', usd: 0 }],
};

assert.deepEqual(parseSavingsFile(formatSavingsFile(savings)), savings);

assert.deepEqual(parseSavingsFile(formatSavingsFile(tiny)), tiny);

assert.deepEqual(parseSavingsFile(`\uFEFF${formatSavingsFile(savings)}`), savings);

assert.deepEqual(parseSavingsFile(formatSavingsFile(savings).replace(/\n/g, '\r\n')), savings);

// A wallet may be called like a column header.
const named = {
  wallets: [
    { name: 'Cartera', balances: [{ asset: 'bitcoin', symbol: 'BTC', amount: 0.5 }] },
    { name: 'Día', balances: [] },
    { name: 'Banco', balances: [{ asset: 'ARS', symbol: 'ARS', amount: 1000 }] },
  ],
  days: [{ day: '2026-11-30', usd: 10 }],
};

assert.deepEqual(parseSavingsFile(formatSavingsFile(named)), named);

// Emojis are optional: typed text without whitespace, cut to eight code points; none is no key.
assert.equal(cleanEmoji(' 🪙 '), '🪙');

assert.equal(cleanEmoji('a b'), 'ab');

assert.equal(cleanEmoji('123456789'), '12345678');

assert.equal(cleanEmoji('   '), undefined);

assert.equal(cleanEmoji(''), undefined);

assert.deepEqual(makeWallet('Nexo', undefined, []), { name: 'Nexo', balances: [] });

assert.equal('emoji' in makeWallet('Nexo', undefined, []), false);

assert.deepEqual(makeWallet('Nexo', '🪙', []), { name: 'Nexo', emoji: '🪙', balances: [] });

// They go through the file and back, on every kind of wallet: with balances, empty, none at all,
// and one named like a header.
const decorated = {
  wallets: [
    makeWallet('Nexo', '🪙', [
      { asset: 'bitcoin', symbol: 'BTC', amount: 0.5 },
      { asset: 'tether', symbol: 'USDT', amount: 100 },
    ]),
    makeWallet('Banco', '🏦', []),
    makeWallet('Colchón', undefined, [{ asset: 'USD', symbol: 'USD', amount: 300 }]),
    makeWallet('Cartera', '💵', [{ asset: 'ARS', symbol: 'ARS', amount: 1000 }]),
  ],
  days: [],
};

assert.deepEqual(parseSavingsFile(formatSavingsFile(decorated)), decorated);

assert.equal(
  formatSavingsFile(decorated).split('\n')[0],
  'Cartera\tMoneda\tSímbolo\tCantidad\tEmoji',
);

// The file written before emojis still imports, without any; the first row with one gives it.
assert.deepEqual(parseSavingsFile(`${header}\nNexo\tbitcoin\tBTC\t1`).wallets, [
  makeWallet('Nexo', undefined, [{ asset: 'bitcoin', symbol: 'BTC', amount: 1 }]),
]);

assert.equal(
  parseSavingsFile(`${header}\tEmoji\nNexo\tbitcoin\tBTC\t1\t\nNexo\ttether\tUSDT\t2\t🪙`)
    .wallets[0]?.emoji,
  '🪙',
);

// A file with only daily totals is a file (every wallet deleted, history kept).
assert.deepEqual(parseSavingsFile('Día\tUSD\n2026-11-30\t0'), {
  wallets: [],
  days: [{ day: '2026-11-30', usd: 0 }],
});

// Wallets that differ only in case are one, as in the app; their balances add up.
assert.deepEqual(
  parseSavingsFile(`${header}\nNexo\tbitcoin\tBTC\t1\nnexo\ttether\tUSDT\t2`).wallets,
  [
    {
      name: 'Nexo',
      balances: [
        { asset: 'bitcoin', symbol: 'BTC', amount: 1 },
        { asset: 'tether', symbol: 'USDT', amount: 2 },
      ],
    },
  ],
);

// Whitespace inside a name collapses on import too, so two names can't differ only by it.
assert.equal(
  parseSavingsFile(`${header}\nMi  cartera\tUSD\tUSD\t1`).wallets[0]?.name,
  'Mi cartera',
);

// Bad input fails naming the line instead of importing something wrong.
assert.throws(() => parseSavingsFile('junio 2025\t\t\tSueldo\t1000'), /Línea 1: no es un archivo/);

assert.throws(() => parseSavingsFile(''), /no tiene ahorros/);

// A file that holds nothing must not replace everything with nothing.
assert.throws(() => parseSavingsFile(header), /no tiene ahorros/);

assert.throws(() => parseSavingsFile(`${header}\n`), /no tiene ahorros/);

assert.throws(() => parseSavingsFile('Día\tUSD\n'), /no tiene ahorros/);

assert.throws(
  () => parseSavingsFile(`${header}\nNexo\tbitcoin\tBTC\tabc`),
  /Línea 2: "abc" no es una cantidad/,
);

// Only what the exporter writes: no hex, signs, exponents or overflow.
for (const bad of ['0x10', '+5', '1e308', '.5', '5.', '0']) {
  assert.throws(
    () => parseSavingsFile(`${header}\nNexo\tbitcoin\tBTC\t${bad}`),
    /no es una cantidad/,
  );
}

assert.throws(() => parseSavingsFile(`${header}\nNexo\t\tBTC\t1`), /Línea 2: falta la moneda/);

assert.throws(() => parseSavingsFile(`${header}\n\tbitcoin\tBTC\t1`), /Línea 2: falta la cartera/);

assert.throws(
  () => parseSavingsFile(`${header}\nNexo\tbitcoin\tBTC\t1\nNexo\tbitcoin\tBTC\t2`),
  /Línea 3: BTC está dos veces en Nexo/,
);

assert.throws(() => parseSavingsFile('Día\tUSD\nayer\t100'), /Línea 2: "ayer" no es un día/);

assert.throws(() => parseSavingsFile('Día\tUSD\n2026-13-45\t100'), /Línea 2: "2026-13-45"/);

assert.throws(() => parseSavingsFile('Día\tUSD\n2026-02-30\t100'), /no es un día/);

assert.throws(() => parseSavingsFile('Día\tUSD\n0000-00-00\t100'), /no es un día/);

assert.throws(() => parseSavingsFile('Día\tUSD\n2026-11-30\t-'), /Línea 2: "-" no es un total/);

assert.throws(() => parseSavingsFile('Día\tUSD\n2026-11-30\t0x10'), /no es un total/);

// Stored savings are checked before the screens trust them, and before anything is stored.
assert.ok(isSavings(savings));

assert.ok(isSavings({ wallets: [], days: [{ day: '2026-11-30', usd: 0 }] }));

assert.ok(isSavings(decorated));

// An emoji, when there is one, is text without whitespace and of a sane length.
for (const emoji of [5, '', 'a b', 'x'.repeat(17), null]) {
  assert.equal(isSavings({ wallets: [{ name: 'Nexo', emoji, balances: [] }], days: [] }), false);
}

assert.equal(isSavings({ wallets: [] }), false);

assert.equal(isSavings({ wallets: [{ name: 'Nexo' }], days: [] }), false);

assert.equal(
  isSavings({
    wallets: [{ name: 'Nexo', balances: [{ asset: 'bitcoin', symbol: 'BTC', amount: 0 }] }],
    days: [],
  }),
  false,
);

assert.equal(
  isSavings({
    wallets: [{ name: 'Nexo', balances: [{ asset: 'bitcoin', symbol: 'BTC', amount: 1e16 }] }],
    days: [],
  }),
  false,
);

assert.equal(isSavings({ wallets: [], days: [{ day: 'hoy', usd: 1 }] }), false);

assert.equal(isSavings({ wallets: [], days: [{ day: '2026-13-45', usd: 1 }] }), false);

// A day total that isn't a number is what used to lock the savings: it must never be accepted.
assert.equal(isSavings({ wallets: [], days: [{ day: '2026-11-30', usd: Number.NaN }] }), false);

assert.equal(isSavings({ wallets: [], days: [{ day: '2026-11-30', usd: Infinity }] }), false);

assert.equal(isSavings({ wallets: [], days: [{ day: '2026-11-30', usd: -1 }] }), false);

assert.equal(isSavings(null), false);

// CoinGecko's answers are checked too.
assert.deepEqual(pricesFrom('{"bitcoin":{"usd":58959},"nexo":{"usd":0.607396}}'), {
  bitcoin: 58959,
  nexo: 0.607396,
});

// A coin without a usable price is left out instead of failing the rest.
assert.deepEqual(pricesFrom('{"bitcoin":{"usd":58959},"dead":{},"zero":{"usd":0}}'), {
  bitcoin: 58959,
});

assert.deepEqual(pricesFrom('{"status":{"error_code":429}}'), {});

assert.throws(() => pricesFrom('"rate limited"'), /algo inesperado/);

assert.throws(() => pricesFrom('<html>'), /algo inesperado/);

const nexoLogo = 'https://coin-images.coingecko.com/coins/images/3695/large/nexo.png';
const search = `{"coins":[{"id":"nexo","symbol":"NEXO","name":"NEXO","thumb":"x","large":"${nexoLogo}"}]}`;

// A search result keeps its large logo as `image` and nothing else it came with.
assert.deepEqual(coinsFrom(search), [
  { id: 'nexo', symbol: 'NEXO', name: 'NEXO', image: nexoLogo },
]);

// A logo from anywhere but CoinGecko's image host, or not https, is dropped: it would be fetched.
for (const large of ['http://coin-images.coingecko.com/a.png', 'https://evil.example/a.png', 'x']) {
  assert.deepEqual(
    coinsFrom(`{"coins":[{"id":"nexo","symbol":"NEXO","name":"NEXO","large":"${large}"}]}`),
    [{ id: 'nexo', symbol: 'NEXO', name: 'NEXO' }],
  );
}

// Logos: the suggested coins carry theirs, all on CoinGecko's host; stored ones come first; a coin
// named like an `Object` member has none.
assert.ok(SUGGESTED_COINS.every((coin) => coin.image));

assert.ok(isIconTable(Object.fromEntries(SUGGESTED_COINS.map((coin) => [coin.id, coin.image]))));

assert.equal(
  coinImage('bitcoin', {}),
  SUGGESTED_COINS.find((coin) => coin.id === 'bitcoin')?.image,
);

assert.equal(coinImage('bitcoin', { bitcoin: nexoLogo }), nexoLogo);

assert.equal(coinImage('pepe', { pepe: nexoLogo }), nexoLogo);

assert.equal(coinImage('pepe', {}), undefined);

assert.equal(coinImage('constructor', {}), undefined);

// What a row shows without a logo.
assert.equal(assetIcon('ARS', 'ARS'), '🇦🇷');

assert.equal(assetIcon('USD', 'USD'), '💵');

assert.equal(assetIcon('pepe', 'pepe'), 'P');

// Only a held coin with no logo of its own is asked for.
const withPepe = [
  makeWallet('Nexo', undefined, [
    { asset: 'bitcoin', symbol: 'BTC', amount: 1 },
    { asset: 'pepe', symbol: 'PEPE', amount: 1 },
    { asset: 'USD', symbol: 'USD', amount: 1 },
  ]),
];

assert.deepEqual(missingIcons(withPepe, {}), ['pepe']);

assert.deepEqual(missingIcons(withPepe, { pepe: nexoLogo }), []);

assert.deepEqual(missingIcons([], {}), []);

// `/coins/markets` answers with a list; a coin without a proper logo is left out.
assert.deepEqual(
  iconsFrom(
    `[{"id":"pepe","image":"${nexoLogo}","current_price":1},{"id":"x","image":"http://a.b/c.png"},{"id":"y"}]`,
  ),
  { pepe: nexoLogo },
);

assert.deepEqual(iconsFrom('[]'), {});

assert.throws(() => iconsFrom('{"error":"x"}'), /algo inesperado/);

assert.throws(() => iconsFrom('[1]'), /algo inesperado/);

assert.throws(() => iconsFrom('<html>'), /algo inesperado/);

assert.ok(iconsUrl(['pepe', 'nexo']).includes('ids=pepe%2Cnexo'));

// Stored logos are checked before they are trusted.
assert.ok(isIconTable({}));

assert.ok(isIconTable({ pepe: nexoLogo }));

assert.equal(isIconTable({ pepe: 'https://evil.example/a.png' }), false);

assert.equal(isIconTable({ pepe: 5 }), false);

assert.throws(() => coinsFrom('{"coins":[{"id":"nexo"}]}'), /algo inesperado/);

assert.throws(() => coinsFrom('{"error":"x"}'), /algo inesperado/);

assert.throws(() => coinsFrom('<html>'), /algo inesperado/);

console.log('savings smoke: ok');
