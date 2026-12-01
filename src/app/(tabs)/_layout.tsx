import Constants from 'expo-constants';
import { router, Tabs } from 'expo-router';
import * as Updates from 'expo-updates';
import { useRef, useState } from 'react';
import { Alert, Pressable, Switch, Text, View } from 'react-native';
import { AmountsToggle, Button, IconButton, Row, Segmented, Sheet } from '@/components/ui';
import { signOut } from '@/lib/auth';
import { setShowUsd, useShowUsd } from '@/lib/show-usd';
import { loadTheme, radius, saveTheme, space, type, useColors, type ThemeChoice } from '@/theme';

const themes: { value: ThemeChoice; label: string }[] = [
  { value: 'system', label: 'Sistema' },
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Oscuro' },
];

function HeaderMenu() {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeChoice>('system');
  const showUsd = useShowUsd();
  // A tap before the stored choice finishes loading wins over it.
  const picked = useRef(false);

  function pickTheme(choice: ThemeChoice) {
    picked.current = true;
    setTheme(choice);
    saveTheme(choice).catch((error: Error) => Alert.alert('Error', error.message));
  }

  return (
    <>
      <IconButton
        glyph="⋮"
        label="Menú"
        size={22}
        color={c.text}
        onPress={() => {
          picked.current = false;
          loadTheme()
            .catch(() => 'system' as const)
            .then((stored) => {
              if (!picked.current) setTheme(stored);
            });
          setOpen(true);
        }}
      />
      <Sheet visible={open} onClose={() => setOpen(false)} title="Evenly">
        <View style={{ borderRadius: radius.field, overflow: 'hidden' }}>
          {(
            [
              ['Grupo familiar', '/members'],
              ['Evolución de fijos', '/history'],
            ] as const
          ).map(([title, route]) => (
            <Row
              key={route}
              title={title}
              right={<Text style={[type.title, { color: c.muted }]}>›</Text>}
              onPress={() => {
                setOpen(false);
                router.push(route);
              }}
            />
          ))}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Text style={[type.body, { flex: 1, color: c.text }]}>Mostrar dólares</Text>
          <Switch
            accessibilityLabel="Mostrar dólares"
            value={showUsd}
            trackColor={{ true: c.accent, false: c.line }}
            thumbColor={c.surface}
            onValueChange={(value) =>
              setShowUsd(value).catch((error: Error) => Alert.alert('Error', error.message))
            }
          />
        </View>

        <View style={{ gap: space.sm }}>
          <Text style={[type.caption, { color: c.muted }]}>Tema</Text>
          <Segmented options={themes} value={theme} onChange={pickTheme} />
        </View>

        <Button
          title="Cerrar sesión"
          variant="danger"
          onPress={() => {
            setOpen(false);
            signOut().catch((error: Error) =>
              Alert.alert('No se pudo cerrar sesión', error.message),
            );
          }}
        />

        {/* The binary's version, plus the OTA update's short id when one is running, so a
            JS-only update can be told apart. The bundle inside the APK shows no id. */}
        <Text style={[type.caption, { color: c.muted, fontWeight: '400', textAlign: 'center' }]}>
          Versión {Constants.expoConfig?.version}
          {!Updates.isEmbeddedLaunch && Updates.updateId
            ? ` · ${Updates.updateId.slice(0, 8)}`
            : ''}
        </Text>
      </Sheet>
    </>
  );
}

export default function TabsLayout() {
  const c = useColors();

  return (
    <Tabs
      screenOptions={{
        headerRight: HeaderMenu,
        headerShadowVisible: false,
        headerStyle: { backgroundColor: c.bg },
        headerTitleStyle: type.title,
        sceneStyle: { backgroundColor: c.bg },
        tabBarActiveTintColor: c.accent,
        tabBarInactiveTintColor: c.muted,
        // 12 sp: with four tabs `Compartidos` doesn't fit in 14.
        tabBarLabelStyle: type.caption,
        // ponytail: label-only tabs; the design draws icons. Add them with @expo/vector-icons
        // (or native tabs' `md` icons) when the extra dependency is worth it.
        tabBarIconStyle: { display: 'none' },
        // The default tab button's ripple is borderless, so without icons it spreads as a circle
        // far past the small label. This one fills the tab and stays inside it. The navigator
        // pins the label to the top of the tab; centred, it sits in the middle of that ripple.
        tabBarButton: ({ ref: _ref, style, ...props }) => (
          <Pressable
            {...props}
            style={[style, { justifyContent: 'center' }]}
            android_ripple={{ color: c.line, foreground: true }}
          />
        ),
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Fijos',
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Button title="Conceptos" variant="text" onPress={() => router.push('/concepts')} />
              <HeaderMenu />
            </View>
          ),
        }}
      />
      <Tabs.Screen name="shared" options={{ title: 'Compartidos' }} />
      <Tabs.Screen name="income" options={{ title: 'Ingresos' }} />
      <Tabs.Screen
        name="savings"
        options={{
          title: 'Ahorros',
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <AmountsToggle />
              <HeaderMenu />
            </View>
          ),
        }}
      />
    </Tabs>
  );
}
