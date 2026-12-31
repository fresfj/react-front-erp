# Chrome infinity do app do Garçom Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PDV e Mesa/Comanda em overlay translúcido edge-to-edge; busca e header da Mesa somem ao rolar e voltam só no topo; menu de abas some ao descer e volta ao subir.

**Architecture:** Função pura `resolveHideOnScroll` decide visibilidade. Hook `useHideOnScroll` guarda o último `scrollY` e reage ao teclado. `ChromeScrollProvider` leva o scroll das abas ao layout. `ChromeOverlay` anima o topo do PDV e da Mesa. `WaiterTabBar` anima o menu com Reanimated `translateY`. Sem Firebase, sem CRM, sem login.

**Tech Stack:** Expo SDK 58, Expo Router Tabs, React Native 0.88, `react-native-reanimated` 4.7.1, `react-native-safe-area-context` ~5.11.1, `@erp/design-tokens`, Vitest.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-31-waiter-infinity-chrome-design.md`
- Só visual do chrome no `app/`. Sem login, QR, API, rules ou CRM
- PDV: busca + Ler código somem ao rolar e voltam só no topo. Caixa fechado some junto
- Mesa: header some ao rolar e volta só no topo
- Menu: some ao descer, volta ao subir, em todas as abas
- Teclado aberto no PDV: busca permanece visível
- Chrome oculto: `pointerEvents="none"`
- Tokens: `background.paper`, `spacing.unit` (8), `touch.min` (44). Sem paleta nova
- Overlay: `hexAlpha(color.background.paper, 0.82)`. Sem `expo-glass-effect` nesta fatia: o material do sistema troca a cor `background.paper`
- Tab bar: `height = unit * 7 + insets.bottom`. Hide-on-scroll usa `translateY`, nunca `display: 'none'`
- Success continua escondendo o menu por rota (`tabBarStyle: { display: 'none' }`)
- Com overlay oculto, `paddingTop` da lista = `insets.top`. Com overlay visível, `paddingTop` = altura medida do overlay
- Lista sem scroll: header e menu ficam visíveis
- i18n: nenhuma chave nova
- App: `npx eslint --max-warnings=0` e `npx tsc --noEmit` em `app/`
- Testes: `yarn vitest run app/src/lib/hide-on-scroll.test.ts` na raiz
- Commit só quando o usuário pedir
- Smoke nativo sem Simulator = `not-run`. Proibido PASS falso
- Não instalar pacote novo

## File map

| File | Responsibility |
|------|----------------|
| `app/src/lib/hide-on-scroll.ts` | Regras puras `top` e `direction` |
| `app/src/lib/hide-on-scroll.test.ts` | Casos de visibilidade |
| `app/src/hooks/use-hide-on-scroll.ts` | Estado React em cima da função pura |
| `app/src/state/chrome-scroll.tsx` | Scroll das abas → layout do menu |
| `app/src/components/chrome-overlay.tsx` | Overlay absoluto animado |
| `app/src/components/waiter-tab-bar.tsx` | Tab bar translúcida com hide-on-scroll |
| `app/src/app/(app)/_layout.tsx` | Provider, tab bar custom, sem SafeAreaView de topo no shell |
| `app/src/app/(app)/pos.tsx` | Overlay busca/scan + lista |
| `app/src/app/(app)/table/[tableId].tsx` | Overlay voltar + scroll |
| `app/src/app/(app)/index.tsx` | Encaminha scroll; inset topo |
| `app/src/app/(app)/alerts.tsx` | Encaminha scroll; inset topo |
| `app/src/app/(app)/account.tsx` | Encaminha scroll; inset topo |

---

### Task 1: Regras puras de hide-on-scroll

**Files:**
- Create: `app/src/lib/hide-on-scroll.ts`
- Create: `app/src/lib/hide-on-scroll.test.ts`

**Interfaces:**
- Consumes: nada
- Produces:
  - `HideOnScrollMode = 'top' | 'direction'`
  - `resolveHideOnScroll(input: { mode: HideOnScrollMode; scrollY: number; previousY: number; currentlyVisible: boolean; threshold: number; keyboardOpen?: boolean }): boolean`

- [ ] **Step 1: Write the failing test**

Create `app/src/lib/hide-on-scroll.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import { resolveHideOnScroll } from './hide-on-scroll';

