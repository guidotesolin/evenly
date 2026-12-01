import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, Text, View } from 'react-native';
import {
  AmountsToggle,
  Button,
  emojiField,
  Input,
  Row,
  Screen,
  Segmented,
  Sheet,
  SubScreenHeader,
} from '@/components/ui';
import { useHideAmounts } from '@/lib/hide-amounts';
import { formatDollars, formatUsd } from '@/lib/money';
import {
  amountField,
  assetIcon,
  cleanEmoji,
  cleanName,
  coinImage,
  DOLLARS,
  formatAmount,
  hasWallet,
  HIDDEN,
  makeWallet,
  parseAmount,
  PESOS,
  suggestCoins,
  valueUsd,
  type Balance,
  type Coin,
  type Icons,
  type Prices,
  type Wallet,
} from '@/lib/savings';
import { loadIcons, loadPrices, searchCoins, useSavings } from '@/lib/savings-store';
import { radius, space, touch, type, useColors } from '@/theme';

// One wallet's balances (ARCHITECTURE.md § Savings), opened from Ahorros: add, edit and delete
// them, edit (name and emoji) or delete the wallet. The route carries the wallet's position in the list, not its
// name: expo-router decodes a param twice, which mangles a name like `50%50`.

type Kind = 'pesos' | 'dollars' | 'coin';

const kinds: { value: Kind; label: string }[] = [
  { value: 'pesos', label: 'Pesos' },
  { value: 'dollars', label: 'Dólares' },
  { value: 'coin', label: 'Cripto' },
];

/** The balance sheet: a new balance picks its asset, an existing one (`editing`) only its amount. */
type Draft = { editing: Balance | null; kind: Kind; coin: Coin | null; amount: string };

const SEARCH_RESULTS = 5;

