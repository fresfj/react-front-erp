import type { TablePendingAlert } from 'src/api/firestore/tables';

import { useRef, useMemo, useState, useEffect } from 'react';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Paper from '@mui/material/Paper';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { playLoudOrderAlertSound } from 'src/hooks/use-online-orders-monitor';

import { fCurrency } from 'src/utils/format-number';
import { getFirebaseErrorMessage } from 'src/utils/firebase-error';

import { varAlpha } from 'src/theme/styles';
import { getEffectivePermissions } from 'src/api/firestore/members';
import { subscribeTables, dismissTablePendingAlert } from 'src/api/firestore/tables';
import {
  listenForegroundStaffPush,
  registerStaffPushNotifications,
} from 'src/lib/table-alert/staff-push';
import {
  vibrateStaffDevice,
  showStaffTableAlertNotification,
  ensureStaffNotificationPermission,
} from 'src/lib/table-alert/staff-table-alert';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

import { useAuthContext } from 'src/auth/hooks';

// ----------------------------------------------------------------------

function formatAlertTitle(alert: TablePendingAlert): string {
  const mesa = `Mesa ${alert.tableNumber}`;
  if (alert.type === 'bill_payment_online') {
    return alert.amount
      ? `${mesa} está pagando online · ${fCurrency(alert.amount)}`
      : `${mesa} está pagando online`;
  }
  if (alert.type === 'bill_payment_table') {
    return alert.amount
      ? `${mesa} pediu a conta · ${fCurrency(alert.amount)}`
      : `${mesa} pediu a conta`;
  }
  return `${mesa} está chamando o garçom`;
}

export function TableAlertFloatingBanner() {
  const router = useRouter();
  const { user } = useAuthContext();
  const enterpriseId = user?.enterpriseId as string | undefined;
  const currentUid = (user?.uid || user?.id) as string | undefined;

  const perms = useMemo(
    () => getEffectivePermissions(user?.role, user?.permissions as string[] | undefined),
    [user?.permissions, user?.role]
  );

  const canMonitor = Boolean(
    enterpriseId &&
      (user?.platformAdmin ||
        user?.role === 'admin' ||
        user?.role === 'gestor' ||
        perms.has('tables') ||
        perms.has('pos'))
  );

  const [alerts, setAlerts] = useState<TablePendingAlert[]>([]);
  const [dismissingId, setDismissingId] = useState<string | null>(null);
  const seenIdsRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!canMonitor || !enterpriseId || !currentUid) return undefined;

    let unsubPush: () => void = () => undefined;
    let cancelled = false;

    const enableAlerts = () => {
      ensureStaffNotificationPermission()
        .then((permission) => {
          if (cancelled || permission !== 'granted') return undefined;
          return registerStaffPushNotifications(enterpriseId, currentUid);
        })
        .catch(() => undefined);
    };

    window.addEventListener('pointerdown', enableAlerts, { once: true });
    window.addEventListener('keydown', enableAlerts, { once: true });

    listenForegroundStaffPush()
      .then((unsub) => {
        if (cancelled) {
          unsub();
          return;
        }
        unsubPush = unsub;
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      unsubPush();
      window.removeEventListener('pointerdown', enableAlerts);
      window.removeEventListener('keydown', enableAlerts);
    };
  }, [canMonitor, currentUid, enterpriseId]);

  useEffect(() => {
    if (!canMonitor || !enterpriseId) {
      setAlerts([]);
      seenIdsRef.current = null;
      return undefined;
    }

    seenIdsRef.current = null;

    return subscribeTables(enterpriseId, (tables) => {
      const activeAlerts = tables
        .map((t) => t.pendingAlert)
        .filter((a): a is TablePendingAlert => Boolean(a && a.id))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

      if (seenIdsRef.current !== null) {
        const fresh = activeAlerts.filter((a) => !seenIdsRef.current?.has(a.id));
        if (fresh.length > 0) {
          playLoudOrderAlertSound();
          vibrateStaffDevice();
          fresh.forEach((alert) => {
            showStaffTableAlertNotification(alert).catch(() => undefined);
          });
        }
      }
      seenIdsRef.current = new Set(activeAlerts.map((a) => a.id));
      setAlerts(activeAlerts);
    });
  }, [canMonitor, enterpriseId]);

  if (!canMonitor || alerts.length === 0) return null;

  const current = alerts[0];
  const extraCount = alerts.length - 1;

  const handleDismiss = async () => {
    if (!enterpriseId) return;
    setDismissingId(current.id);
    try {
      await dismissTablePendingAlert(enterpriseId, current.tableId);
    } catch (error) {
      toast.error(getFirebaseErrorMessage(error, 'Não foi possível dispensar o alerta.'));
    } finally {
      setDismissingId(null);
    }
  };

  const handleViewComanda = () => {
    router.push(`${paths.dashboard.pos.tables}?tableId=${encodeURIComponent(current.tableId)}`);
  };

  return (
    <Box
      sx={{
        position: 'fixed',
        bottom: { xs: 16, sm: 24 },
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: (theme) => theme.zIndex.snackbar + 2,
        width: { xs: 'calc(100% - 24px)', sm: 'auto' },
        minWidth: { sm: 420 },
        maxWidth: 540,
      }}
    >
      <Paper
        elevation={12}
        sx={{
          px: 2.5,
          py: 2,
          borderRadius: 2,
          bgcolor: (theme) =>
            theme.palette.mode === 'dark'
              ? '#2B1619'
              : varAlpha(theme.vars.palette.error.lighterChannel, 0.96),
          border: (theme) =>
            `1.5px solid ${varAlpha(theme.vars.palette.error.mainChannel, 0.45)}`,
          boxShadow: (theme) =>
            `0 12px 32px ${varAlpha(theme.vars.palette.error.mainChannel, 0.22)}`,
        }}
      >
        <Stack direction="row" spacing={1.5} alignItems="flex-start">
          <Iconify
            icon="solar:danger-circle-linear"
            width={24}
            sx={{ color: 'error.main', mt: 0.2, flexShrink: 0 }}
          />

          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 800, color: 'text.primary' }}>
              {formatAlertTitle(current)}
            </Typography>

            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
              {current.waiterName
                ? `Garçom da mesa: ${current.waiterName}`
                : current.customerName
                  ? `Solicitante: ${current.customerName}`
                  : current.tableArea
                    ? `Área: ${current.tableArea}`
                    : 'Aguardando atendimento na mesa'}
              {extraCount > 0 ? ` · +${extraCount} chamado(s)` : ''}
            </Typography>

            <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mt: 1.75 }}>
              <Button
                variant="contained"
                color="error"
                size="medium"
                onClick={handleViewComanda}
                sx={{ fontWeight: 800, borderRadius: 1.25, px: 2.25 }}
              >
                Ver comanda
              </Button>

              <Button
                variant="text"
                color="inherit"
                size="medium"
                disabled={dismissingId === current.id}
                onClick={handleDismiss}
                sx={{ fontWeight: 700 }}
              >
                Fechar
              </Button>
            </Stack>
          </Box>
        </Stack>
      </Paper>
    </Box>
  );
}