describe('resolveHideOnScroll', () => {
  it('keeps top chrome visible at rest', () => {
    expect(
      resolveHideOnScroll({
        mode: 'top',
        scrollY: 0,
        previousY: 0,
        currentlyVisible: true,
        threshold: 8,
      })
    ).toBe(true);
  });

  it('hides top chrome after scrolling past the threshold', () => {
    expect(
      resolveHideOnScroll({
        mode: 'top',
        scrollY: 24,
        previousY: 0,
        currentlyVisible: true,
        threshold: 8,
      })
    ).toBe(false);
  });

  it('shows top chrome only when back near zero', () => {
    expect(
      resolveHideOnScroll({
        mode: 'top',
        scrollY: 4,
        previousY: 40,
        currentlyVisible: false,
        threshold: 8,
      })
    ).toBe(true);
  });

  it('keeps top chrome hidden when scrolling up but not to the top', () => {
    expect(
      resolveHideOnScroll({
        mode: 'top',
        scrollY: 20,
        previousY: 40,
        currentlyVisible: false,
        threshold: 8,
      })
    ).toBe(false);
  });

  it('keeps top chrome visible while the keyboard is open', () => {
    expect(
      resolveHideOnScroll({
        mode: 'top',
        scrollY: 80,
        previousY: 40,
        currentlyVisible: false,
        threshold: 8,
        keyboardOpen: true,
      })
    ).toBe(true);
  });

  it('hides direction chrome when scrolling down past the threshold', () => {
    expect(
      resolveHideOnScroll({
        mode: 'direction',
        scrollY: 40,
        previousY: 16,
        currentlyVisible: true,
        threshold: 8,
      })
    ).toBe(false);
  });

  it('shows direction chrome when scrolling up past the threshold', () => {
    expect(
      resolveHideOnScroll({
        mode: 'direction',
        scrollY: 20,
        previousY: 40,
        currentlyVisible: false,
        threshold: 8,
      })
    ).toBe(true);
  });

  it('keeps the previous direction state when the delta is small', () => {
    expect(
      resolveHideOnScroll({
        mode: 'direction',
        scrollY: 22,
        previousY: 20,
        currentlyVisible: false,
        threshold: 8,
      })
    ).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `yarn vitest run app/src/lib/hide-on-scroll.test.ts`

Expected: FAIL with cannot find module `./hide-on-scroll`

- [ ] **Step 3: Write minimal implementation**

Create `app/src/lib/hide-on-scroll.ts`:

```ts
export type HideOnScrollMode = 'top' | 'direction';

export type HideOnScrollInput = {
  mode: HideOnScrollMode;
  scrollY: number;
  previousY: number;
  currentlyVisible: boolean;
  threshold: number;
  keyboardOpen?: boolean;
};

export function resolveHideOnScroll(input: HideOnScrollInput): boolean {
  if (input.keyboardOpen) return true;

  if (input.mode === 'top') {
    return input.scrollY <= input.threshold;
  }

  const delta = input.scrollY - input.previousY;
  if (delta > input.threshold) return false;
  if (delta < -input.threshold) return true;
  return input.currentlyVisible;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `yarn vitest run app/src/lib/hide-on-scroll.test.ts`

Expected: PASS, 8 tests

- [ ] **Step 5: Lint and typecheck the app files**

Run:

```bash
cd app && npx eslint --fix src/lib/hide-on-scroll.ts src/lib/hide-on-scroll.test.ts && npx eslint --max-warnings=0 src/lib/hide-on-scroll.ts src/lib/hide-on-scroll.test.ts && npx tsc --noEmit
```

Expected: no ESLint warnings, no TypeScript errors

---

### Task 2: Hook + contexto de scroll do chrome

**Files:**
- Create: `app/src/hooks/use-hide-on-scroll.ts`
- Create: `app/src/state/chrome-scroll.tsx`

**Interfaces:**
- Consumes: `resolveHideOnScroll`, `HideOnScrollMode`
- Produces:
  - `useHideOnScroll(mode: HideOnScrollMode, keyboardOpen?: boolean): { visible: boolean; onScrollY: (scrollY: number) => void }`
  - `ChromeScrollProvider({ children }: { children: ReactNode })`
  - `useChromeScroll(): { tabBarVisible: boolean; onTabScrollY: (scrollY: number) => void; resetTabBar: () => void }`

- [ ] **Step 1: Write the hook**

Create `app/src/hooks/use-hide-on-scroll.ts`:

```ts
import { tokens } from '@erp/design-tokens';
import { useCallback, useEffect, useRef, useState } from 'react';

import { resolveHideOnScroll, type HideOnScrollMode } from '@/lib/hide-on-scroll';

export function useHideOnScroll(mode: HideOnScrollMode, keyboardOpen = false) {
  const [visible, setVisible] = useState(true);
  const previousY = useRef(0);
  const lastY = useRef(0);
  const visibleRef = useRef(true);

  const apply = useCallback(
    (scrollY: number) => {
      const next = resolveHideOnScroll({
        currentlyVisible: visibleRef.current,
        keyboardOpen,
        mode,
        previousY: previousY.current,
        scrollY,
        threshold: tokens.spacing.unit,
      });
      previousY.current = scrollY;
      lastY.current = scrollY;
      if (next !== visibleRef.current) {
        visibleRef.current = next;
        setVisible(next);
      }
    },
    [keyboardOpen, mode]
  );

  const onScrollY = useCallback(
    (scrollY: number) => {
      apply(scrollY);
    },
    [apply]
  );

  useEffect(() => {
    apply(lastY.current);
  }, [apply, keyboardOpen]);

  return { onScrollY, visible };
}
```

`keyboardOpen` true força overlay visível no próximo `apply`. O `useEffect` reavalia o último `scrollY` quando o teclado abre ou fecha.

- [ ] **Step 2: Write the context**

Create `app/src/state/chrome-scroll.tsx`:

```tsx
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';

import { useHideOnScroll } from '@/hooks/use-hide-on-scroll';

type ChromeScrollValue = {
  onTabScrollY: (scrollY: number) => void;
  resetTabBar: () => void;
  tabBarVisible: boolean;
};

const ChromeScrollContext = createContext<ChromeScrollValue | null>(null);

export function ChromeScrollProvider({ children }: { children: ReactNode }) {
  const { onScrollY, visible } = useHideOnScroll('direction');

  const resetTabBar = useCallback(() => {
    onScrollY(0);
  }, [onScrollY]);

  const value = useMemo(
    () => ({ onTabScrollY: onScrollY, resetTabBar, tabBarVisible: visible }),
    [onScrollY, resetTabBar, visible]
  );

  return <ChromeScrollContext.Provider value={value}>{children}</ChromeScrollContext.Provider>;
}

export function useChromeScroll() {
  const value = useContext(ChromeScrollContext);
  if (!value) {
    throw new Error('useChromeScroll needs ChromeScrollProvider');
  }
  return value;
}
```

- [ ] **Step 3: Lint and typecheck**

Run:

```bash
cd app && npx eslint --fix src/hooks/use-hide-on-scroll.ts src/state/chrome-scroll.tsx && npx eslint --max-warnings=0 src/hooks/use-hide-on-scroll.ts src/state/chrome-scroll.tsx && npx tsc --noEmit
```

Expected: no ESLint warnings, no TypeScript errors

- [ ] **Step 4: Re-run unit tests**

Run: `yarn vitest run app/src/lib/hide-on-scroll.test.ts`

Expected: PASS

---

### Task 3: Overlay animado + tab bar infinity

**Files:**
- Create: `app/src/components/chrome-overlay.tsx`
- Create: `app/src/components/waiter-tab-bar.tsx`
- Modify: `app/src/app/(app)/_layout.tsx`

**Interfaces:**
- Consumes: `useChromeScroll`, `hexAlpha`, `useSafeAreaInsets`, tokens, `BottomTabBar` / `BottomTabBarProps` from `expo-router/tabs`
- Produces:
  - `ChromeOverlay({ visible, children, onHeight }: { visible: boolean; children: ReactNode; onHeight: (height: number) => void })`
  - `WaiterTabBar(props: BottomTabBarProps)`
  - `listPaddingTop(visible: boolean, overlayHeight: number, insetTop: number): number` in `chrome-overlay.tsx`

- [ ] **Step 1: Create `ChromeOverlay`**

Create `app/src/components/chrome-overlay.tsx`:

```tsx
import { useEffect, type ReactNode } from 'react';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/use-theme';
import { hexAlpha } from '@/lib/color-alpha';

const ANIM_MS = 180;

export function listPaddingTop(visible: boolean, overlayHeight: number, insetTop: number) {
  return visible ? overlayHeight : insetTop;
}

export function ChromeOverlay({
  children,
  onHeight,
  visible,
}: {
  children: ReactNode;
  onHeight: (height: number) => void;
  visible: boolean;
}) {
  const { color } = useTheme();
  const insets = useSafeAreaInsets();
  const progress = useSharedValue(visible ? 1 : 0);

  useEffect(() => {
    progress.value = withTiming(visible ? 1 : 0, { duration: ANIM_MS });
  }, [progress, visible]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * -24 }],
  }));

  return (
    <Animated.View
      onLayout={(event) => onHeight(event.nativeEvent.layout.height)}
      pointerEvents={visible ? 'auto' : 'none'}
      style={[
        {
          backgroundColor: hexAlpha(color.background.paper, 0.82),
          left: 0,
          paddingTop: insets.top,
          position: 'absolute',
          right: 0,
          top: 0,
          zIndex: 2,
        },
        animatedStyle,
      ]}
    >
      {children}
    </Animated.View>
  );
}
```

- [ ] **Step 2: Create `WaiterTabBar`**

Create `app/src/components/waiter-tab-bar.tsx`. Import from `expo-router/tabs`. `BottomTabBarProps` in Expo Router 58 has `state`, `descriptors`, `emitter`, `navigateToTab`, `insets`. There is no `navigation` prop.

```tsx
import type { BottomTabBarProps } from 'expo-router/tabs';
import { BottomTabBar } from 'expo-router/tabs';
import { useEffect, useRef } from 'react';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/use-theme';
import { hexAlpha } from '@/lib/color-alpha';
import { useChromeScroll } from '@/state/chrome-scroll';

