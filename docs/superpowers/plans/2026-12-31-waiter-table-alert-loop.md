# Loop de alerta de mesa no app do Garçom Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Com o app aberto, alerta de mesa não visto toca `bell.wav` a cada 6 s e vibra em pulsos a cada 2 s; o card da mesa balança o sino até Atendi.

**Architecture:** Funções puras em `table-alert-loop.ts` decidem `shouldRing` a partir dos alertas e da mesa aberta. O hook `useTableAlertLoop` é o único dono de áudio e vibração. O layout autenticado assina as mesas, lê a rota e liga o hook. `AlertBanner` deixa de vibrar. `TableCard` anima `bell-outline` com Reanimated. Sem CRM, sem FCM, sem rules.

**Tech Stack:** Expo SDK 58, `expo-audio` ~58.0.12, Expo Router, React Native 0.88 (`Vibration`, `AppState`, `AccessibilityInfo`), `react-native-reanimated` 4.7.1, `@erp/core` (`STAFF_ALERT_VIBRATE_PATTERN`), Vitest na raiz.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-31-waiter-table-alert-loop-design.md`
- Só `app/`. Sem CRM, rules, Functions ou payload FCM
- Os três tipos de `pendingAlert` entram no loop
- Não vista: mesa com `pendingAlert.id` cujo `tableId` não é a tela `/table/[tableId]` montada
- Abrir a mesa silencia só essa mesa neste aparelho. Voltar sem Atendi recomeça. Outra mesa pendente mantém o loop
- Login com alerta pendente liga o loop
- Som: cópia de `public/assets/sounds/bell.wav` em `app/assets/sounds/bell.wav`. Toca já e a cada 6 s. Um player
- Mute `@waiter:soundEnabled` desliga só o som. Default ligado
- Vibração: `STAFF_ALERT_VIBRATE_PATTERN` a cada 2 s enquanto o loop estiver ligado, inclusive com mute. `Vibration.cancel()` ao parar
- Loop só com `AppState` `active`. Background: para som e cancela vibração
- Segundo plano: notificação do sistema atual. Sem mudar `functions/table-alerts.js`
- Banner 8 s permanece. Banner não vibra
- Animação só no card da aba Mesas. `bell-outline`. Rotate `-12deg` → `12deg` → `0`, ciclo ~700 ms
- Reduce Motion: sino estático, vermelho
- Ícones: kit `Icon` + MaterialCommunityIcons
- Áudio: `expo-audio`. Confirmar com `npx @expo/agent-cli docs:search`. Install só via agent-cli. Sem microfone. Sem playback em background
- `playsInSilentMode: true` para o garçom ouvir com o iPhone no silencioso. Mute de Conta continua sendo o silêncio do produto
- Visual: tokens CRM. Reanimated só `transform` / `opacity`
- i18n: nenhuma chave nova
- App: `npx eslint --max-warnings=0` e `npx tsc --noEmit` em `app/`
- Testes: `yarn vitest run app/src/lib/table-alert-loop.test.ts` na raiz
- Commit só quando o usuário pedir
- Smoke nativo sem Simulator = `not-run`. Proibido PASS falso
- Simulator não prova vibração
- Não logar token, PII ou payload de alerta

## File map

| File | Responsibility |
|------|----------------|
| `app/src/lib/table-alert-loop.ts` | Coleta alertas, lê `tableId` da rota, calcula `shouldRing` |
| `app/src/lib/table-alert-loop.test.ts` | Casos de mesa vista, duas mesas, mesa inativa, path |
| `app/assets/sounds/bell.wav` | WAV no bundle Expo |
| `app/package.json` | Dependência `expo-audio` |
| `app/app.json` | Plugin `expo-audio` sem microfone e sem background playback |
| `app/src/hooks/use-table-alert-loop.ts` | Player, timers, AppState, mute, vibração |
| `app/src/app/(app)/_layout.tsx` | Guarda mesas, passa rota, monta o hook |
| `app/src/components/alert-banner.tsx` | Banner 8 s sem `Vibration` |
| `app/src/components/table-card.tsx` | Sino `bell-outline` com balanço |

---

### Task 1: Regras puras do loop

**Files:**
- Create: `app/src/lib/table-alert-loop.ts`
- Create: `app/src/lib/table-alert-loop.test.ts`

**Interfaces:**
- Consumes: nada
- Produces:
  - `TABLE_ALERT_SOUND_INTERVAL_MS = 6000`
  - `TABLE_ALERT_VIBRATE_INTERVAL_MS = 2000`
  - `PendingAlertRef = { tableId: string; alertId: string }`
  - `collectPendingAlertRefs(tables: Array<{ id: string; active: boolean; pendingAlert?: { id?: string } | null }>): PendingAlertRef[]`
  - `shouldRingTableAlerts(alerts: PendingAlertRef[], viewedTableId: string | null): boolean`
  - `viewedTableIdFromPath(pathname: string): string | null`

- [ ] **Step 1: Write the failing test**

Create `app/src/lib/table-alert-loop.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import {
  collectPendingAlertRefs,
  shouldRingTableAlerts,
  TABLE_ALERT_SOUND_INTERVAL_MS,
  TABLE_ALERT_VIBRATE_INTERVAL_MS,
  viewedTableIdFromPath,
} from './table-alert-loop';

