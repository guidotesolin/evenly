import { File, Paths } from 'expo-file-system';
import { router, useIsFocused } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, ScrollView, Text, View } from 'react-native';
import { Button, Card, emojiField, Input, RateCard, Row, Screen, Sheet } from '@/components/ui';
import { monthKey } from '@/lib/fixed';
import { useHideAmounts } from '@/lib/hide-amounts';
import { formatArs, formatDollars, formatUsd } from '@/lib/money';
import {
  assetIcon,
  balancesByAsset,
  chartColumns,
  cleanEmoji,
  cleanName,
  coinIds,
  coinImage,
  formatAmount,
  formatSavingsFile,
  hasWallet,
  HIDDEN,
  makeWallet,
  missingIcons,
  parseSavingsFile,
  PESOS,
  plural,
  savingsTotals,
  timeLabel,
  valueUsd,
  withDay,
  type Icons,
  type Prices,
  type Savings,
} from '@/lib/savings';
import {
  fetchIcons,
  fetchPrices,
  loadIcons,
  loadPrices,
  saveIcons,
  savePrices,
  useSavings,
  type StoredPrices,
} from '@/lib/savings-store';
import { dayKey, dayLabel, parseDay } from '@/lib/shared';
import { useShowUsd } from '@/lib/show-usd';
import { supabase } from '@/lib/supabase';
import { radius, space, type, useColors } from '@/theme';

// Ahorros (ARCHITECTURE.md § Savings): wallets and their balances, only on this phone. From
// outside come the coin prices (CoinGecko) and the month's reference rate, to convert pesos.

const CHART_DAYS = 30;