const ANIM_MS = 180;

export function WaiterTabBar(props: BottomTabBarProps) {
  const { resetTabBar, tabBarVisible } = useChromeScroll();
  const { color, tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const height = tokens.spacing.unit * 7 + insets.bottom;
  const hidden = useSharedValue(0);
  const routeName = props.state.routes[props.state.index]?.name ?? '';
  const lastIndex = useRef(props.state.index);

  useEffect(() => {
    if (lastIndex.current !== props.state.index) {
      lastIndex.current = props.state.index;
      resetTabBar();
    }
  }, [props.state.index, resetTabBar]);

  useEffect(() => {
    hidden.value = withTiming(tabBarVisible ? 0 : 1, { duration: ANIM_MS });
  }, [hidden, tabBarVisible]);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: hidden.value * height }],
  }));

  if (routeName === 'success') return null;

  return (
    <Animated.View
      pointerEvents={tabBarVisible ? 'auto' : 'none'}
      style={[
        {
          backgroundColor: hexAlpha(color.background.paper, 0.82),
          bottom: 0,
          left: 0,
          position: 'absolute',
          right: 0,
        },
        style,
      ]}
    >
      <BottomTabBar
        {...props}
        style={{ backgroundColor: 'transparent', height }}
      />
    </Animated.View>
  );
}
```

- [ ] **Step 3: Wire the authenticated layout**

In `app/src/app/(app)/_layout.tsx`:

1. Add imports:

```tsx
import { View } from 'react-native';
import { WaiterTabBar } from '@/components/waiter-tab-bar';
import { ChromeScrollProvider } from '@/state/chrome-scroll';
```

Keep existing `SafeAreaView` import for the loading guard only.

2. Replace the signed-in return (`SafeAreaView edges={['top']}` + `Tabs`) with:

```tsx
  return (
    <ChromeScrollProvider>
      <View style={[styles.root, { backgroundColor: color.background.neutral }]}>
        <Tabs
          tabBar={(props) => <WaiterTabBar {...props} />}
          screenOptions={{
            headerShown: false,
            tabBarActiveTintColor: tokens.color.primary.main,
            tabBarInactiveTintColor: color.text.secondary,
            tabBarStyle: {
              backgroundColor: 'transparent',
              height: tabBarHeight,
              paddingBottom: insets.bottom,
              paddingTop: tokens.spacing.unit,
            },
            tabBarItemStyle: { minHeight: tokens.touch.min },
          }}
        >
          {/* keep every existing Tabs.Screen, including table/[tableId] and success */}
        </Tabs>

        {banner ? (
          <AlertBanner
            payload={banner}
            onDismiss={dismissBanner}
            onPress={handleBannerPress}
          />
        ) : null}
      </View>
    </ChromeScrollProvider>
  );