describe('table-alert-loop intervals', () => {
  it('locks sound at 6s and vibration at 2s', () => {
    expect(TABLE_ALERT_SOUND_INTERVAL_MS).toBe(6000);
    expect(TABLE_ALERT_VIBRATE_INTERVAL_MS).toBe(2000);
  });
});

describe('collectPendingAlertRefs', () => {
  it('keeps active tables with alert id', () => {
    expect(
      collectPendingAlertRefs([
        { id: 't1', active: true, pendingAlert: { id: 'a1' } },
        { id: 't2', active: true, pendingAlert: null },
        { id: 't3', active: false, pendingAlert: { id: 'a3' } },
        { id: 't4', active: true, pendingAlert: { id: '' } },
      ])
    ).toEqual([{ tableId: 't1', alertId: 'a1' }]);
  });
});

describe('shouldRingTableAlerts', () => {
  const one = [{ tableId: 't1', alertId: 'a1' }];
  const two = [
    { tableId: 't1', alertId: 'a1' },
    { tableId: 't2', alertId: 'a2' },
  ];

  it('stays quiet with zero alerts', () => {
    expect(shouldRingTableAlerts([], null)).toBe(false);
  });

  it('rings when one alert is unseen', () => {
    expect(shouldRingTableAlerts(one, null)).toBe(true);
  });

  it('stops when the only pending table is open', () => {
    expect(shouldRingTableAlerts(one, 't1')).toBe(false);
  });

  it('keeps ringing when another table is still pending', () => {
    expect(shouldRingTableAlerts(two, 't1')).toBe(true);
  });
});

