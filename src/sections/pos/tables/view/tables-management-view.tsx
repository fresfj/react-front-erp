import type { Enterprise } from 'src/api/firestore/platform';
import type { DiningTable, TableSession } from 'src/api/firestore/tables';
import type { ComplementGroup } from 'src/sections/inventory/product/complement-rules';
import type {
  OnlineOrder,
  OnlineOrderItem,
  OnlinePayOnDeliveryMethod,
} from 'src/api/firestore/online-orders';

import { useSearchParams } from 'react-router-dom';
import { tableItemKey, sessionRemainingCharge } from '@erp/core';
import { useMemo, useState, useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Chip from '@mui/material/Chip';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Tooltip from '@mui/material/Tooltip';
import MenuList from '@mui/material/MenuList';
import MenuItem from '@mui/material/MenuItem';
import Skeleton from '@mui/material/Skeleton';
import { useTheme } from '@mui/material/styles';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { useEnterpriseProductsStore } from 'src/hooks/use-enterprise-products-store';

import { fCurrency } from 'src/utils/format-number';
import { getFirebaseErrorMessage } from 'src/utils/firebase-error';
import { digitsOnly, formatPhoneBr, isCompletePhoneBr } from 'src/utils/br-docs';

import { useTranslate } from 'src/locales';
import { varAlpha } from 'src/theme/styles';
import { DashboardContent } from 'src/layouts/dashboard';
import { getEnterprise } from 'src/api/firestore/platform';
import { listCashSessions } from 'src/api/firestore/cash-sessions';
import { subscribeOnlineOrders } from 'src/api/firestore/online-orders';
import { listComplementGroups } from 'src/api/firestore/product-complements';
import {
  createTable,
  updateTable,
  subscribeTables,
  closeTableSession,
  openNewTableSession,
  submitWaiterTableOrder,
  subscribeOpenTableSessions,
  setEnterpriseTableOrdersEnabled,
} from 'src/api/firestore/tables';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';
import { EmptyContent } from 'src/components/empty-content';
import { ErpTableAnalytic } from 'src/components/erp-table';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { usePopover, CustomPopover } from 'src/components/custom-popover';

import { useAuthContext } from 'src/auth/hooks';

import { TableQrDialog } from '../table-qr-dialog';
import { TableFormDialog } from '../table-form-dialog';
import { TableSessionDrawer } from '../table-session-drawer';
import { OrderTicketPrintDialog } from '../../order-ticket/order-ticket-print-dialog';

// ----------------------------------------------------------------------

function sessionOpenRemainingSubtotal(session: TableSession): number {
  if (typeof session.remainingSubtotal === 'number') return session.remainingSubtotal;
  return Number(session.subtotal || session.total || 0);
}

function sessionOpenRemainingCharge(session: TableSession): number {
  return sessionRemainingCharge(sessionOpenRemainingSubtotal(session), true);
}

function markPaidTicketItems(
  sessionOrders: OnlineOrder[],
  paidItemKeys: string[] | undefined
): OnlineOrderItem[] {
  const paid = new Set((paidItemKeys || []).map(String));
  return sessionOrders.flatMap((order) =>
    order.items.map((item, index) => {
      if (!paid.has(tableItemKey(order.id, index))) return item;
      const paidMark = 'Pago';
      return {
        ...item,
        notes: item.notes?.trim() ? `${item.notes.trim()} · ${paidMark}` : paidMark,
      };
    })
  );
}

function isAbortedSettleError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = String((error as { code?: unknown }).code ?? '').toLowerCase();
  return code === 'aborted' || code.endsWith('/aborted');
}