```

Keep the four `Tabs.Screen` blocks and the hidden `table/[tableId]` / `success` screens exactly as they are today, including Success `tabBarStyle: { display: 'none' }`.

Loading, `!user`, and `blocked` returns stay unchanged.

- [ ] **Step 4: Lint and typecheck**

Run:

```bash
cd app && npx eslint --fix "src/app/(app)/_layout.tsx" src/components/chrome-overlay.tsx src/components/waiter-tab-bar.tsx && npx eslint --max-warnings=0 "src/app/(app)/_layout.tsx" src/components/chrome-overlay.tsx src/components/waiter-tab-bar.tsx && npx tsc --noEmit
```

Expected: no ESLint warnings, no TypeScript errors. `BottomTabBar` from `expo-router/tabs` accepts `style?: Animated.WithAnimatedValue<StyleProp<ViewStyle>>`.

---

### Task 4: Scroll das abas Mesas, Alertas e Conta

**Files:**
- Modify: `app/src/app/(app)/index.tsx`
- Modify: `app/src/app/(app)/alerts.tsx`
- Modify: `app/src/app/(app)/account.tsx`

**Interfaces:**
- Consumes: `useChromeScroll().onTabScrollY`, `useSafeAreaInsets`, `tokens.spacing.unit`
- Produces: listas com `onScroll` e `scrollEventThrottle={16}`; `paddingTop: insets.top`; `paddingBottom: unit * 7 + insets.bottom`

Tab bar is now absolute. Every tab screen must pad the bottom by `tokens.spacing.unit * 7 + insets.bottom`. Layout no longer applies top inset, so Mesas, Alertas and Conta pad the top with `insets.top`.

- [ ] **Step 1: Mesas**

In `app/src/app/(app)/index.tsx` add:

```tsx
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useChromeScroll } from '@/state/chrome-scroll';
```

Inside `TablesScreen`, change `const { color } = useTheme();` to:

```tsx
  const { color, tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const { onTabScrollY } = useChromeScroll();
  const tabPad = tokens.spacing.unit * 7 + insets.bottom;
  const topPad = insets.top;
```

On loading, empty, and results returns, wrap the outer `View` with `style={[styles.container, { paddingTop: topPad }]}`.

On the results `SectionList` add:

```tsx
        onScroll={(event) => onTabScrollY(event.nativeEvent.contentOffset.y)}
        scrollEventThrottle={16}
        contentContainerStyle={[styles.list, { paddingBottom: tabPad }]}
```

Loading and empty have no scroll; `onTabScrollY` is unused there. Menu stays visible because nothing reports a downward delta.

- [ ] **Step 2: Alertas**

In `app/src/app/(app)/alerts.tsx` add the same insets + `useChromeScroll`.

Loading and empty outer views:

```tsx
        style={{
          alignItems: 'center',
          backgroundColor: color.background.neutral,
          flex: 1,
          justifyContent: 'center',
          padding: 24,
          paddingTop: insets.top + 24,
        }}
```

`FlatList`:

```tsx
    <FlatList
      style={{ backgroundColor: color.background.neutral, flex: 1 }}
      contentContainerStyle={{
        padding: 16,
        paddingBottom: tokens.spacing.unit * 7 + insets.bottom,
        paddingTop: insets.top + 16,
      }}
      data={alertTables}
      keyExtractor={(item) => item.id}
      onScroll={(event) => onTabScrollY(event.nativeEvent.contentOffset.y)}
      scrollEventThrottle={16}
      renderItem={/* keep current renderItem */}
    />
```

Keep `renderItem` body unchanged.

- [ ] **Step 3: Conta**

In `app/src/app/(app)/account.tsx`:

```tsx
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useChromeScroll } from '@/state/chrome-scroll';
```

```tsx
  const insets = useSafeAreaInsets();
  const { onTabScrollY } = useChromeScroll();
