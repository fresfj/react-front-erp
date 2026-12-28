import type { Customer } from 'src/api/firestore/customers';
import type { LoyaltyCard, LoyaltyLedgerEntry } from 'src/api/firestore/loyalty';

import { useMemo, useState, useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import Skeleton from '@mui/material/Skeleton';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import CardHeader from '@mui/material/CardHeader';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { useBoolean } from 'src/hooks/use-boolean';

import { fDateTime } from 'src/utils/format-time';
import { formatPhoneBr } from 'src/utils/br-docs';
import { fCurrency } from 'src/utils/format-number';
import { getFirebaseErrorMessage } from 'src/utils/firebase-error';

import { useTranslate } from 'src/locales';
import { getEnterprise } from 'src/api/firestore/platform';
import { normalizeCustomerPhone } from 'src/api/firestore/customers';
import {
  getLoyaltyCard,
  addLoyaltyStampCf,
  listLoyaltyLedgerForPhone,
  issueCustomerWalletPassForEnterpriseCf,
} from 'src/api/firestore/loyalty';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';
import { EmptyContent } from 'src/components/empty-content';
import { ErpTableAnalytic } from 'src/components/erp-table';
import {
  useTable,
  emptyRows,
  TableNoData,
  TableEmptyRows,
  TableHeadCustom,
  TablePaginationCustom,
} from 'src/components/table';

import { CustomerLoyaltyCell } from './customer-loyalty-cell';

// ----------------------------------------------------------------------

type Props = {
  enterpriseId: string;
  customer: Customer;
};

function ledgerTypeKey(entry: LoyaltyLedgerEntry): string {
  const type = entry.type || '';
  const source = entry.sourceType || '';
  if (type === 'earn') return source === 'pos_sale' ? 'earnPos' : 'earnOnline';
  if (type === 'redeem') return source === 'pos_sale' ? 'redeemPos' : 'redeemOnline';
  if (type === 'manual' || source === 'manual') return 'manual';
  if (type === 'reversal') return 'reversal';
  if (type === 'backfill') return 'backfill';
  return 'other';
}

export function CustomerLoyaltyPanel({ enterpriseId, customer }: Props) {
  const { t } = useTranslate('common');
  const table = useTable({ defaultRowsPerPage: 5, defaultOrderBy: 'createdAt', defaultOrder: 'desc' });
  const stampDialog = useBoolean();
  const walletDialog = useBoolean();

  const [loading, setLoading] = useState(true);
  const [card, setCard] = useState<LoyaltyCard | null>(null);
  const [ledger, setLedger] = useState<LoyaltyLedgerEntry[]>([]);
  const [stampsGoal, setStampsGoal] = useState(10);
  const [storeSlug, setStoreSlug] = useState('');
  const [walletPassEnabled, setWalletPassEnabled] = useState(true);
  const [addingStamp, setAddingStamp] = useState(false);
  const [issuingWallet, setIssuingWallet] = useState(false);
  const [walletPlatform, setWalletPlatform] = useState<'apple' | 'google'>('apple');

  const phoneDigits = normalizeCustomerPhone(customer.phone);
  const hasPhone = phoneDigits.length >= 10;

  const load = useCallback(async () => {
    if (!hasPhone) {
      setCard(null);
      setLedger([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [loadedCard, loadedLedger, enterprise] = await Promise.all([
        getLoyaltyCard(enterpriseId, phoneDigits),
        listLoyaltyLedgerForPhone(enterpriseId, phoneDigits).catch(() => [] as LoyaltyLedgerEntry[]),
        getEnterprise(enterpriseId).catch(() => null),
      ]);
      setCard(loadedCard);
      setLedger(loadedLedger);
      const goal = Number(enterprise?.onlineStore?.loyalty?.stampsGoal);
      setStampsGoal(Number.isFinite(goal) && goal >= 2 ? Math.floor(goal) : 10);
      setStoreSlug(enterprise?.onlineStore?.slug || '');
      setWalletPassEnabled(enterprise?.onlineStore?.loyalty?.walletPassEnabled !== false);
    } catch (error) {
      console.error(error);
      toast.error(getFirebaseErrorMessage(error, t('customers.loyalty.loadError')));
      setCard(null);
      setLedger([]);
    } finally {
      setLoading(false);
    }
  }, [enterpriseId, hasPhone, phoneDigits, t]);

  useEffect(() => {
    load();
  }, [load]);

  const tableHead = useMemo(
    () => [
      { id: 'createdAt', label: t('customers.loyalty.columns.date'), width: 170, hideable: false },
      { id: 'type', label: t('customers.loyalty.columns.type'), width: 180 },
      { id: 'sourceId', label: t('customers.loyalty.columns.source') },
      { id: 'stampsDelta', label: t('customers.loyalty.columns.stamps'), width: 90, align: 'right' as const },
      { id: 'pointsDelta', label: t('customers.loyalty.columns.points'), width: 90, align: 'right' as const },
      { id: 'rewardsDelta', label: t('customers.loyalty.columns.rewards'), width: 110, align: 'right' as const },
    ],
    [t]
  );

  const handleConfirmAddStamp = useCallback(async () => {
    if (!hasPhone) {
      toast.error(t('customers.loyalty.phoneRequired'));
      return;
    }
    setAddingStamp(true);
    try {
      const res = await addLoyaltyStampCf({
        enterpriseId,
        phoneDigits,
        customerName: customer.name,
      });
      if (res.ok) {
        toast.success(t('customers.toast.stampAdded'));
        await load();
      } else {
        toast.error(t('customers.loyalty.stampError'));
      }
    } catch (error) {
      console.error(error);
      toast.error(getFirebaseErrorMessage(error, t('customers.loyalty.stampError')));
    } finally {
      setAddingStamp(false);
      stampDialog.onFalse();
    }
  }, [customer.name, enterpriseId, hasPhone, load, phoneDigits, stampDialog, t]);

  const handleConfirmIssueWallet = useCallback(async () => {
    if (!hasPhone || !storeSlug) return;
    setIssuingWallet(true);
    try {
      const res = await issueCustomerWalletPassForEnterpriseCf({
        enterpriseId,
        phoneDigits,
        customerName: customer.name,
        platform: walletPlatform,
      });
      if (res.ok) {
        toast.success(t('customers.toast.walletIssued'));
        await load();
      } else {
        toast.error(t('customers.loyalty.walletError'));
      }
    } catch (error) {
      console.error(error);
      toast.error(getFirebaseErrorMessage(error, t('customers.loyalty.walletError')));
    } finally {
      setIssuingWallet(false);
      walletDialog.onFalse();
    }
  }, [customer.name, enterpriseId, hasPhone, load, phoneDigits, storeSlug, t, walletDialog, walletPlatform]);

  if (!hasPhone) {
    return (
      <EmptyContent
        filled
        title={t('customers.loyalty.phoneRequired')}
        sx={{ py: 10 }}
      />
    );
  }

  if (loading) {
    return (
      <Stack spacing={3}>
        <Card>
          <Box sx={{ p: 3 }}>
            <Skeleton animation="wave" height={28} width={220} />
            <Skeleton animation="wave" height={108} sx={{ mt: 2 }} />
          </Box>
        </Card>
        <Card>
          <Box sx={{ p: 3 }}>
            <Skeleton animation="wave" height={56} />
            <Skeleton animation="wave" height={56} />
            <Skeleton animation="wave" height={56} />
          </Box>
        </Card>
      </Stack>
    );
  }

  const hasApple = Boolean(card?.appleWalletIssuedAt || card?.appleSerialNumber);
  const hasGoogle = Boolean(card?.googleWalletIssuedAt || card?.googleObjectId);
  const lastDate = card?.lastUpdatedAt || card?.updatedAt || card?.createdAt;

  return (
    <Stack spacing={3}>
      <Card>
        <CardHeader
          title={t('customers.loyalty.cardTitle')}
          subheader={
            card?.cardCode
              ? t('customers.loyalty.cardSubtitle', { code: card.cardCode })
              : t('loyalty.card.noCard')
          }
          action={
            <Button
              component={RouterLink}
              href={paths.dashboard.loyalty.root}
              size="small"
              color="inherit"
              startIcon={<Iconify icon="eva:external-link-fill" />}
            >
              {t('customers.loyalty.viewAll')}
            </Button>
          }
        />
        <Divider />

        <Scrollbar sx={{ minHeight: 108 }}>
          <Stack
            direction="row"
            divider={<Divider orientation="vertical" flexItem sx={{ borderStyle: 'dashed' }} />}
            sx={{ py: 2.5 }}
          >
            <ErpTableAnalytic
              title={t('customers.loyalty.analytics.stamps')}
              primaryValue={`${card?.stampsCount || 0}/${stampsGoal}`}
              secondaryValue={t('customers.loyalty.analytics.cycles', {
                count: card?.completedCycles || 0,
              })}
              icon="solar:sticker-bold-duotone"
              color="#FFAB00"
              percent={Math.min(100, ((card?.stampsCount || 0) / stampsGoal) * 100)}
            />
            <ErpTableAnalytic
              title={t('customers.loyalty.analytics.points')}
              primaryValue={String(card?.pointsBalance || 0)}
              secondaryValue={t('customers.loyalty.analytics.orders', {
                count: card?.totalOrdersCount || 0,
              })}
              icon="solar:star-bold-duotone"
              color="#00B8D9"
              percent={card?.pointsBalance ? 100 : 0}
            />
            <ErpTableAnalytic
              title={t('customers.loyalty.analytics.rewards')}
              primaryValue={String(card?.rewardsAvailable || 0)}
              secondaryValue={t('customers.loyalty.analytics.redeemed', {
                count: card?.rewardsRedeemed || 0,
              })}
              icon="solar:gift-bold-duotone"
              color="#22C55E"
              percent={card?.rewardsAvailable ? 100 : 0}
            />
            <ErpTableAnalytic
              title={t('customers.loyalty.analytics.wallet')}
              primaryValue={
                hasApple || hasGoogle
                  ? t('customers.loyalty.analytics.walletIssued')
                  : t('loyalty.badges.webOnly')
              }
              secondaryValue={
                [hasApple ? 'Apple' : null, hasGoogle ? 'Google' : null].filter(Boolean).join(' · ') ||
                t('loyalty.badges.webOnly')
              }
              icon="solar:wallet-bold-duotone"
              color="#8E33FF"
              percent={hasApple || hasGoogle ? 100 : 0}
            />
          </Stack>
        </Scrollbar>

        <Divider />

        <Stack spacing={2.5} sx={{ p: 3 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }}>
            <CustomerLoyaltyCell card={card} stampsGoal={stampsGoal} />
            <Stack spacing={0.5} sx={{ flexGrow: 1 }}>
              <Typography variant="subtitle2">{customer.name}</Typography>
              <Typography variant="body2" color="text.secondary">
                {formatPhoneBr(phoneDigits)}
              </Typography>
              {card?.lastMessage ? (
                <Typography variant="caption" color="text.secondary">
                  {card.lastMessage}
                </Typography>
              ) : null}
            </Stack>
            <Stack direction="row" spacing={1} flexWrap="wrap">
              <Button
                variant="contained"
                color="success"
                onClick={stampDialog.onTrue}
                startIcon={<Iconify icon="solar:sticker-bold-duotone" />}
              >
                {t('customers.actions.addStamp')}
              </Button>
              <Button
                variant="outlined"
                onClick={walletDialog.onTrue}
                startIcon={<Iconify icon="solar:wallet-bold-duotone" />}
              >
                {t('customers.actions.issueWalletPass')}
              </Button>
            </Stack>
          </Stack>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <Stack spacing={0.5} sx={{ minWidth: 160 }}>
              <Typography variant="caption" color="text.secondary">
                {t('customers.loyalty.fields.spent')}
              </Typography>
              <Typography variant="subtitle2">{fCurrency(card?.totalEligibleSpent || 0)}</Typography>
            </Stack>
            <Stack spacing={0.5} sx={{ minWidth: 160 }}>
              <Typography variant="caption" color="text.secondary">
                {t('customers.loyalty.fields.updatedAt')}
              </Typography>
              <Typography variant="subtitle2">{lastDate ? fDateTime(lastDate) : '—'}</Typography>
            </Stack>
            <Stack spacing={0.5} sx={{ minWidth: 160 }}>
              <Typography variant="caption" color="text.secondary">
                {t('customers.loyalty.fields.expiresAt')}
              </Typography>
              <Typography variant="subtitle2">
                {card?.stampsExpiresAt
                  ? fDateTime(card.stampsExpiresAt)
                  : t('loyalty.card.noExpiry')}
              </Typography>
            </Stack>
          </Stack>
        </Stack>
      </Card>

      <Card>
        <CardHeader title={t('customers.loyalty.historyTitle')} />
        <Divider />
        <Box sx={{ position: 'relative' }}>
          <Scrollbar>
            <Table size={table.dense ? 'small' : 'medium'} sx={{ minWidth: 720 }}>
              <TableHeadCustom
                order={table.order}
                orderBy={table.orderBy}
                headLabel={tableHead}
                rowCount={ledger.length}
                onSort={table.onSort}
              />
              <TableBody>
                {ledger
                  .slice(
                    table.page * table.rowsPerPage,
                    table.page * table.rowsPerPage + table.rowsPerPage
                  )
                  .map((row) => (
                    <TableRow key={row.id} hover>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        {row.createdAt ? fDateTime(row.createdAt) : '—'}
                      </TableCell>
                      <TableCell>
                        <Label variant="soft" color={row.stampsDelta < 0 || row.rewardsDelta < 0 ? 'warning' : 'info'}>
                          {t(`customers.loyalty.types.${ledgerTypeKey(row)}`)}
                        </Label>
                      </TableCell>
                      <TableCell sx={{ typography: 'body2', color: 'text.secondary' }}>
                        {row.sourceId || '—'}
                        {row.orderTotal ? (
                          <Box component="span" sx={{ display: 'block', typography: 'caption' }}>
                            {fCurrency(row.orderTotal)}
                          </Box>
                        ) : null}
                      </TableCell>
                      <TableCell align="right">{row.stampsDelta}</TableCell>
                      <TableCell align="right">{row.pointsDelta}</TableCell>
                      <TableCell align="right">{row.rewardsDelta}</TableCell>
                    </TableRow>
                  ))}
                <TableEmptyRows
                  height={table.dense ? 56 : 76}
                  emptyRows={emptyRows(table.page, table.rowsPerPage, ledger.length)}
                />
                <TableNoData notFound={!ledger.length} />
              </TableBody>
            </Table>
          </Scrollbar>
        </Box>
        <TablePaginationCustom
          count={ledger.length}
          page={table.page}
          rowsPerPage={table.rowsPerPage}
          onPageChange={table.onChangePage}
          onRowsPerPageChange={table.onChangeRowsPerPage}
          dense={table.dense}
          onChangeDense={table.onChangeDense}
        />
      </Card>

      <Dialog open={stampDialog.value} onClose={stampDialog.onFalse} fullWidth maxWidth="xs">
        <DialogTitle>
          {t('customers.dialogs.addStamp.title', { defaultValue: 'Adicionar Selo' })}
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField disabled label={t('customers.loyalty.fields.customer')} value={customer.name} />
            <TextField
              disabled
              label={t('customers.loyalty.fields.phone')}
              value={formatPhoneBr(phoneDigits)}
            />
            <Typography variant="caption" color="text.secondary">
              {t('customers.dialogs.addStamp.description')}
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button color="inherit" variant="outlined" onClick={stampDialog.onFalse}>
            {t('customers.loyalty.cancel')}
          </Button>
          <Button
            variant="contained"
            color="success"
            disabled={addingStamp}
            onClick={handleConfirmAddStamp}
            startIcon={<Iconify icon="solar:sticker-bold-duotone" />}
          >
            {t('customers.dialogs.addStamp.button', { defaultValue: 'Adicionar Selo' })}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={walletDialog.value} onClose={walletDialog.onFalse} fullWidth maxWidth="xs">
        <DialogTitle>{t('customers.dialogs.walletIssue.title')}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField disabled label={t('customers.loyalty.fields.customer')} value={customer.name} />
            <TextField
              disabled
              label={t('customers.loyalty.fields.phone')}
              value={formatPhoneBr(phoneDigits)}
            />
            <Box>
              <Typography variant="caption" color="text.secondary" display="block" mb={0.5}>
                {t('customers.loyalty.fields.platform')}
              </Typography>
              <Stack direction="row" spacing={1}>
                <Button
                  size="small"
                  variant={walletPlatform === 'apple' ? 'contained' : 'outlined'}
                  onClick={() => setWalletPlatform('apple')}
                  startIcon={<Iconify icon="ic:baseline-apple" sx={{ mr: 0.5 }} />}
                >
                  Apple
                </Button>
                <Button
                  size="small"
                  variant={walletPlatform === 'google' ? 'contained' : 'outlined'}
                  onClick={() => setWalletPlatform('google')}
                  startIcon={<Iconify icon="mdi:google" sx={{ mr: 0.5 }} />}
                >
                  Google
                </Button>
              </Stack>
            </Box>
            {!walletPassEnabled && (
              <Alert severity="warning">{t('loyalty.card.walletDisabled')}</Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button color="inherit" variant="outlined" onClick={walletDialog.onFalse}>
            {t('customers.loyalty.cancel')}
          </Button>
          <Button
            variant="contained"
            color="success"
            disabled={issuingWallet || !walletPassEnabled || !storeSlug}
            onClick={handleConfirmIssueWallet}
            startIcon={<Iconify icon="solar:wallet-bold-duotone" />}
          >
            {t('customers.dialogs.walletIssue.button')}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