describe('viewedTableIdFromPath', () => {
  it('reads table id from the table route', () => {
    expect(viewedTableIdFromPath('/table/abc123')).toBe('abc123');
    expect(viewedTableIdFromPath('/(app)/table/abc123')).toBe('abc123');
  });

  it('returns null outside the table screen', () => {
    expect(viewedTableIdFromPath('/')).toBeNull();
    expect(viewedTableIdFromPath('/alerts')).toBeNull();
    expect(viewedTableIdFromPath('/pos')).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run from repo root:

```bash
yarn vitest run app/src/lib/table-alert-loop.test.ts
```

Expected: FAIL with `Failed to resolve import "./table-alert-loop"` or `collectPendingAlertRefs is not a function`.

- [ ] **Step 3: Write minimal implementation**

Create `app/src/lib/table-alert-loop.ts`:

```ts
/**
 * Pure table-alert loop rules. No React Native imports (vitest-safe).
 */

export const TABLE_ALERT_SOUND_INTERVAL_MS = 6000;
export const TABLE_ALERT_VIBRATE_INTERVAL_MS = 2000;

export type PendingAlertRef = {
  tableId: string;
  alertId: string;
};

export function collectPendingAlertRefs(
  tables: Array<{ id: string; active: boolean; pendingAlert?: { id?: string } | null }>
): PendingAlertRef[] {
  return tables.flatMap((table) => {
    const alertId = table.pendingAlert?.id?.trim() ?? '';
    if (!table.active || !alertId) return [];
    return [{ tableId: table.id, alertId }];
  });
}

export function shouldRingTableAlerts(
  alerts: PendingAlertRef[],
  viewedTableId: string | null
): boolean {
  return alerts.some((alert) => alert.tableId !== viewedTableId);
}

export function viewedTableIdFromPath(pathname: string): string | null {
  const match = /(?:^|\/)table\/([^/?#]+)/.exec(pathname);
  const raw = match?.[1];
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
yarn vitest run app/src/lib/table-alert-loop.test.ts
```

Expected: PASS, 8 tests.

- [ ] **Step 5: Commit**

Skip unless the user asked to commit.

---

### Task 2: WAV no bundle e `expo-audio`

**Files:**
- Create: `app/assets/sounds/bell.wav`
- Modify: `app/package.json`
- Modify: `app/app.json`

**Interfaces:**
- Consumes: `public/assets/sounds/bell.wav`
- Produces: asset `require('../../assets/sounds/bell.wav')` resolvível a partir de `app/src/hooks/`; módulo `expo-audio` instalado

- [ ] **Step 1: Confirm SDK audio docs**

From `app/`:

```bash
npx @expo/agent-cli docs:search "expo-audio useAudioPlayer setAudioModeAsync"
```

Expected: hit em `sdk/audio.md` da SDK 58, pacote `expo-audio`.

- [ ] **Step 2: Copy the WAV**

From repo root:

```bash
mkdir -p app/assets/sounds
cp public/assets/sounds/bell.wav app/assets/sounds/bell.wav
```

Expected: `app/assets/sounds/bell.wav` existe e tem o mesmo tamanho que `public/assets/sounds/bell.wav`.

- [ ] **Step 3: Install expo-audio**

From `app/`:

```bash
npx @expo/agent-cli install expo-audio
```

Expected: `app/package.json` lista `expo-audio`. Sem `yarn add` na raiz.

- [ ] **Step 4: Add the config plugin without microphone or background playback**

In `app/app.json`, add this plugin entry next to the other plugins (keep existing plugins):

```json
[
  "expo-audio",
  {
    "microphonePermission": false,
    "recordAudioAndroid": false,
    "enableBackgroundPlayback": false,
    "enableBackgroundRecording": false
  }
]
```

Do not add `NSMicrophoneUsageDescription`. Do not add Android `RECORD_AUDIO`. `VIBRATE` já está em `android.permissions`.

- [ ] **Step 5: Commit**

Skip unless the user asked to commit.

Native rebuild (`npx expo run:ios`) fica para a Task 6, depois do código.

---

### Task 3: Hook do loop

**Files:**
- Create: `app/src/hooks/use-table-alert-loop.ts`

**Interfaces:**
- Consumes:
  - `shouldRing: boolean` from Task 1 via the layout
  - `useSound()` → `{ soundEnabled: boolean }`
  - `useAudioPlayer`, `setAudioModeAsync` from `expo-audio`
  - `STAFF_ALERT_VIBRATE_PATTERN` from `@erp/core`
  - `TABLE_ALERT_SOUND_INTERVAL_MS`, `TABLE_ALERT_VIBRATE_INTERVAL_MS`
- Produces: `useTableAlertLoop(shouldRing: boolean): void`

- [ ] **Step 1: Write the hook**

Create `app/src/hooks/use-table-alert-loop.ts`:

```ts
/**
 * Foreground table-alert loop: bell.wav every 6s and vibration pulses every 2s.
 * Mute stops sound only. Background stops both.
 */

import { useEffect, useRef } from 'react';
import { AppState, Vibration } from 'react-native';
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { STAFF_ALERT_VIBRATE_PATTERN } from '@erp/core';

import { useSound } from '@/hooks/use-sound';
import {
  TABLE_ALERT_SOUND_INTERVAL_MS,
  TABLE_ALERT_VIBRATE_INTERVAL_MS,
} from '@/lib/table-alert-loop';

const BELL_SOURCE = require('../../assets/sounds/bell.wav');

function pulseVibration() {
  try {
    Vibration.vibrate([...STAFF_ALERT_VIBRATE_PATTERN]);
  } catch {
    // Simulator and some OS builds reject vibration.
  }
}

export function useTableAlertLoop(shouldRing: boolean) {
  const { soundEnabled } = useSound();
  const player = useAudioPlayer(BELL_SOURCE);
  const soundTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const vibrateTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const appActive = useRef(AppState.currentState === 'active');

  useEffect(() => {
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: false,
    }).catch(() => {});
  }, []);

  useEffect(() => {
    const clearTimers = () => {
      if (soundTimer.current) {
        clearInterval(soundTimer.current);
        soundTimer.current = null;
      }
      if (vibrateTimer.current) {
        clearInterval(vibrateTimer.current);
        vibrateTimer.current = null;
      }
    };

    const stopAll = () => {
      clearTimers();
      try {
        player.pause();
      } catch {
        // Player may already be released.
      }
      Vibration.cancel();
    };

    const playBell = () => {
      if (!soundEnabled) return;
      try {
        player.seekTo(0);
        player.play();
      } catch {
        // Keep vibration if playback fails.
      }
    };

    const startIfNeeded = () => {
      stopAll();
      if (!shouldRing || !appActive.current) return;

      pulseVibration();
      vibrateTimer.current = setInterval(pulseVibration, TABLE_ALERT_VIBRATE_INTERVAL_MS);

      if (soundEnabled) {
        playBell();
        soundTimer.current = setInterval(playBell, TABLE_ALERT_SOUND_INTERVAL_MS);
      }
    };

    startIfNeeded();

    const sub = AppState.addEventListener('change', (next) => {
      appActive.current = next === 'active';
      startIfNeeded();
    });

    return () => {
      sub.remove();
      stopAll();
    };
  }, [player, shouldRing, soundEnabled]);
}
```

- [ ] **Step 2: Typecheck the hook in isolation after Task 4 wires imports**

Do not run lint yet if `require` asset types fail; Task 6 is the gate.

- [ ] **Step 3: Commit**

Skip unless the user asked to commit.

---

### Task 4: Layout autenticado e banner sem vibração

**Files:**
- Modify: `app/src/app/(app)/_layout.tsx`
- Modify: `app/src/components/alert-banner.tsx`

**Interfaces:**
- Consumes:
  - `collectPendingAlertRefs`, `shouldRingTableAlerts`, `viewedTableIdFromPath`
  - `useTableAlertLoop(shouldRing: boolean): void`
  - `DiningTable[]` from `subscribeTables`
- Produces: layout passa `shouldRing` ao hook; banner sem vibração

- [ ] **Step 1: Stop banner vibration**

Replace `app/src/components/alert-banner.tsx` with:

```tsx
/**
 * app/src/components/alert-banner.tsx
 *
 * In-app foreground alert banner (Task 11, §10.5).
 *
 * Rendered as an absolute overlay from (app)/_layout.tsx when a table-alert
 * notification arrives while the app is in the foreground. Auto-dismisses
 * after 8 seconds. Sound and vibration belong to useTableAlertLoop.
 *
 * Tap the main area  → onPress(tableId)   – parent navigates + dismisses
 * Tap ✕              → onDismiss()        – parent dismisses
 * Timer 8 s          → onDismiss()
 */

import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';

// ----------------------------------------------------------------------

export type BannerAlertPayload = {
  title: string;
  body: string;
  tableId: string;
};

type AlertBannerProps = {
  payload: BannerAlertPayload;
  onDismiss: () => void;
  onPress: (tableId: string) => void;
};

// ----------------------------------------------------------------------

export function AlertBanner({ payload, onDismiss, onPress }: AlertBannerProps) {
  const { body, tableId, title } = payload;
  const { color, tokens } = useTheme();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    const timer = setTimeout(onDismiss, 8000);
    return () => {
      clearTimeout(timer);
    };
    // timer once on mount only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrapper, { top: insets.top + tokens.spacing.unit }]}
    >
      <Pressable
        style={[
          styles.container,
          { backgroundColor: color.background.paper, shadowColor: color.common.black },
        ]}
        onPress={() => onPress(tableId)}
      >
        <View style={styles.content}>
          <Text numberOfLines={1} variant="subtitle2" style={[styles.title, { color: color.text.primary }]}>
            {title}
          </Text>
          <Text numberOfLines={2} variant="body2" style={[styles.body, { color: color.text.secondary }]}>
            {body}
          </Text>
        </View>
        <Pressable hitSlop={12} style={styles.closeHit} onPress={onDismiss}>
          <Text variant="subtitle1" style={[styles.close, { color: color.text.secondary }]}>
            ✕
          </Text>
        </Pressable>
      </Pressable>
    </View>
  );
}

// ----------------------------------------------------------------------

const styles = StyleSheet.create({
  body: {
    fontSize: 13,
    marginTop: 2,
  },
  close: {
    fontSize: 16,
    fontWeight: '600',
  },
  closeHit: {
    padding: 4,
  },
  container: {
    alignItems: 'center',
    borderRadius: 16,
    elevation: 8,
    flexDirection: 'row',
    marginHorizontal: 12,
    paddingHorizontal: 16,
    paddingVertical: 16,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
  },
  content: {
    flex: 1,
    paddingRight: 8,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
  },
  wrapper: {
    left: 0,
    position: 'absolute',
    right: 0,
    zIndex: 1000,
  },
});
```

- [ ] **Step 2: Wire tables, route, and hook in the authenticated layout**

In `app/src/app/(app)/_layout.tsx`:

1. Change the expo-router import to:

```ts
import { Redirect, Tabs, usePathname, useRouter } from 'expo-router';
```

2. Add imports:

```ts
import { useTableAlertLoop } from '@/hooks/use-table-alert-loop';
import {
  collectPendingAlertRefs,
  shouldRingTableAlerts,
  viewedTableIdFromPath,
} from '@/lib/table-alert-loop';
```

3. Inside `AppLayout`, after existing state:

```ts
  const pathname = usePathname();
  const [tables, setTables] = useState<DiningTable[]>([]);
```

4. In the `subscribeTables` callback, first line after receiving `rows`:

```ts
      setTables(rows);
```

Keep badge, first-snapshot banner silence, and FCM logic unchanged. Login hydration still skips the banner; the loop uses `tables` and does **not** skip the first snapshot.

5. After the tables subscription effect, add:

```ts
  const pendingAlerts = collectPendingAlertRefs(tables);
  const viewedTableId = viewedTableIdFromPath(pathname);
  const shouldRing = shouldRingTableAlerts(pendingAlerts, viewedTableId);
  useTableAlertLoop(shouldRing);
```

6. Update the file header comment: Firestore detection still shows the banner; vibration is owned by `useTableAlertLoop`.

- [ ] **Step 3: Commit**

Skip unless the user asked to commit.

---

### Task 5: Sino animado no card da mesa

**Files:**
- Modify: `app/src/components/table-card.tsx`

**Interfaces:**
- Consumes: `hasAlert` já derivado de `table.pendingAlert?.id`; `Icon` `alerts`; `color.error.main`
- Produces: sino balança enquanto `hasAlert`; Reduce Motion deixa o sino estático

- [ ] **Step 1: Replace the static bell with an animated bell**

Rewrite `app/src/components/table-card.tsx` to:

```tsx
/**
 * Dining table card: equal height, status by color, bell for pending call,
 * table total highlighted so the waiter sees the open amount at a glance.
 */

import type { DiningTable } from '@erp/core';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, TouchableOpacity, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Card, Icon, Text } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';

// ----------------------------------------------------------------------

type Props = {
  table: DiningTable;
  openSessionsCount: number;
  tableTotal: number;
  onPress: () => void;
};

const CARD_MIN_HEIGHT = 168;
const BELL_SWING_DEG = 12;
const BELL_SWING_MS = 175;

function formatMoney(value: number) {
  return `R$ ${value.toFixed(2).replace('.', ',')}`;
}

function TableAlertBell({ color }: { color: string }) {
  const rotation = useSharedValue(0);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduceMotion(enabled);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      rotation.value = 0;
      return undefined;
    }
    rotation.value = withRepeat(
      withSequence(
        withTiming(-BELL_SWING_DEG, { duration: BELL_SWING_MS, easing: Easing.inOut(Easing.quad) }),
        withTiming(BELL_SWING_DEG, { duration: BELL_SWING_MS * 2, easing: Easing.inOut(Easing.quad) }),
        withTiming(0, { duration: BELL_SWING_MS, easing: Easing.inOut(Easing.quad) })
      ),
      -1,
      false
    );
    return undefined;
  }, [reduceMotion, rotation]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }));

  return (
    <Animated.View style={animatedStyle}>
      <Icon color={color} name="alerts" size={20} />
    </Animated.View>
  );
}

// ----------------------------------------------------------------------

export function TableCard({ table, openSessionsCount, tableTotal, onPress }: Props) {
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const hasAlert = Boolean(table.pendingAlert?.id);
  const isOccupied = table.status === 'occupied' || openSessionsCount > 0;
  const iconColor = hasAlert
    ? color.error.main
    : isOccupied
      ? color.warning.main
      : color.success.main;
  const totalColor = isOccupied ? color.warning.darker : color.text.disabled;

  return (
    <TouchableOpacity activeOpacity={0.75} onPress={onPress} style={styles.wrapper}>
      <Card
        style={[
          styles.card,
          {
            borderColor: hasAlert
              ? color.error.light
              : isOccupied
                ? color.warning.light
                : color.success.light,
            borderWidth: 1.5,
            flex: 1,
          },
        ]}
      >
        <View style={styles.row}>
          <View
            style={[
              styles.iconBox,
              {
                backgroundColor: hasAlert
                  ? color.error.lighter
                  : isOccupied
                    ? color.warning.lighter
                    : color.success.lighter,
                borderRadius: tokens.radius.md,
              },
            ]}
          >
            <Icon color={iconColor} name="tables" size={24} />
          </View>
          {hasAlert ? <TableAlertBell color={color.error.main} /> : null}
        </View>

        <Text numberOfLines={1} variant="h5" style={{ marginTop: tokens.spacing.unit }}>
          {t('tables.tableNumber', { number: table.number })}
        </Text>

        <Text
          numberOfLines={1}
          variant="caption"
          style={{ color: color.text.secondary, marginTop: 4, minHeight: 16 }}
        >
          {table.area?.trim() || t('tables.area.default')}
        </Text>

        <View
          style={[
            styles.totalBox,
            {
              backgroundColor: isOccupied
                ? color.warning.lighter
                : color.background.neutral,
              borderRadius: tokens.radius.md,
            },
          ]}
        >
          <Text variant="subtitle1" style={{ color: totalColor, fontWeight: '800' }}>
            {formatMoney(tableTotal)}
          </Text>
          <Text variant="caption" style={{ color: color.text.secondary, minHeight: 16 }}>
            {openSessionsCount > 0
              ? tableTotal > 0
                ? `${openSessionsCount} ${t('tables.sessionCount')} · ${t('tables.totalWithFee')}`
                : `${openSessionsCount} ${t('tables.sessionCount')}`
              : ' '}
          </Text>
        </View>
      </Card>
    </TouchableOpacity>
  );
}

// ----------------------------------------------------------------------

const styles = StyleSheet.create({
  card: {
    flex: 1,
    minHeight: CARD_MIN_HEIGHT,
    padding: 16,
  },
  iconBox: {
    alignItems: 'center',
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 40,
  },
  totalBox: {
    marginTop: 12,
    minHeight: 56,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  wrapper: {
    flex: 1,
    margin: 8,
    minHeight: CARD_MIN_HEIGHT,
  },
});
```

Cycle duration: 175 + 350 + 175 = 700 ms. Matches the spec.

- [ ] **Step 2: Commit**

Skip unless the user asked to commit.

---

### Task 6: Gates e smoke

**Files:**
- Modify: os `.ts`/`.tsx` das tasks 1–5, só se lint/tsc falhar
- Test: `app/src/lib/table-alert-loop.test.ts`

**Interfaces:**
- Consumes: entregáveis das tasks 1–5
- Produces: lint, tsc e vitest verdes; smoke nativo honesto

- [ ] **Step 1: Unit tests**

From repo root:

```bash
yarn vitest run app/src/lib/table-alert-loop.test.ts
```

Expected: PASS.

- [ ] **Step 2: ESLint zero warnings on touched app files**

From `app/`:

```bash
npx eslint --fix src/lib/table-alert-loop.ts src/lib/table-alert-loop.test.ts src/hooks/use-table-alert-loop.ts src/app/\(app\)/_layout.tsx src/components/alert-banner.tsx src/components/table-card.tsx
npx eslint --max-warnings=0 src/lib/table-alert-loop.ts src/lib/table-alert-loop.test.ts src/hooks/use-table-alert-loop.ts src/app/\(app\)/_layout.tsx src/components/alert-banner.tsx src/components/table-card.tsx
```

Expected: exit 0, zero warnings.

If `perfectionist/sort-imports` falhar, aceitar o `--fix` e rerodar `--max-warnings=0`.

- [ ] **Step 3: Typecheck**

From `app/`:

```bash
npx tsc --noEmit
```

Expected: exit 0.

Also from repo root, because workspace rules require it after `.ts`/`.tsx` edits:

```bash
./node_modules/.bin/tsc --noEmit
```

Expected: exit 0.

- [ ] **Step 4: Native rebuild because expo-audio is a native module**

Stop the current Metro/`expo run:ios` if it is running. From `app/`:

```bash
npx @expo/agent-cli docs:search "expo-audio"
npx expo run:ios --device "iPhone 17 Pro Max"
```

Expected: build succeeds. JS reload alone is not enough after installing `expo-audio`.

- [ ] **Step 5: Manual smoke**

On Simulator, mark vibration as `not-run`. Check:

1. Login with a pending alert: bell plays and repeats ~6 s; table card bell swings.
2. Open that table: sound stops if it was the only unseen alert.
3. Back without Atendi: loop resumes.
4. Account mute: sound stops; swing continues.
5. Background the app: sound stops. Foreground: loop resumes if alert still unseen.

Physical device: same list plus vibration pulses. Simulator CoreHaptics errors do not count as vibration proof.

- [ ] **Step 6: Commit**

Skip unless the user asked to commit.

## Spec coverage

| Spec item | Task |
|-----------|------|
| `shouldRing` / vista / duas mesas / inativa | 1 |
| WAV no bundle | 2 |
| `expo-audio`, sem mic, sem background playback | 2–3 |
| Loop 6 s / vibração 2 s / mute / AppState | 3–4 |
| Login com alerta pendente | 4 (`tables` inclui o primeiro snapshot) |
| Banner 8 s sem vibração | 4 |
| Sino no card + Reduce Motion | 5 |
| Sem Iconify / sem FCM / sem CRM | Global Constraints |
| Testes unidade + smoke | 1 e 6 |