```

```tsx
      <ScrollView
        style={{ flex: 1 }}
        onScroll={(event) => onTabScrollY(event.nativeEvent.contentOffset.y)}
        scrollEventThrottle={16}
        contentContainerStyle={{
          gap: unit * 2,
          paddingBottom: unit * 7 + insets.bottom,
          paddingHorizontal: unit * 3,
          paddingTop: insets.top + unit * 3,
        }}
      >
```

- [ ] **Step 4: Lint and typecheck**

Run:

```bash
cd app && npx eslint --fix "src/app/(app)/index.tsx" "src/app/(app)/alerts.tsx" "src/app/(app)/account.tsx" && npx eslint --max-warnings=0 "src/app/(app)/index.tsx" "src/app/(app)/alerts.tsx" "src/app/(app)/account.tsx" && npx tsc --noEmit
```

Expected: no ESLint warnings, no TypeScript errors

---

### Task 5: Overlay infinity no PDV

**Files:**
- Modify: `app/src/app/(app)/pos.tsx`

**Interfaces:**
- Consumes: `useHideOnScroll('top', keyboardOpen)`, `useChromeScroll().onTabScrollY`, `ChromeOverlay`, `listPaddingTop`, insets
- Produces: overlay com CashBanner + busca/scan; lista com padding dinâmico

- [ ] **Step 1: Keyboard, hook, overlay height**

Add imports:

```tsx
import { Keyboard } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChromeOverlay, listPaddingTop } from '@/components/chrome-overlay';
import { useHideOnScroll } from '@/hooks/use-hide-on-scroll';
import { useChromeScroll } from '@/state/chrome-scroll';
```

Keep existing React Native imports; add `Keyboard` to that import list.

Inside `PosScreen`, after existing state:

```tsx
  const insets = useSafeAreaInsets();
  const { onTabScrollY } = useChromeScroll();
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [overlayHeight, setOverlayHeight] = useState(tokens.spacing.unit * 10);
  const { onScrollY, visible } = useHideOnScroll('top', keyboardOpen);
  const tabPad = tokens.spacing.unit * 7 + insets.bottom;