export default function SavingsScreen() {
  const c = useColors();
  const focused = useIsFocused();
  const showUsd = useShowUsd();
  const { savings, unreadable, update, replace } = useSavings();
  const hidden = useHideAmounts();
  // ponytail: the day is read on focus and when the app comes back, not on a timer; a screen left
  // on past midnight keeps yesterday's key until the next of those.
  const [today, setToday] = useState(() => dayKey(new Date()));
  // Counts the app's returns from the background: the effects below refresh on each.
  const [visit, setVisit] = useState(0);
  // The month's rate, with the month it was asked for (`value` null: that month has none).
  const [rate, setRate] = useState<{ key: string; value: number | null } | null>(null);
  const [prices, setPrices] = useState<StoredPrices | null>(null);
  // Every price known for the coins held, so an answer that leaves one out doesn't drop it.
  const known = useRef<Prices>({});
  const [icons, setIcons] = useState<Icons>({});
  const asked = useRef(new Set<string>());
  // The coin ids whose prices were fetched on this visit; `null` while they are the stored ones.
  const [fetched, setFetched] = useState<string | null>(null);
  // The last fetch failed (no connection, or CoinGecko refused): the prices on screen are older.
  const [offline, setOffline] = useState(false);
  // The last request, answered or not, so a refused one isn't repeated on every focus.
  const lastFetch = useRef<{ ids: string; at: number; ok: boolean } | null>(null);
  // Dollars first: most of what Ahorros holds is priced in them.
  const [inUsd, setInUsd] = useState(true);
  // The new wallet's sheet: closed (`null`) or open with what is typed.
  const [newWallet, setNewWallet] = useState<{ name: string; emoji: string } | null>(null);

  const ids = savings ? coinIds(savings.wallets).join(',') : null;
  const month = monthKey(parseDay(today));
  const rateKnown = rate?.key === month;
  const monthRate = rateKnown ? rate.value : null;

  // The logos stored so far, and the coins whose logo was already asked for in this session.
  useEffect(() => {
    loadIcons().then((stored) => setIcons((current) => ({ ...stored, ...current })));
  }, []);

  const missing = savings ? missingIcons(savings.wallets, icons).join(',') : '';

  // A coin held that has no logo (not one of the suggested ones) is asked for once, then kept: the
  // suggested ones carry theirs, so most of the time this asks for nothing.
  useEffect(() => {
    const ids = missing.split(',').filter((id) => id !== '' && !asked.current.has(id));

    if (!focused || ids.length === 0) return;

    ids.forEach((id) => asked.current.add(id));
    // No alert: a coin without a logo just shows its initial.
    fetchIcons(ids)
      .then(async (found) => {
        const next = { ...(await loadIcons()), ...found };

        setIcons(next);
        await saveIcons(next);
      })
      .catch(() => undefined);
  }, [focused, missing]);

  // The last prices seen, for the moment before the fetch answers and for when it can't.
  useEffect(() => {
    loadPrices().then((stored) => {
      if (!stored) return;

      known.current = { ...stored.usd, ...known.current };
      setPrices((current) => current ?? stored);
    });
  }, []);

  // Coming back from the background fires no focus event: say so, to refresh what is on screen.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setToday(dayKey(new Date()));
        setVisit((count) => count + 1);
      }
    });

    return () => subscription.remove();
  }, []);

  // On focus (the rate is edited in Fijos) and on return from the background.
  useEffect(() => {
    if (!focused) return;

    const key = monthKey(new Date());

    supabase
      .from('reference_rates')
      .select('ars_per_usd')
      .eq('month', key)
      .maybeSingle()
      // No alert on failure (offline): it counts as no rate and the pesos show apart.
      .then(({ data, error }) => {
        // The day on screen moves along when a tab is focused after midnight.
        setToday(dayKey(new Date()));
        setRate({ key, value: error ? null : (data?.ars_per_usd ?? null) });
      });
  }, [focused, visit]);

  /** Keeps these prices and what was already known for the coins still held, and stores them. */
  const remember = useCallback((usd: Prices, held: string[]) => {
    // ponytail: a coin CoinGecko stops answering for keeps its last price (still stamped with this
    // fetch's time) instead of turning into `Sin precio`. Stamp each coin if that ever matters.
    const merged = Object.fromEntries(
      Object.entries({ ...known.current, ...usd }).filter(([id]) => held.includes(id)),
    );

    const next = { usd: merged, at: new Date().toISOString() };

    known.current = merged;
    setPrices(next);
    // Only a cache: a failed write just means older prices next time offline.
    savePrices(next).catch(() => undefined);
  }, []);

  // On focus and on return from the background, and again when a coin is added or removed.
  useEffect(() => {
    if (!focused || !ids) return undefined;

    let left = false;

    const leave = () => {
      left = true;
      setFetched(null);
    };

    const last = lastFetch.current;

    // Asked a moment ago, answered or not: CoinGecko's keyless API allows few requests a minute.
    if (last?.ids === ids && Date.now() - last.at < 60_000) {
      if (last.ok) {
        setFetched(ids);
        setOffline(false);
      } else {
        setOffline(true);
      }

      return leave;
    }

    lastFetch.current = { ids, at: Date.now(), ok: false };
    fetchPrices(ids.split(',')).then(
      (usd) => {
        lastFetch.current = { ids, at: Date.now(), ok: true };
        remember(usd, ids.split(','));

        if (!left) {
          setFetched(ids);
          setOffline(false);
        }
      },
      // No alert: the stored prices stay on screen, with a line saying how old they are.
      () => {
        if (!left) setOffline(true);
      },
    );

    return leave;
  }, [focused, visit, ids, remember]);

  const wallets = savings?.wallets ?? [];
  const usdPrices = prices?.usd ?? {};

  const total = savingsTotals(
    wallets.flatMap((wallet) => wallet.balances),
    usdPrices,
    monthRate,
  );

  const ready = savings !== null;
  const todayUsd = Math.round(total.usd * 100) / 100;

  // Worth keeping as the day's total: today's prices and nothing left out, or it would read as a
  // drop in the chart.
  const whole =
    ready && (ids === '' || fetched === ids) && total.pesos === 0 && total.unpriced.length === 0;

  useEffect(() => {
    if (!whole || !savings || !Number.isFinite(todayUsd)) return;

    // The clock now, not `today` (which is only what is drawn): a total is never filed under a
    // day that has already ended.
    const day = dayKey(new Date());
    const stored = savings.days.find((item) => item.day === day)?.usd;

    // A day with nothing saved yet and nothing held isn't worth a column; a stored one is updated,
    // down to zero.
    if (stored === undefined ? todayUsd <= 0 : stored === todayUsd) return;

    update((current) => ({ ...current, days: withDay(current.days, day, todayUsd) }));
  }, [whole, todayUsd, savings, update]);

  /** An amount as shown: itself, or dots while the eye in the header has them hidden. */
  const hide = (text: string) => (hidden ? HIDDEN : text);

  /** Dollars, with cents under one: a coin worth 40 cents isn't `US$ 0`. */
  const dollars = (usd: number) =>
    usd > 0 && usd < 1 ? (formatUsd(usd, 1) ?? formatDollars(usd)) : formatDollars(usd);

  /** A dollar value in the currency on screen; pesos need the rate. */
  const money = (usd: number) =>
    hide(inUsd || !monthRate ? dollars(usd) : formatArs(usd * monthRate));

  const share = (usd: number) => {
    if (total.usd <= 0) return '';

    const percent = (usd / total.usd) * 100;

    return percent > 0 && percent < 0.5 ? '< 1 %' : `${Math.round(percent)} %`;
  };

  const columns = chartColumns(savings?.days ?? [], today, CHART_DAYS);
  const charted = columns.flatMap((column) => (column.usd === null ? [] : [column.usd]));

  const assets = balancesByAsset(wallets)
    .map((balance) => ({ ...balance, usd: valueUsd(balance, usdPrices, monthRate) }))
    .sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0));

  async function addWallet() {
    const name = cleanName(newWallet?.name ?? '');
    const emoji = cleanEmoji(newWallet?.emoji ?? '');

    if (hasWallet(wallets, name)) {
      Alert.alert('Error', 'Ya hay una cartera con ese nombre.');

      return;
    }

    // Closed before saving, so a second tap has no button to land on.
    setNewWallet(null);

    const next = await update((current) => ({
      ...current,
      wallets: [...current.wallets, makeWallet(name, emoji, [])],
    }));

    if (next)
      router.push({ pathname: '/wallet', params: { index: String(next.wallets.length - 1) } });
  }

  /** Importar: a file Exportar wrote, picked on the phone. It replaces everything. */
  async function importFile() {
    let imported: Savings;

    try {
      const picked = await File.pickFileAsync();

      if (picked.canceled) return;

      imported = parseSavingsFile(await picked.result.text());
    } catch (error) {
      // SAFETY: the picker and parseSavingsFile throw Error; the parser's message is Spanish.
      Alert.alert('No se pudo importar', (error as Error).message);

      return;
    }

    // What the file would erase that it doesn't bring back.
    const loses = [
      savings?.days.length && imported.days.length === 0
        ? ' No trae totales diarios: se pierden los guardados.'
        : '',
      savings?.wallets.length && imported.wallets.length === 0
        ? ' No trae carteras: se pierden las guardadas.'
        : '',
    ].join('');

    Alert.alert(
      'Importar',
      `Se importan ${plural(imported.wallets.length, 'cartera', 'carteras')} y ${plural(imported.days.length, 'día', 'días')}. Reemplaza todo lo guardado en Ahorros.${loses} Queda solo en este teléfono.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Importar', onPress: () => replace(imported) },
      ],
    );
  }

  /** Exportar: everything to `ahorros.txt`, handed to Android's share sheet (Drive, WhatsApp…). */
  async function exportFile() {
    if (!savings) return;

    try {
      const file = new File(Paths.cache, 'ahorros.txt');

      file.create({ overwrite: true });
      await file.write(formatSavingsFile(savings));
      await Sharing.shareAsync(file.uri, {
        mimeType: 'text/plain',
        dialogTitle: 'Exportar ahorros',
      });
    } catch (error) {
      // SAFETY: expo-file-system and expo-sharing reject with Error.
      Alert.alert('No se pudo exportar', (error as Error).message);
    }
  }

  const muted = [type.label, { color: c.muted, fontWeight: '400' as const }];
  const heading = [type.caption, { color: c.muted }];

  return (
    <Screen edges={[]} style={{ padding: 0, gap: 0 }}>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md }}>
        {ready && (
          <Card style={{ gap: space.xs }}>
            <Text style={heading}>Total</Text>
            <Text style={[type.total, { color: c.text, fontVariant: ['tabular-nums'] }]}>
              {money(total.usd)}
            </Text>
            {monthRate ? (
              <Text style={muted}>
                {hide(inUsd ? formatArs(total.usd * monthRate) : dollars(total.usd))}
              </Text>
            ) : null}
            {total.pesos > 0 && (
              <Text style={muted}>+ {hide(formatArs(total.pesos))} sin convertir</Text>
            )}
            {total.unpriced.length > 0 && (
              <Text style={[type.label, { color: c.warn, fontWeight: '400' }]}>
                Sin precio: {total.unpriced.join(', ')}
              </Text>
            )}
            {offline && ids && (
              <Text style={[type.label, { color: c.warn, fontWeight: '400' }]}>
                {prices
                  ? `No se pudieron actualizar los precios: son de ${dayLabel(dayKey(new Date(prices.at)), parseDay(today)).toLowerCase()}, ${timeLabel(prices.at)}.`
                  : 'No se pudieron obtener los precios.'}
              </Text>
            )}
          </Card>
        )}

        {rateKnown && wallets.length > 0 && (
          <RateCard
            rate={monthRate}
            usd={inUsd}
            onUsdChange={setInUsd}
            hint={
              showUsd
                ? 'Cargalo en Fijos para convertir los pesos.'
                : 'Activá Mostrar dólares en el menú y cargalo en Fijos para convertir los pesos.'
            }
          />
        )}

        {ready && charted.length > 0 && (
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
              <Text style={[heading, { flex: 1 }]}>Últimos {CHART_DAYS} días</Text>
              <Text style={heading}>
                {money(Math.min(...charted))} a {money(Math.max(...charted))}
              </Text>
            </View>
            <View
              accessible
              accessibilityLabel={
                hidden
                  ? `Últimos ${CHART_DAYS} días`
                  : `Últimos ${CHART_DAYS} días: de ${money(Math.min(...charted))} a ${money(Math.max(...charted))}`
              }
              style={{ flexDirection: 'row', alignItems: 'flex-end', height: 96, gap: 2 }}
            >
              {columns.map((column) => (
                <View
                  key={column.day}
                  style={{
                    flex: 1,
                    height: `${column.height * 100}%`,
                    borderRadius: 2,
                    backgroundColor: c.accent,
                  }}
                />
              ))}
            </View>
          </Card>
        )}

        {ready && wallets.length > 0 && (
          <>
            <Text style={heading}>Carteras</Text>
            <View style={{ borderRadius: radius.field, overflow: 'hidden' }}>
              {wallets.map((wallet, index) => {
                const sum = savingsTotals(wallet.balances, usdPrices, monthRate);
                const valued = sum.pesos === 0 && sum.unpriced.length === 0;

                // What couldn't be valued is said, not counted as zero.
                const detail = [
                  valued ? share(sum.usd) : '',
                  sum.pesos > 0 ? `+ ${hide(formatArs(sum.pesos))} sin convertir` : '',
                  sum.unpriced.length > 0 ? `Sin precio: ${sum.unpriced.join(', ')}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ');

                const value =
                  valued || sum.usd > 0
                    ? money(sum.usd)
                    : sum.pesos > 0
                      ? 'Sin convertir'
                      : 'Sin precio';

                return (
                  <Row
                    key={wallet.name}
                    title={wallet.name}
                    // The emoji, or the initial when there is none (as in Fijos).
                    icon={wallet.emoji ?? wallet.name.charAt(0).toUpperCase()}
                    detail={detail || undefined}
                    onPress={() =>
                      router.push({ pathname: '/wallet', params: { index: String(index) } })
                    }
                    right={<Text style={[type.body, { color: c.text }]}>{value}</Text>}
                  />
                );
              })}
            </View>
          </>
        )}

        <Button
          title="Agregar cartera"
          disabled={savings === null}
          onPress={() => setNewWallet({ name: '', emoji: '' })}
        />

        {ready && assets.length > 0 && (
          <>
            <Text style={heading}>Por moneda</Text>
            <View style={{ borderRadius: radius.field, overflow: 'hidden' }}>
              {assets.map((asset) => (
                <Row
                  key={asset.asset}
                  title={asset.symbol}
                  icon={assetIcon(asset.asset, asset.symbol)}
                  image={coinImage(asset.asset, icons)}
                  detail={[
                    hide(formatAmount(asset.amount, asset.symbol)),
                    asset.usd === null ? '' : share(asset.usd),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  right={
                    <Text style={[type.body, { color: asset.usd === null ? c.muted : c.text }]}>
                      {asset.usd === null
                        ? asset.asset === PESOS
                          ? 'Sin convertir'
                          : 'Sin precio'
                        : money(asset.usd)}
                    </Text>
                  }
                />
              ))}
            </View>
          </>
        )}

        <Text style={muted}>
          Se guarda solo en este teléfono. No se sube a la nube ni lo ve tu grupo familiar. Usá
          Exportar antes de cambiar de celular.
        </Text>

        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <Button
              title="Importar"
              variant="secondary"
              // Also when the stored savings can't be read: Importar is how they get replaced.
              disabled={savings === null && !unreadable}
              onPress={importFile}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              title="Exportar"
              variant="secondary"
              disabled={!savings || (savings.wallets.length === 0 && savings.days.length === 0)}
              onPress={exportFile}
            />
          </View>
        </View>
      </ScrollView>

      <Sheet visible={newWallet !== null} onClose={() => setNewWallet(null)} title="Nueva cartera">
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ width: 56 }}>
            <Input
              label="Emoji"
              value={newWallet?.emoji ?? ''}
              onChangeText={(emoji) => setNewWallet((current) => current && { ...current, emoji })}
              style={emojiField}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Input
              label="Nombre"
              placeholder="Colchón"
              value={newWallet?.name ?? ''}
              onChangeText={(name) => setNewWallet((current) => current && { ...current, name })}
              autoFocus
            />
          </View>
        </View>
        <Button title="Guardar" disabled={!newWallet?.name.trim()} onPress={addWallet} />
      </Sheet>
    </Screen>
  );
}