/** A quick pick: the coin's logo (when it has loaded) and its symbol, in a round-ended button. */
function CoinChip({ coin, onPress }: { coin: Coin; onPress: () => void }) {
  const c = useColors();
  const [failed, setFailed] = useState(false);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${coin.name} (${coin.symbol})`}
      onPress={onPress}
      android_ripple={{ color: c.line }}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        minHeight: touch,
        paddingHorizontal: space.md,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: c.line,
        backgroundColor: c.surface,
        overflow: 'hidden',
      }}
    >
      {coin.image && !failed ? (
        <Image
          source={{ uri: coin.image }}
          onError={() => setFailed(true)}
          accessibilityIgnoresInvertColors
          style={{ width: 24, height: 24, borderRadius: radius.pill }}
        />
      ) : null}
      <Text style={[type.label, { color: c.text }]}>{coin.symbol}</Text>
    </Pressable>
  );
}

export default function WalletScreen() {
  const c = useColors();
  const { index } = useLocalSearchParams<{ index: string }>();
  const { savings, update } = useSavings();
  const hidden = useHideAmounts();
  const [prices, setPrices] = useState<Prices>({});
  const [icons, setIcons] = useState<Icons>({});
  const [draft, setDraft] = useState<Draft | null>(null);
  const [query, setQuery] = useState('');
  // `null` before a search; an empty list is a search that found nothing.
  const [found, setFound] = useState<Coin[] | null>(null);
  const [searching, setSearching] = useState(false);
  // Counts the sheet's openings and closings: a search that answers after one is no longer wanted.
  const session = useRef(0);
  // The wallet's own sheet (name and emoji): closed (`null`) or open with what is typed.
  const [edit, setEdit] = useState<{ name: string; emoji: string } | null>(null);

  // The prices Ahorros stored last, to show what each coin is worth; it fetches them, not this.
  useEffect(() => {
    loadPrices().then((stored) => setPrices(stored?.usd ?? {}));
    loadIcons().then((stored) => setIcons((current) => ({ ...stored, ...current })));
  }, []);

  const position = Number(index);
  const wallet = savings?.wallets[position];

  /** Saves this wallet as changed, leaving the others alone. */
  const change = (edit: (current: Wallet) => Wallet) =>
    update((current) => ({
      ...current,
      wallets: current.wallets.map((item, at) => (at === position ? edit(item) : item)),
    }));

  function open(editing: Balance | null) {
    session.current += 1;
    setSearching(false);
    setQuery('');
    setFound(null);
    setDraft({
      editing,
      kind: 'pesos',
      coin: null,
      amount: editing ? amountField(editing.amount) : '',
    });
  }

  function closeDraft() {
    session.current += 1;
    setSearching(false);
    setDraft(null);
  }

  async function search() {
    if (!query.trim() || searching) return;

    const mine = session.current;

    setSearching(true);

    // Searching again starts the choice over.
    if (draft?.coin) setDraft({ ...draft, coin: null });

    try {
      const coins = (await searchCoins(query)).slice(0, SEARCH_RESULTS);

      if (mine === session.current) setFound(coins);
    } catch (error) {
      // SAFETY: searchCoins throws Error, in Spanish.
      const reason = (error as Error).message;

      if (mine === session.current) Alert.alert('No se pudo buscar', reason);
    }

    if (mine === session.current) setSearching(false);
  }

  const amount = parseAmount(draft?.amount ?? '');

  /** The asset the sheet is about, once it has one. */
  function draftAsset(): { asset: string; symbol: string } | null {
    if (!draft) return null;

    if (draft.editing) return draft.editing;

    if (draft.kind === 'pesos') return { asset: PESOS, symbol: PESOS };

    if (draft.kind === 'dollars') return { asset: DOLLARS, symbol: DOLLARS };

    return draft.coin && { asset: draft.coin.id, symbol: draft.coin.symbol.toUpperCase() };
  }

  const asset = draftAsset();

  /** The coin picked, from the quick picks or from a search: the field shows its name. */
  function pickCoin(coin: Coin) {
    if (!draft) return;

    setFound(null);
    setQuery(coin.name);
    setDraft({ ...draft, coin });

    // Its logo shows on the new balance right away; the tab keeps it from its next visit.
    if (coin.image) setIcons((current) => ({ ...current, [coin.id]: coin.image ?? '' }));
  }

  async function saveDraft() {
    if (!asset || !amount) return;

    const balance = { ...asset, amount };

    // One balance per asset: adding one the wallet already holds replaces it, where it is.
    const saved = await change((current) => ({
      ...current,
      balances: current.balances.some((item) => item.asset === balance.asset)
        ? current.balances.map((item) => (item.asset === balance.asset ? balance : item))
        : [...current.balances, balance],
    }));

    if (saved) closeDraft();
  }

  function deleteDraft() {
    const editing = draft?.editing;

    if (!editing) return;

    Alert.alert('¿Eliminar este saldo?', undefined, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Eliminar',
        style: 'destructive',
        onPress: async () => {
          const saved = await change((current) => ({
            ...current,
            balances: current.balances.filter((item) => item.asset !== editing.asset),
          }));

          if (saved) closeDraft();
        },
      },
    ]);
  }

  async function saveWallet() {
    const next = cleanName(edit?.name ?? '');
    const emoji = cleanEmoji(edit?.emoji ?? '');

    if (savings && hasWallet(savings.wallets, next, position)) {
      Alert.alert('Error', 'Ya hay una cartera con ese nombre.');

      return;
    }

    if (await change((current) => makeWallet(next, emoji, current.balances))) setEdit(null);
  }

  function deleteWallet() {
    Alert.alert(
      `¿Eliminar ${wallet?.name}?`,
      'Se borran sus saldos. Los totales diarios guardados se conservan.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            const saved = await update((current) => ({
              ...current,
              wallets: current.wallets.filter((_, at) => at !== position),
            }));

            if (saved) router.back();
          },
        },
      ],
    );
  }

  const muted = [type.label, { color: c.muted, fontWeight: '400' as const }];

  return (
    <Screen edges={['bottom']} style={{ padding: 0, gap: 0 }}>
      <SubScreenHeader
        title={wallet ? `${wallet.emoji ?? ''} ${wallet.name}`.trim() : ''}
        right={<AmountsToggle />}
      />
      {savings && !wallet && (
        <Text style={[type.body, { color: c.muted, padding: space.lg }]}>
          Esta cartera ya no existe.
        </Text>
      )}
      {wallet && (
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md }}>
          {wallet.balances.length === 0 ? (
            <Text style={[type.body, { color: c.muted }]}>Todavía no hay saldos.</Text>
          ) : (
            <View style={{ borderRadius: radius.field, overflow: 'hidden' }}>
              {wallet.balances.map((balance) => {
                // Pesos and dollars say it all; a coin adds what it is worth.
                const usd =
                  balance.asset === PESOS || balance.asset === DOLLARS
                    ? null
                    : valueUsd(balance, prices, null);

                return (
                  <Row
                    key={balance.asset}
                    title={balance.symbol}
                    icon={assetIcon(balance.asset, balance.symbol)}
                    image={coinImage(balance.asset, icons)}
                    // Cents too: a coin worth 40 cents isn't `≈ US$ 0`.
                    detail={
                      usd === null
                        ? undefined
                        : hidden
                          ? HIDDEN
                          : (formatUsd(usd, 1) ?? formatDollars(usd))
                    }
                    onPress={() => open(balance)}
                    right={
                      <Text style={[type.body, { color: c.text, fontVariant: ['tabular-nums'] }]}>
                        {hidden ? HIDDEN : formatAmount(balance.amount, balance.symbol)}
                      </Text>
                    }
                  />
                );
              })}
            </View>
          )}

          <Button title="Agregar saldo" onPress={() => open(null)} />

          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Button
                title="Editar"
                variant="secondary"
                onPress={() => setEdit({ name: wallet.name, emoji: wallet.emoji ?? '' })}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Eliminar cartera" variant="danger" onPress={deleteWallet} />
            </View>
          </View>
        </ScrollView>
      )}

      <Sheet
        visible={draft !== null}
        onClose={closeDraft}
        title={draft?.editing ? draft.editing.symbol : 'Nuevo saldo'}
        subtitle={wallet?.name}
      >
        {draft && !draft.editing && (
          <Segmented
            options={kinds}
            value={draft.kind}
            onChange={(kind) => setDraft({ ...draft, kind })}
          />
        )}

        {draft && !draft.editing && draft.kind === 'coin' && (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
              <View style={{ flex: 1 }}>
                <Input
                  label="Buscar moneda"
                  placeholder="Nombre o símbolo"
                  value={query}
                  onChangeText={(text) => {
                    setQuery(text);
                    setFound(null);

                    // Editing the field starts the choice over, and the quick picks follow it.
                    if (draft.coin) setDraft({ ...draft, coin: null });
                  }}
                  onSubmitEditing={search}
                  returnKeyType="search"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>
              <Button
                title="Buscar"
                variant="secondary"
                disabled={!query.trim() || searching}
                onPress={search}
              />
            </View>

            {draft.coin ? (
              <Text style={[type.body, { color: c.text }]}>
                {draft.coin.name} ({draft.coin.symbol.toUpperCase()})
              </Text>
            ) : null}

            {/* Quick picks, filtered as you type, until a search shows its own results. */}
            {!draft.coin && found === null && suggestCoins(query).length > 0 && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {suggestCoins(query).map((coin) => (
                  <CoinChip key={coin.id} coin={coin} onPress={() => pickCoin(coin)} />
                ))}
              </View>
            )}

            {found?.length === 0 && <Text style={muted}>No se encontró ninguna moneda.</Text>}

            {found && found.length > 0 && (
              <View style={{ borderRadius: radius.field, overflow: 'hidden' }}>
                {found.map((coin) => (
                  <Row
                    key={coin.id}
                    title={coin.name}
                    icon={assetIcon(coin.id, coin.symbol)}
                    image={coin.image}
                    detail={coin.symbol.toUpperCase()}
                    onPress={() => pickCoin(coin)}
                  />
                ))}
              </View>
            )}
          </>
        )}

        <View style={{ gap: space.xs }}>
          <Input
            label="Cantidad"
            placeholder="0,5"
            value={draft?.amount ?? ''}
            onChangeText={(text) => draft && setDraft({ ...draft, amount: text })}
            keyboardType="decimal-pad"
            style={[type.title, { fontVariant: ['tabular-nums'] }]}
          />
          {/* The amount as it was understood: the field takes no thousands dots. */}
          {amount && asset ? <Text style={muted}>{formatAmount(amount, asset.symbol)}</Text> : null}
        </View>

        <View style={{ flexDirection: 'row', gap: space.sm }}>
          {draft?.editing && (
            <View style={{ flex: 1 }}>
              <Button title="Eliminar" variant="danger" onPress={deleteDraft} />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Button title="Guardar" disabled={!asset || !amount} onPress={saveDraft} />
          </View>
        </View>
      </Sheet>

      <Sheet visible={edit !== null} onClose={() => setEdit(null)} title="Editar cartera">
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ width: 56 }}>
            <Input
              label="Emoji"
              value={edit?.emoji ?? ''}
              onChangeText={(emoji) => setEdit((current) => current && { ...current, emoji })}
              style={emojiField}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Input
              label="Nombre"
              value={edit?.name ?? ''}
              onChangeText={(name) => setEdit((current) => current && { ...current, name })}
              autoFocus
            />
          </View>
        </View>
        <Button title="Guardar" disabled={!edit?.name.trim()} onPress={saveWallet} />
      </Sheet>
    </Screen>
  );
}