```

Add effect with the other `useEffect`s:

```tsx
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
```

- [ ] **Step 2: Replace solid search row with overlay**

Replace the current return header (`CashBanner` + `searchRow` in flow) so the screen root is:

```tsx
    <View style={styles.container}>
      <ChromeOverlay onHeight={setOverlayHeight} visible={visible}>
        <CashBanner />
        <View style={styles.searchRow}>
          <View style={{ flex: 1 }}>
            <TextField
              value={query}
              onChangeText={setQuery}
              placeholder={t('pos.search')}
              autoCapitalize="none"
              returnKeyType="search"
              clearButtonMode="while-editing"
              accessibilityLabel={t('pos.search')}
            />
          </View>
          <Pressable
            accessibilityLabel={t('pos.scan')}
            accessibilityRole="button"
            onPress={() => router.push('/pos-scan')}
            style={styles.scanBtn}
          >
            <Icon color={color.primary.contrastText} name="barcode" size={20} />
            <Text variant="body2" style={styles.scanBtnText}>
              {t('pos.scan')}
            </Text>
          </Pressable>
        </View>
      </ChromeOverlay>
```

Keep the products area, cart `bottomArea`, and the rest of the current return.

Change `searchRow` background to `'transparent'` and drop the bottom border:

```tsx
    searchRow: {
      alignItems: 'center',
      backgroundColor: 'transparent',
      flexDirection: 'row',
      gap: 8,
      padding: 16,
    },