export function TablesManagementView() {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const { t: translate } = useTranslate('common');
  const { user } = useAuthContext();
  const enterpriseId = user?.enterpriseId as string | undefined;

  const [loading, setLoading] = useState(true);
  const [enterprise, setEnterprise] = useState<Enterprise | null>(null);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [openSessions, setOpenSessions] = useState<TableSession[]>([]);
  const [orders, setOrders] = useState<OnlineOrder[]>([]);
  const [complementGroups, setComplementGroups] = useState<ComplementGroup[]>([]);
  const { products, productsLoading } = useEnterpriseProductsStore(enterpriseId);

  const [formOpen, setFormOpen] = useState(false);
  const [editingTable, setEditingTable] = useState<DiningTable | null>(null);
  const [qrTable, setQrTable] = useState<DiningTable | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [sessionPhoneDraft, setSessionPhoneDraft] = useState<{
    sessionId: string;
    value: string;
  } | null>(null);
  const [ticketOrder, setTicketOrder] = useState<OnlineOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const [globalTablesEnabled, setGlobalTablesEnabled] = useState(true);
  const [hasOpenCash, setHasOpenCash] = useState<boolean>(true);

  const [searchParams, setSearchParams] = useSearchParams();
  const printPopover = usePopover();
  const [printMenuTable, setPrintMenuTable] = useState<DiningTable | null>(null);

  useEffect(() => {
    const paramTableId = searchParams.get('tableId');
    if (!paramTableId || tables.length === 0) return;
    const target = tables.find((t) => t.id === paramTableId);
    if (!target) return;
    setSelectedTableId(target.id);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('tableId');
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams, tables]);

  useEffect(() => {
    if (!enterpriseId) {
      setLoading(false);
      return undefined;
    }

    getEnterprise(enterpriseId)
      .then((ent) => {
        setEnterprise(ent);
        setGlobalTablesEnabled(ent?.onlineStore?.acceptTableOrders !== false);
      })
      .catch(() => {});

    listCashSessions(enterpriseId)
      .then((sess) => setHasOpenCash(sess.some((s) => s.status === 'open')))
      .catch(() => {});

    listComplementGroups(enterpriseId)
      .then((groups) => setComplementGroups(groups.filter((g) => g.active)))
      .catch(() => setComplementGroups([]));

    const unsubTables = subscribeTables(enterpriseId, (next) => {
      setTables(next.filter((t) => t.active));
      setLoading(false);
    });
    const unsubSessions = subscribeOpenTableSessions(enterpriseId, setOpenSessions);
    const unsubOrders = subscribeOnlineOrders(enterpriseId, setOrders);

    return () => {
      unsubTables();
      unsubSessions();
      unsubOrders();
    };
  }, [enterpriseId]);

  const sessionsByTableId = useMemo(() => {
    const map = new Map<string, TableSession[]>();
    openSessions.forEach((s) => {
      const list = map.get(s.tableId) || [];
      list.push(s);
      map.set(s.tableId, list);
    });
    map.forEach((list) =>
      list.sort((a, b) => String(a.openedAt || '').localeCompare(String(b.openedAt || '')))
    );
    return map;
  }, [openSessions]);

  const selectedTable = useMemo(
    () => (selectedTableId ? tables.find((t) => t.id === selectedTableId) ?? null : null),
    [selectedTableId, tables]
  );

  const selectedTableSessions = useMemo(
    () => (selectedTable ? sessionsByTableId.get(selectedTable.id) ?? [] : []),
    [selectedTable, sessionsByTableId]
  );

  const selectedSession = useMemo(
    () =>
      selectedTableSessions.find((s) => s.id === selectedSessionId) ||
      selectedTableSessions[0] ||
      null,
    [selectedSessionId, selectedTableSessions]
  );

  const selectedSessionOrders = useMemo(() => {
    if (!selectedSession) return [];
    return orders.filter((o) => o.tableSessionId === selectedSession.id);
  }, [orders, selectedSession]);

  const sessionPhoneFillKey = selectedSession?.id ?? '__new__';
  const sessionPhoneFill =
    sessionPhoneDraft && sessionPhoneDraft.sessionId === sessionPhoneFillKey
      ? sessionPhoneDraft.value
      : formatPhoneBr(
          isCompletePhoneBr(selectedSession?.customerPhone) ? '' : selectedSession?.customerPhone
        );

  const occupiedCount = tables.filter(
    (t) => t.status === 'occupied' || (sessionsByTableId.get(t.id)?.length || 0) > 0
  ).length;
  const availableCount = tables.length - occupiedCount;
  const openTotalAmount = openSessions.reduce(
    (acc, s) => acc + sessionOpenRemainingCharge(s),
    0
  );

  const handleSaveTable = useCallback(
    async (data: { number: string; label?: string; area?: string; capacity?: number }) => {
      if (!enterpriseId) return;
      setBusy(true);
      try {
        if (editingTable) {
          await updateTable(enterpriseId, editingTable.id, data);
          toast.success(`Mesa ${data.number} atualizada!`);
        } else {
          await createTable(enterpriseId, data);
          toast.success(`Mesa ${data.number} criada com QR Code!`);
        }
        setFormOpen(false);
        setEditingTable(null);
      } catch (error) {
        toast.error(getFirebaseErrorMessage(error, 'Erro ao salvar mesa'));
      } finally {
        setBusy(false);
      }
    },
    [editingTable, enterpriseId]
  );

  const handleCreateIndividualSession = useCallback(
    async (customerName: string, customerPhone: string) => {
      if (!enterpriseId || !selectedTable || !user) return;
      if (!isCompletePhoneBr(customerPhone)) {
        toast.error('Informe o telefone/WhatsApp da comanda com DDD.');
        return;
      }
      setBusy(true);
      try {
        const newId = await openNewTableSession(enterpriseId, {
          table: selectedTable,
          customerName,
          customerPhone: digitsOnly(customerPhone),
          waiterUid: String(user.id || user.uid || ''),
          waiterName: String(user.displayName || user.email || 'Garçom'),
        });
        setSelectedSessionId(newId);
        toast.success(`Comanda "${customerName}" aberta na Mesa ${selectedTable.number}!`);
      } catch (error) {
        toast.error(getFirebaseErrorMessage(error, 'Erro ao abrir comanda individual'));
      } finally {
        setBusy(false);
      }
    },
    [enterpriseId, selectedTable, user]
  );

  const handleSubmitWaiterOrder = useCallback(
    async (items: OnlineOrderItem[], notes?: string): Promise<boolean> => {
      if (!enterpriseId || !selectedTable || !user) return false;
      const sessionHasPhone = isCompletePhoneBr(selectedSession?.customerPhone);
      const fillHasPhone = isCompletePhoneBr(sessionPhoneFill);
      if (selectedSession && !sessionHasPhone && !fillHasPhone) {
        toast.error('Informe o telefone/WhatsApp da comanda com DDD.');
        return false;
      }
      if (!selectedSession && !fillHasPhone) {
        toast.error('Informe o telefone/WhatsApp da comanda com DDD.');
        return false;
      }
      setBusy(true);
      try {
        const waiterName = String(user.displayName || user.email || 'Garçom');
        const res = await submitWaiterTableOrder(enterpriseId, {
          table: selectedTable,
          activeSession: selectedSession,
          waiterUid: String(user.id || user.uid || ''),
          waiterName,
          items,
          notes,
          customerPhone: sessionHasPhone ? undefined : digitsOnly(sessionPhoneFill),
        });
        if (!selectedSession) {
          setSelectedSessionId(res.sessionId);
        }
        setSessionPhoneDraft(null);
        toast.success(`Pedido ${res.code} enviado para Em Preparo no Kanban!`);
        return true;
      } catch (error) {
        toast.error(getFirebaseErrorMessage(error, 'Erro ao lançar pedido na mesa'));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [enterpriseId, selectedSession, selectedTable, sessionPhoneFill, user]
  );

  const handleToggleGlobalTables = useCallback(async () => {
    if (!enterpriseId) return;
    const nextEnabled = !globalTablesEnabled;
    setGlobalTablesEnabled(nextEnabled);
    try {
      await setEnterpriseTableOrdersEnabled(enterpriseId, nextEnabled);
      toast.success(
        nextEnabled
          ? 'Pedidos por mesa liberados!'
          : 'Pedidos por mesa bloqueados temporariamente.'
      );
    } catch (error) {
      setGlobalTablesEnabled(!nextEnabled);
      toast.error(getFirebaseErrorMessage(error, 'Erro ao alterar status geral das mesas'));
    }
  }, [enterpriseId, globalTablesEnabled]);

  const handleToggleSingleTablePower = useCallback(
    async (table: DiningTable) => {
      if (!enterpriseId) return;
      const nextEnabled = !table.acceptingOrders;
      try {
        await updateTable(enterpriseId, table.id, { acceptingOrders: nextEnabled });
        toast.success(
          nextEnabled
            ? `Mesa ${table.number} ligada para receber pedidos!`
            : `Mesa ${table.number} desligada para novos pedidos.`
        );
      } catch (error) {
        toast.error(getFirebaseErrorMessage(error, 'Erro ao alterar status da mesa'));
      }
    },
    [enterpriseId]
  );

  const handleCloseTable = useCallback(
    async (paymentMethod: OnlinePayOnDeliveryMethod, includeServiceFee: boolean) => {
      if (!enterpriseId || !selectedTable || !selectedSession || !user) return;
      setBusy(true);
      try {
        const remaining = selectedTableSessions.filter((s) => s.id !== selectedSession.id);
        await closeTableSession(enterpriseId, {
          table: selectedTable,
          session: selectedSession,
          remainingOpenSessions: remaining,
          sessionOrders: selectedSessionOrders,
          products,
          paymentMethod,
          includeServiceFee,
          closedByUid: String(user.id || user.uid || ''),
          closedByEmail: user.email || undefined,
          closedByName: String(user.displayName || user.email || 'Garçom'),
        });
        toast.success(
          remaining.length > 0
            ? `Comanda ${selectedSession.customerName || ''} encerrada! Mesa ${selectedTable.number} segue aberta para as demais comandas.`
            : `Mesa ${selectedTable.number} encerrada e venda registrada no caixa!`
        );
        if (remaining.length > 0) {
          setSelectedSessionId(remaining[0].id);
        } else {
          setSelectedTableId(null);
          setSelectedSessionId(null);
        }
      } catch (error) {
        toast.error(
          isAbortedSettleError(error)
            ? translate('tablesBill.refreshPreBill')
            : getFirebaseErrorMessage(error, 'Erro ao encerrar comanda')
        );
      } finally {
        setBusy(false);
      }
    },
    [
      enterpriseId,
      products,
      selectedSession,
      selectedSessionOrders,
      selectedTable,
      selectedTableSessions,
      translate,
      user,
    ]
  );

  const handlePrintSessionComanda = useCallback(
    (table: DiningTable, session: TableSession, sessionOrds: OnlineOrder[], includeServiceFee: boolean) => {
      const items = markPaidTicketItems(sessionOrds, session.paidItemKeys);
      if (!items.length) {
        toast.info('Nenhum item lançado nesta comanda para imprimir.');
        return;
      }
      const remainingSubtotal = sessionOpenRemainingSubtotal(session);
      const remainingCharge = sessionRemainingCharge(remainingSubtotal, includeServiceFee);
      const serviceFee = includeServiceFee
        ? Math.round(remainingSubtotal * 0.1 * 100) / 100
        : 0;
      const amountPaid = Number(session.amountPaid || 0);
      const now = new Date().toISOString();
      const notes = [
        `Já pago: ${fCurrency(amountPaid)}`,
        `Falta pagar: ${fCurrency(remainingCharge)}`,
        includeServiceFee ? 'Inclui taxa de serviço (10%).' : '',
      ]
        .filter(Boolean)
        .join(' · ');
      setTicketOrder({
        id: session.id,
        code: `COM-M${table.number}`,
        status: 'accepted',
        fulfillmentStatus: 'preparing',
        customerName: session.customerName || `Mesa ${table.number}`,
        customerPhone: session.customerPhone || '',
        deliveryType: 'table',
        deliveryFee: serviceFee,
        paymentMethod: 'cash',
        paymentChannel: 'on_delivery',
        paymentStatus: 'pay_on_delivery',
        orderSource: 'waiter',
        tableId: table.id,
        tableNumber: table.number,
        tableSessionId: session.id,
        waiterName: session.waiterName,
        items,
        subtotal: remainingSubtotal,
        total: remainingCharge,
        notes,
        createdAt: session.openedAt || now,
        updatedAt: now,
      });
    },
    []
  );

  const handlePrintAllTableComandas = useCallback(
    (table: DiningTable, tableSessList: TableSession[]) => {
      const sessionIds = new Set(tableSessList.map((s) => s.id));
      const allOrds = orders.filter((o) => o.tableSessionId && sessionIds.has(o.tableSessionId));
      const items = tableSessList.flatMap((session) =>
        markPaidTicketItems(
          allOrds.filter((order) => order.tableSessionId === session.id),
          session.paidItemKeys
        )
      );
      if (!items.length) {
        toast.info('Nenhum item lançado nesta mesa para imprimir.');
        return;
      }
      const remainingSubtotal = tableSessList.reduce(
        (acc, session) => acc + sessionOpenRemainingSubtotal(session),
        0
      );
      const amountPaid = tableSessList.reduce(
        (acc, session) => acc + Number(session.amountPaid || 0),
        0
      );
      const remainingCharge = sessionRemainingCharge(remainingSubtotal, true);
      const serviceFee = Math.round(remainingSubtotal * 0.1 * 100) / 100;
      const now = new Date().toISOString();
      setTicketOrder({
        id: table.id,
        code: `MESA-${table.number}`,
        status: 'accepted',
        fulfillmentStatus: 'preparing',
        customerName: `Todas (${tableSessList.length} comandas)`,
        customerPhone: '',
        deliveryType: 'table',
        deliveryFee: serviceFee,
        paymentMethod: 'cash',
        paymentChannel: 'on_delivery',
        paymentStatus: 'pay_on_delivery',
        orderSource: 'waiter',
        tableId: table.id,
        tableNumber: table.number,
        items,
        subtotal: remainingSubtotal,
        total: remainingCharge,
        notes: `Já pago: ${fCurrency(amountPaid)} · Falta pagar: ${fCurrency(remainingCharge)} · Inclui taxa de serviço (10%).`,
        createdAt: now,
        updatedAt: now,
      });
    },
    [orders]
  );

  const handlePrintSingleOrder = useCallback(
    (order: OnlineOrder) => {
      if (!selectedTable) return;
      setTicketOrder({
        ...order,
        tableNumber: order.tableNumber || selectedTable.number,
        customerName: order.customerName || selectedSession?.customerName || `Mesa ${selectedTable.number}`,
        customerPhone: order.customerPhone || selectedSession?.customerPhone || '',
        waiterName: order.waiterName || selectedSession?.waiterName,
      });
    },
    [selectedSession, selectedTable]
  );

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading="Mesas"
        links={[
          { name: 'Dashboard', href: paths.dashboard.root },
          { name: 'PDV', href: paths.dashboard.pos.root },
          { name: 'Mesas' },
        ]}
        action={
          <Stack direction="row" spacing={isMobile ? 1 : 1.25} alignItems="center" flexWrap="wrap">
            {isMobile ? (
              <>
                <Tooltip
                  title={globalTablesEnabled ? 'Mesas Liberadas' : 'Mesas Bloqueadas'}
                >
                  <IconButton
                    onClick={handleToggleGlobalTables}
                    aria-label={globalTablesEnabled ? 'Mesas Liberadas' : 'Mesas Bloqueadas'}
                    sx={{
                      borderRadius: 1,
                      ...(globalTablesEnabled
                        ? {
                            color: 'success.dark',
                            bgcolor: varAlpha(theme.vars.palette.success.mainChannel, 0.16),
                            '&:hover': {
                              bgcolor: varAlpha(theme.vars.palette.success.mainChannel, 0.24),
                            },
                          }
                        : {
                            color: 'error.contrastText',
                            bgcolor: 'error.main',
                            '&:hover': {
                              bgcolor: 'error.dark',
                            },
                          }),
                    }}
                  >
                    <Iconify icon="solar:power-bold" width={20} />
                  </IconButton>
                </Tooltip>

                <Tooltip title="Nova Mesa">
                  <IconButton
                    aria-label="Nova Mesa"
                    onClick={() => {
                      setEditingTable(null);
                      setFormOpen(true);
                    }}
                    sx={{
                      borderRadius: 1,
                      bgcolor: 'primary.main',
                      color: 'primary.contrastText',
                      '&:hover': {
                        bgcolor: 'primary.dark',
                      },
                    }}
                  >
                    <Iconify icon="mingcute:add-line" width={20} />
                  </IconButton>
                </Tooltip>
              </>
            ) : (
              <>
                <Button
                  variant={globalTablesEnabled ? 'soft' : 'contained'}
                  color={globalTablesEnabled ? 'success' : 'error'}
                  startIcon={<Iconify icon="solar:power-bold" />}
                  onClick={handleToggleGlobalTables}
                >
                  {globalTablesEnabled ? 'Mesas Liberadas' : 'Mesas Bloqueadas'}
                </Button>

                <Button
                  variant="contained"
                  startIcon={<Iconify icon="mingcute:add-line" />}
                  onClick={() => {
                    setEditingTable(null);
                    setFormOpen(true);
                  }}
                >
                  Nova Mesa
                </Button>
              </>
            )}
          </Stack>
        }
        sx={{ mb: { xs: 3, md: 4 } }}
      />

      {!enterpriseId ? (
        <EmptyContent filled title="Nenhuma empresa vinculada" />
      ) : (
        <Stack spacing={3}>
          {!hasOpenCash && (
            <Alert
              severity="warning"
              action={
                <Button
                  component={RouterLink}
                  href={paths.dashboard.cash.root}
                  color="inherit"
                  size="small"
                  variant="outlined"
                >
                  Abrir Caixa
                </Button>
              }
            >
              <strong>Caixa fechado!</strong> Abra o caixa antes de lançar ou encerrar comandas de
              mesas.
            </Alert>
          )}

          {/* 4 Analytics Strip (Padrão Minimals ERP) */}
          <Card>
            <Scrollbar sx={{ minHeight: 108 }}>
              <Stack
                direction="row"
                divider={<Divider orientation="vertical" flexItem sx={{ borderStyle: 'dashed' }} />}
                sx={{ py: 2.5 }}
              >
                <ErpTableAnalytic
                  title="Total de Mesas"
                  primaryValue={`${tables.length}`}
                  secondaryValue="Mesas digitais ativas"
                  percent={100}
                  icon="ic:round-table-restaurant"
                  color={theme.vars.palette.info.main}
                />
                <ErpTableAnalytic
                  title="Livres"
                  primaryValue={`${availableCount}`}
                  secondaryValue="Disponíveis no salão"
                  percent={tables.length ? (availableCount / tables.length) * 100 : 0}
                  icon="solar:check-circle-bold-duotone"
                  color={theme.vars.palette.success.main}
                />
                <ErpTableAnalytic
                  title="Em Aberto"
                  primaryValue={`${occupiedCount}`}
                  secondaryValue={`${openSessions.length} comanda(s) ativa(s)`}
                  percent={tables.length ? (occupiedCount / tables.length) * 100 : 0}
                  icon="solar:fire-bold-duotone"
                  color={theme.vars.palette.warning.main}
                />
                <ErpTableAnalytic
                  title="Consumo Aberto"
                  primaryValue={fCurrency(openTotalAmount)}
                  secondaryValue={`${openSessions.length} comanda(s)`}
                  percent={100}
                  icon="solar:wallet-money-bold-duotone"
                  color={theme.vars.palette.primary.main}
                />
              </Stack>
            </Scrollbar>
          </Card>

          {/* Grid de Mesas */}
          {loading ? (
            <Box
              display="grid"
              gap={2.5}
              gridTemplateColumns={{
                xs: 'repeat(1, 1fr)',
                sm: 'repeat(2, 1fr)',
                md: 'repeat(3, 1fr)',
                lg: 'repeat(4, 1fr)',
              }}
            >
              {[...Array(4)].map((_, idx) => (
                <Skeleton key={idx} animation="wave" variant="rounded" height={196} />
              ))}
            </Box>
          ) : tables.length === 0 ? (
            <EmptyContent
              filled
              title="Nenhuma mesa cadastrada"
              description="Crie sua primeira mesa para gerar o QR Code exclusivo e liberar o atendimento do garçom."
              sx={{ py: 8 }}
            />
          ) : (
            <Box
              display="grid"
              gap={2.5}
              gridTemplateColumns={{
                xs: 'repeat(1, 1fr)',
                sm: 'repeat(2, 1fr)',
                md: 'repeat(3, 1fr)',
                lg: 'repeat(4, 1fr)',
              }}
            >
              {tables.map((tbl) => {
                const tableSessions = sessionsByTableId.get(tbl.id) ?? [];
                const isOccupied = tbl.status === 'occupied' || tableSessions.length > 0;
                const isTableStopped = !tbl.acceptingOrders || !globalTablesEnabled;
                const tableTotal = tableSessions.reduce(
                  (acc, s) => acc + sessionOpenRemainingCharge(s),
                  0
                );
                const firstSess = tableSessions[0];

                return (
                  <Card
                    key={tbl.id}
                    sx={{
                      p: 2.5,
                      border: `1.5px solid ${
                        isTableStopped
                          ? varAlpha(theme.vars.palette.error.mainChannel, 0.6)
                          : isOccupied
                            ? varAlpha(theme.vars.palette.warning.mainChannel, 0.5)
                            : varAlpha(theme.vars.palette.success.mainChannel, 0.32)
                      }`,
                      transition: 'transform 0.15s, box-shadow 0.15s',
                      '&:hover': { boxShadow: theme.customShadows.z8 },
                    }}
                  >
                    <Stack spacing={1.5}>
                      <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                        <Box
                          sx={{
                            width: 40,
                            height: 40,
                            borderRadius: 1.25,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                            color:
                              !tbl.acceptingOrders || !globalTablesEnabled
                                ? 'error.main'
                                : isOccupied
                                  ? 'warning.main'
                                  : 'success.main',
                            bgcolor: varAlpha(
                              !tbl.acceptingOrders || !globalTablesEnabled
                                ? theme.vars.palette.error.mainChannel
                                : isOccupied
                                  ? theme.vars.palette.warning.mainChannel
                                  : theme.vars.palette.success.mainChannel,
                              0.12
                            ),
                          }}
                        >
                          <Iconify
                            icon={
                              /bar|balc/i.test(tbl.area || '')
                                ? 'ic:baseline-table-bar'
                                : 'ic:round-table-restaurant'
                            }
                            width={24}
                          />
                        </Box>

                        <Stack direction="row" spacing={0.75} alignItems="center" sx={{ flexShrink: 0 }}>
                          <Tooltip
                            title={
                              tbl.acceptingOrders
                                ? 'Mesa ligada — clique para pausar pedidos'
                                : 'Mesa desligada — clique para liberar pedidos'
                            }
                          >
                            <IconButton
                              size="small"
                              color={tbl.acceptingOrders && globalTablesEnabled ? 'success' : 'error'}
                              onClick={() => handleToggleSingleTablePower(tbl)}
                              sx={{
                                bgcolor: varAlpha(
                                  tbl.acceptingOrders && globalTablesEnabled
                                    ? theme.vars.palette.success.mainChannel
                                    : theme.vars.palette.error.mainChannel,
                                  0.14
                                ),
                              }}
                            >
                              <Iconify icon="solar:power-bold" width={16} />
                            </IconButton>
                          </Tooltip>

                          <Label
                            variant="filled"
                            color={
                              isTableStopped
                                ? 'error'
                                : isOccupied
                                  ? 'warning'
                                  : 'success'
                            }
                          >
                            {!globalTablesEnabled
                              ? 'Fechada'
                              : !tbl.acceptingOrders
                                ? 'Pausada'
                                : isOccupied
                                  ? 'Aberta'
                                  : 'Livre'}
                          </Label>
                        </Stack>
                      </Stack>

                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="h5" noWrap sx={{ fontWeight: 800 }}>
                          Mesa {tbl.number}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" noWrap display="block">
                          {[tbl.area, tbl.capacity ? `${tbl.capacity} lugares` : null]
                            .filter(Boolean)
                            .join(' · ') || 'Salão principal'}
                        </Typography>
                      </Box>

                      {isOccupied && tableSessions.length > 0 ? (
                        <Box
                          sx={{
                            p: 1.25,
                            borderRadius: 1.25,
                            bgcolor: varAlpha(theme.vars.palette.warning.mainChannel, 0.1),
                          }}
                        >
                          <Stack direction="row" justifyContent="space-between" alignItems="baseline">
                            <Typography
                              variant="subtitle1"
                              color={theme.palette.mode === 'dark' ? 'warning.light' : 'warning.darker'}
                              sx={{ fontWeight: 800 }}
                            >
                              {fCurrency(tableTotal)}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {tableSessions.length}{' '}
                              {tableSessions.length === 1 ? 'comanda' : 'comandas'}
                            </Typography>
                          </Stack>

                          <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ mt: 0.75 }}>
                            {tableSessions.map((s, idx) => (
                              <Chip
                                key={s.id}
                                size="small"
                                label={`${s.customerName || `#${idx + 1}`} · ${fCurrency(sessionOpenRemainingCharge(s))}`}
                                onClick={() => {
                                  setSelectedTableId(tbl.id);
                                  setSelectedSessionId(s.id);
                                }}
                                sx={{ height: 22, fontSize: 11 }}
                              />
                            ))}
                          </Stack>
                        </Box>
                      ) : (
                        <Typography variant="body2" color="text.disabled" sx={{ py: 1.25 }}>
                          Pronta para receber clientes ou pedidos do garçom.
                        </Typography>
                      )}

                      <Stack direction="row" spacing={0.75}>
                        <Button
                          fullWidth
                          variant={isOccupied ? 'contained' : 'soft'}
                          color={isOccupied ? 'warning' : 'primary'}
                          onClick={() => {
                            setSelectedTableId(tbl.id);
                            setSelectedSessionId(firstSess?.id || null);
                          }}
                          startIcon={<Iconify icon="solar:clipboard-list-bold-duotone" width={17} />}
                        >
                          {isOccupied ? 'Comandas' : 'Pedir'}
                        </Button>

                        {isOccupied && firstSess && (
                          <Tooltip
                            title={
                              tableSessions.length > 1
                                ? 'Escolher comanda para imprimir'
                                : 'Imprimir comanda / pré-conta'
                            }
                          >
                            <IconButton
                              color="primary"
                              onClick={(e) => {
                                if (tableSessions.length === 1) {
                                  const sessOrds = orders.filter(
                                    (o) => o.tableSessionId === firstSess.id
                                  );
                                  handlePrintSessionComanda(tbl, firstSess, sessOrds, true);
                                } else {
                                  setPrintMenuTable(tbl);
                                  printPopover.onOpen(e);
                                }
                              }}
                              sx={{
                                border: `1px solid ${varAlpha(theme.vars.palette.primary.mainChannel, 0.36)}`,
                                borderRadius: 1,
                              }}
                            >
                              <Iconify icon="solar:printer-minimalistic-bold" width={18} />
                            </IconButton>
                          </Tooltip>
                        )}

                        <Tooltip title="QR Code exclusivo da mesa">
                          <IconButton
                            color="info"
                            onClick={() => setQrTable(tbl)}
                            sx={{
                              border: `1px solid ${varAlpha(theme.vars.palette.info.mainChannel, 0.36)}`,
                              borderRadius: 1,
                            }}
                          >
                            <Iconify icon="solar:qr-code-bold" width={18} />
                          </IconButton>
                        </Tooltip>
                        {!isOccupied && !firstSess && (
                        <Tooltip title="Editar mesa">
                          <IconButton
                            onClick={() => {
                              setEditingTable(tbl);
                              setFormOpen(true);
                            }}
                          >
                            <Iconify icon="solar:pen-bold" />
                          </IconButton>
                        </Tooltip>
                        )}
                      </Stack>
                    </Stack>
                  </Card>
                );
              })}
            </Box>
          )}
        </Stack>
      )}

      <TableFormDialog
        open={formOpen}
        currentTable={editingTable}
        busy={busy}
        onClose={() => {
          setFormOpen(false);
          setEditingTable(null);
        }}
        onSubmit={handleSaveTable}
      />

      <TableQrDialog
        open={Boolean(qrTable)}
        table={qrTable}
        storeSlug={enterprise?.onlineStore?.slug}
        storeName={enterprise?.tradeName || enterprise?.name}
        onClose={() => setQrTable(null)}
      />

      <TableSessionDrawer
        open={Boolean(selectedTable)}
        table={selectedTable}
        sessions={selectedTableSessions}
        selectedSessionId={selectedSession?.id || null}
        sessionOrders={selectedSessionOrders}
        products={products}
        complementGroups={complementGroups}
        productsLoading={productsLoading}
        busy={busy}
        onSelectSession={(id) => setSelectedSessionId(id)}
        onCreateSession={handleCreateIndividualSession}
        sessionPhoneFill={sessionPhoneFill}
        onSessionPhoneFillChange={(value) =>
          setSessionPhoneDraft({
            sessionId: sessionPhoneFillKey,
            value: formatPhoneBr(value),
          })
        }
        onClose={() => {
          setSelectedTableId(null);
          setSelectedSessionId(null);
          setSessionPhoneDraft(null);
        }}
        onSubmitOrder={handleSubmitWaiterOrder}
        onCloseTable={handleCloseTable}
        onPrintComanda={(includeFee) => {
          if (selectedTable && selectedSession) {
            handlePrintSessionComanda(
              selectedTable,
              selectedSession,
              selectedSessionOrders,
              includeFee
            );
          }
        }}
        onPrintSingleOrder={handlePrintSingleOrder}
      />

      {/* Popover de seleção da comanda ao clicar em Imprimir (quando há 2+ comandas na mesa) */}
      <CustomPopover
        open={printPopover.open}
        anchorEl={printPopover.anchorEl}
        onClose={() => {
          printPopover.onClose();
          setPrintMenuTable(null);
        }}
        slotProps={{ arrow: { placement: 'top-right' } }}
      >
        {printMenuTable && (
          <MenuList sx={{ minWidth: 230 }}>
            <Typography
              variant="overline"
              color="text.secondary"
              sx={{ px: 2, py: 0.75, display: 'block' }}
            >
              Imprimir · Mesa {printMenuTable.number}
            </Typography>
            {(sessionsByTableId.get(printMenuTable.id) ?? []).map((sess, idx) => (
              <MenuItem
                key={sess.id}
                onClick={() => {
                  const sessOrds = orders.filter((o) => o.tableSessionId === sess.id);
                  printPopover.onClose();
                  setPrintMenuTable(null);
                  handlePrintSessionComanda(printMenuTable, sess, sessOrds, true);
                }}
              >
                <Iconify icon="solar:printer-minimalistic-bold" width={18} sx={{ color: 'primary.main' }} />
                <Stack direction="row" justifyContent="space-between" spacing={1.5} sx={{ width: 1 }}>
                  <Typography variant="body2" noWrap>
                    {sess.customerName || `Comanda #${idx + 1}`}
                  </Typography>
                  <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.secondary' }}>
                    {fCurrency(sessionOpenRemainingCharge(sess))}
                  </Typography>
                </Stack>
              </MenuItem>
            ))}

            <Divider sx={{ borderStyle: 'dashed', my: 0.5 }} />

            <MenuItem
              onClick={() => {
                const list = sessionsByTableId.get(printMenuTable.id) ?? [];
                printPopover.onClose();
                setPrintMenuTable(null);
                handlePrintAllTableComandas(printMenuTable, list);
              }}
            >
              <Iconify icon="solar:documents-bold-duotone" width={18} sx={{ color: 'info.main' }} />
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                Todas as comandas (Mesa completa)
              </Typography>
            </MenuItem>
          </MenuList>
        )}
      </CustomPopover>

      {ticketOrder && (
        <OrderTicketPrintDialog
          open={Boolean(ticketOrder)}
          onClose={() => setTicketOrder(null)}
          order={ticketOrder}
          enterprise={enterprise}
        />
      )}
    </DashboardContent>
  );
}