```

- [ ] **Step 3: Product list scroll and bottom padding**

Loading products view: `paddingTop: overlayHeight`.

`FlatList`:

```tsx
          <FlatList
            data={filteredProducts}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            onScroll={(event) => {
              const y = event.nativeEvent.contentOffset.y;
              onScrollY(y);
              onTabScrollY(y);
            }}
            scrollEventThrottle={16}
            contentContainerStyle={{
              paddingBottom: tabPad,
              paddingTop: listPaddingTop(visible, overlayHeight, insets.top),
            }}
            renderItem={/* keep current renderItem */}
            ListEmptyComponent={/* keep current ListEmptyComponent */}
            ItemSeparatorComponent={() => <View style={styles.separator} />}
          />
```

`bottomArea` stays above the tab bar:

```tsx
      <View style={[styles.bottomArea, { marginBottom: tabPad }]}>
```

When the tab bar hides, the cart can sit lower; `marginBottom: tabPad` keeps checkout reachable while the menu is visible. That is the required safe-area contract.

- [ ] **Step 4: Lint and typecheck**

Run:

```bash
cd app && npx eslint --fix "src/app/(app)/pos.tsx" && npx eslint --max-warnings=0 "src/app/(app)/pos.tsx" && npx tsc --noEmit
```

Expected: no ESLint warnings, no TypeScript errors

---

### Task 6: Overlay infinity na Mesa / Comanda

**Files:**
- Modify: `app/src/app/(app)/table/[tableId].tsx`

**Interfaces:**
- Consumes: `useHideOnScroll('top')`, `useChromeScroll().onTabScrollY`, `ChromeOverlay`, `listPaddingTop`, insets
- Produces: header absoluto; `ScrollView` com paddingTop dinâmico; alertas e CashBanner dentro do scroll

- [ ] **Step 1: Hooks and loading/not-found insets**

Add:

```tsx
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChromeOverlay, listPaddingTop } from '@/components/chrome-overlay';
import { useHideOnScroll } from '@/hooks/use-hide-on-scroll';
import { useChromeScroll } from '@/state/chrome-scroll';
```

```tsx
  const insets = useSafeAreaInsets();
  const { onTabScrollY } = useChromeScroll();
  const [headerHeight, setHeaderHeight] = useState(tokens.spacing.unit * 8);
  const { onScrollY, visible } = useHideOnScroll('top');
  const tabPad = tokens.spacing.unit * 7 + insets.bottom;
```

Loading and not-found:

```tsx
      <View style={[styles.container, { paddingTop: insets.top }]}>
```

- [ ] **Step 2: Overlay header; alerts inside ScrollView**

Replace the in-flow header with:

```tsx
      <ChromeOverlay onHeight={setHeaderHeight} visible={visible}>
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.backBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={t('tables.back')}
          >
            <Icon color={color.primary.main} name="chevron-left" size={28} />
          </TouchableOpacity>
          <View style={styles.headerInfo}>
            <Text variant="h5" style={styles.headerTitle}>
              {t('tables.tableNumber', { number: table?.number ?? '' })}
            </Text>
            {table?.area ? (
              <Text variant="caption" style={styles.headerArea}>
                {table.area}
              </Text>
            ) : null}
          </View>
          {hasAlert && (
            <TouchableOpacity
              accessibilityRole="button"
              disabled={attending}
              onPress={() => {
                void handleAtendi();
              }}
              style={styles.atendiBtn}
            >
              <Text variant="body2" style={styles.atendiBtnText}>
                {t('tables.attend')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </ChromeOverlay>

      <ScrollView
        style={styles.scroll}
        onScroll={(event) => {
          const y = event.nativeEvent.contentOffset.y;
          onScrollY(y);
          onTabScrollY(y);
        }}
        scrollEventThrottle={16}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingBottom: tabPad,
            paddingTop: listPaddingTop(visible, headerHeight, insets.top),
          },
        ]}
      >
        {hasAlert && (
          <UiAlert severity="error">
            {waitLabel
              ? `${t('tables.pendingAlert')} · ${waitLabel}`
              : t('tables.pendingAlert')}
          </UiAlert>
        )}

        {attendError ? <UiAlert severity="error">{attendError}</UiAlert> : null}

        <CashBanner />

        {/* keep session list content that already lives inside ScrollView */}
      </ScrollView>
```

Remove the old `{hasAlert && ...}`, `{attendError ...}`, and `<CashBanner />` that sat between header and `ScrollView`.

Header style: transparent, no bottom border:

```tsx
    header: {
      alignItems: 'center',
      backgroundColor: 'transparent',
      flexDirection: 'row',
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
```

- [ ] **Step 3: Lint and typecheck**

Run:

```bash
cd app && npx eslint --fix "src/app/(app)/table/[tableId].tsx" && npx eslint --max-warnings=0 "src/app/(app)/table/[tableId].tsx" && npx tsc --noEmit
```

Expected: no ESLint warnings, no TypeScript errors

---

### Task 7: Verificação

**Files:**
- Modify: none unless a check fails

**Interfaces:**
- Consumes: Tasks 1–6
- Produces: evidência de lint, typecheck, testes e smoke no Simulator

- [ ] **Step 1: Unit tests**

Run: `yarn vitest run app/src/lib/hide-on-scroll.test.ts`

Expected: PASS, 8 tests

- [ ] **Step 2: App lint and typecheck**

Run:

```bash
cd app && npx eslint --max-warnings=0 "src/app/(app)/_layout.tsx" "src/app/(app)/pos.tsx" "src/app/(app)/table/[tableId].tsx" "src/app/(app)/index.tsx" "src/app/(app)/alerts.tsx" "src/app/(app)/account.tsx" src/hooks/use-hide-on-scroll.ts src/state/chrome-scroll.tsx src/components/chrome-overlay.tsx src/components/waiter-tab-bar.tsx src/lib/hide-on-scroll.ts src/lib/hide-on-scroll.test.ts && npx tsc --noEmit
```

Expected: no warnings, no errors

- [ ] **Step 3: Simulator smoke on iPhone 17 Pro Max**

Use the running `npx expo run:ios --device "iPhone 17 Pro Max"` session. Metro/dev client, not Expo Go.

1. PDV: busca visível no topo, abaixo da status bar; rolar esconde busca; voltar ao topo mostra busca. Rolar para cima no meio da lista não mostra a busca.
2. Teclado na busca: overlay continua visível.
3. Mesa 01: header com voltar visível no topo; rolar esconde; topo mostra de novo. Rolar para cima no meio da lista não mostra o header.
4. Mesas, Alertas, PDV, Conta: menu some ao descer e volta ao subir.
5. Light e dark: conteúdo não fica atrás da status bar nem do home indicator com chrome visível.
6. Toque em produto/mesa com chrome oculto funciona.
7. Success ainda esconde o menu.

Android: `not-run` se não houver emulador.

- [ ] **Step 4: Login, senha e QR inalterados**

Confirm `app/src/app/login.tsx` and `src/sections/team/view/team-list-view.tsx` were not modified by this plan.
