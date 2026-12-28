import type { LoyaltyCard, WalletCampaignRecord, WalletCampaignAudience } from 'src/api/firestore/loyalty';

import { z as zod } from 'zod';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo, useState, useEffect, useCallback } from 'react';

import Tab from '@mui/material/Tab';
import Box from '@mui/material/Box';
import Tabs from '@mui/material/Tabs';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Table from '@mui/material/Table';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import MenuItem from '@mui/material/MenuItem';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import { useTheme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import LoadingButton from '@mui/lab/LoadingButton';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import TableContainer from '@mui/material/TableContainer';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { useBoolean } from 'src/hooks/use-boolean';

import { fDateTime } from 'src/utils/format-time';
import { getFirebaseErrorMessage } from 'src/utils/firebase-error';

import { useTranslate } from 'src/locales';
import { varAlpha } from 'src/theme/styles';
import { DashboardContent } from 'src/layouts/dashboard';
import { getEnterprise } from 'src/api/firestore/platform';
import { listCustomers, normalizeCustomerPhone } from 'src/api/firestore/customers';
import {
  listLoyaltyCards,
  listWalletCampaigns,
  sendWalletCampaignCf,
} from 'src/api/firestore/loyalty';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';
import { Form, Field } from 'src/components/hook-form';
import { EmptyContent } from 'src/components/empty-content';
import { ConfirmDialog } from 'src/components/custom-dialog';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { ErpTableToolbar, ErpTableAnalytic } from 'src/components/erp-table';
import {
  useTable,
  emptyRows,
  TableNoData,
  getComparator,
  TableSkeleton,
  TableEmptyRows,
  TableHeadCustom,
  TablePaginationCustom,
} from 'src/components/table';

import { CustomerLoyaltyCell } from 'src/sections/customer/customer-loyalty-cell';

import { useAuthContext } from 'src/auth/hooks';

// ----------------------------------------------------------------------

const CAMPAIGN_COOLDOWN_MS = 24 * 60 * 60 * 1000;

const DEFAULT_VISIBLE_COLUMNS: Record<string, boolean> = {
  customerName: true,
  cardCode: true,
  stampsCount: true,
  pointsBalance: true,
  rewardsAvailable: true,
  wallet: true,
  updatedAt: true,
};

type LoyaltyTabValue = 'all' | 'wallet' | 'has_reward' | 'near_reward';

const CampaignSchema = zod.object({
  title: zod
    .string()
    .trim()
    .min(1, 'Informe o título do aviso.')
    .max(60, 'O título deve ter no máximo 60 caracteres.'),
  message: zod
    .string()
    .trim()
    .min(1, 'Informe a mensagem do aviso.')
    .max(160, 'A mensagem deve ter no máximo 160 caracteres.'),
  targetAudience: zod.enum(['all_active', 'near_reward', 'has_reward']).default('all_active'),
});

type CampaignFormValues = zod.infer<typeof CampaignSchema>;

function formatPhone(digits: string): string {
  const clean = digits.replace(/\D/g, '');
  if (clean.length === 13 && clean.startsWith('55')) {
    return `+55 (${clean.slice(2, 4)}) ${clean.slice(4, 9)}-${clean.slice(9)}`;
  }
  if (clean.length === 12 && clean.startsWith('55')) {
    return `+55 (${clean.slice(2, 4)}) ${clean.slice(4, 8)}-${clean.slice(8)}`;
  }
  if (clean.length === 11) {
    return `(${clean.slice(0, 2)}) ${clean.slice(2, 7)}-${clean.slice(7)}`;
  }
  if (clean.length === 10) {
    return `(${clean.slice(0, 2)}) ${clean.slice(2, 6)}-${clean.slice(6)}`;
  }
  return digits;
}

function isNearReward(card: LoyaltyCard, stampsGoal: number): boolean {
  const threshold = Math.max(1, stampsGoal - 2);
  return card.stampsCount >= threshold && card.rewardsAvailable === 0;
}

function estimateAudienceCount(
  cards: LoyaltyCard[],
  targetAudience: WalletCampaignAudience,
  stampsGoal: number
): number {
  if (targetAudience === 'near_reward') {
    return cards.filter((c) => isNearReward(c, stampsGoal)).length;
  }
  if (targetAudience === 'has_reward') {
    return cards.filter((c) => c.rewardsAvailable >= 1).length;
  }
  return cards.filter((c) => Boolean(c.appleSerialNumber || c.googleObjectId || c.phoneDigits))
    .length;
}

// ----------------------------------------------------------------------

export function LoyaltyListView() {
  const { t } = useTranslate('common');
  const theme = useTheme();
  const table = useTable({ defaultOrderBy: 'updatedAt', defaultOrder: 'desc' });
  const { user } = useAuthContext();

  const campaignDialog = useBoolean();
  const confirmSend = useBoolean();

  const enterpriseId = user?.enterpriseId as string | undefined;
  const canSendCampaign =
    user?.role === 'admin' || user?.role === 'gestor' || user?.platformAdmin === true;

  const [loading, setLoading] = useState(true);
  const [cards, setCards] = useState<LoyaltyCard[]>([]);
  const [customerIdByPhone, setCustomerIdByPhone] = useState<Record<string, string>>({});
  const [customerNameByPhone, setCustomerNameByPhone] = useState<Record<string, string>>({});
  const [campaigns, setCampaigns] = useState<WalletCampaignRecord[]>([]);
  const [stampsGoal, setStampsGoal] = useState(10);
  const [searchQuery, setSearchQuery] = useState('');
  const [currentTab, setCurrentTab] = useState<LoyaltyTabValue>('all');
  const [walletFilters, setWalletFilters] = useState<string[]>([]);
  const [visibleColumns, setVisibleColumns] =
    useState<Record<string, boolean>>(DEFAULT_VISIBLE_COLUMNS);
  const [pendingCampaign, setPendingCampaign] = useState<CampaignFormValues | null>(null);
  const [sendingCampaign, setSendingCampaign] = useState(false);

  const tableHead = useMemo(
    () => [
      { id: 'customerName', label: t('loyalty.columns.customer'), minWidth: 200, hideable: false },
      { id: 'cardCode', label: t('loyalty.columns.cardCode'), width: 140 },
      { id: 'stampsCount', label: t('loyalty.columns.stamps'), width: 190 },
      { id: 'pointsBalance', label: t('loyalty.columns.points'), width: 110, align: 'right' },
      { id: 'rewardsAvailable', label: t('loyalty.columns.rewards'), width: 170 },
      { id: 'wallet', label: t('loyalty.columns.wallet'), width: 170 },
      { id: 'updatedAt', label: t('loyalty.columns.updatedAt'), width: 170 },
    ],
    [t]
  );

  const methods = useForm<CampaignFormValues>({
    resolver: zodResolver(CampaignSchema),
    defaultValues: {
      title: '',
      message: '',
      targetAudience: 'all_active',
    },
  });

  const { watch, reset, handleSubmit } = methods;
  const watchedMessage = watch('message') || '';
  const watchedAudience = watch('targetAudience') || 'all_active';

  const loadData = useCallback(async () => {
    if (!enterpriseId) {
      setCards([]);
      setCampaigns([]);
      setCustomerIdByPhone({});
      setCustomerNameByPhone({});
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const [loadedCards, loadedCampaigns, enterprise, customers] = await Promise.all([
        listLoyaltyCards(enterpriseId),
        listWalletCampaigns(enterpriseId).catch(() => []),
        getEnterprise(enterpriseId).catch(() => null),
        listCustomers(enterpriseId).catch(() => []),
      ]);
      setCards(loadedCards);
      setCampaigns(loadedCampaigns);
      setCustomerIdByPhone(
        customers.reduce<Record<string, string>>((acc, customer) => {
          const phone = normalizeCustomerPhone(customer.phone);
          if (phone.length >= 10 && !acc[phone]) acc[phone] = customer.id;
          return acc;
        }, {})
      );
      setCustomerNameByPhone(
        customers.reduce<Record<string, string>>((acc, customer) => {
          const phone = normalizeCustomerPhone(customer.phone);
          if (phone.length >= 10 && customer.name && !acc[phone]) acc[phone] = customer.name;
          return acc;
        }, {})
      );
      const goal = Number(enterprise?.onlineStore?.loyalty?.stampsGoal);
      setStampsGoal(Number.isFinite(goal) && goal >= 2 ? Math.floor(goal) : 10);
    } catch (error) {
      console.error(error);
      toast.error(getFirebaseErrorMessage(error, t('loyalty.loadError')));
      setCards([]);
      setCustomerIdByPhone({});
      setCustomerNameByPhone({});
    } finally {
      setLoading(false);
    }
  }, [enterpriseId, t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Analytics metrics
  const totalCards = cards.length;
  const appleCardsCount = useMemo(
    () => cards.filter((c) => Boolean(c.appleWalletIssuedAt || c.appleSerialNumber)).length,
    [cards]
  );
  const googleCardsCount = useMemo(
    () => cards.filter((c) => Boolean(c.googleWalletIssuedAt || c.googleObjectId)).length,
    [cards]
  );
  const withWalletCards = useMemo(
    () =>
      cards.filter((c) =>
        Boolean(
          c.appleWalletIssuedAt ||
            c.appleSerialNumber ||
            c.googleWalletIssuedAt ||
            c.googleObjectId
        )
      ),
    [cards]
  );
  const withRewardCards = useMemo(() => cards.filter((c) => c.rewardsAvailable >= 1), [cards]);
  const nearRewardCards = useMemo(
    () => cards.filter((c) => isNearReward(c, stampsGoal)),
    [cards, stampsGoal]
  );

  const totalRewardsAvailable = useMemo(
    () => cards.reduce((acc, c) => acc + (c.rewardsAvailable || 0), 0),
    [cards]
  );
  const totalRewardsRedeemed = useMemo(
    () => cards.reduce((acc, c) => acc + (c.rewardsRedeemed || 0), 0),
    [cards]
  );

  const walletPercent = totalCards ? Math.round((withWalletCards.length / totalCards) * 100) : 0;
  const rewardCardsPercent = totalCards
    ? Math.round((withRewardCards.length / totalCards) * 100)
    : 0;
  const totalRewardsEver = totalRewardsAvailable + totalRewardsRedeemed;
  const redemptionRate = totalRewardsEver
    ? Math.round((totalRewardsRedeemed / totalRewardsEver) * 100)
    : 0;

  // Cooldown status from last campaign
  const lastCampaign = campaigns[0] ?? null;
  const cooldownNextIso = useMemo(() => {
    if (!lastCampaign || !lastCampaign.sentAtMs) return null;
    const nextMs = lastCampaign.sentAtMs + CAMPAIGN_COOLDOWN_MS;
    if (nextMs > Date.now()) {
      return new Date(nextMs).toISOString();
    }
    return null;
  }, [lastCampaign]);

  const estimatedRecipients = useMemo(
    () => estimateAudienceCount(cards, watchedAudience, stampsGoal),
    [cards, stampsGoal, watchedAudience]
  );

  const tabs = useMemo(
    () =>
      [
        { value: 'all', label: t('loyalty.tabs.all'), color: 'default', count: totalCards },
        {
          value: 'wallet',
          label: t('loyalty.tabs.wallet'),
          color: 'info',
          count: withWalletCards.length,
        },
        {
          value: 'has_reward',
          label: t('loyalty.tabs.hasReward'),
          color: 'success',
          count: withRewardCards.length,
        },
        {
          value: 'near_reward',
          label: t('loyalty.tabs.nearReward'),
          color: 'warning',
          count: nearRewardCards.length,
        },
      ] as const,
    [nearRewardCards.length, t, totalCards, withRewardCards.length, withWalletCards.length]
  );

  const walletFilterOptions = useMemo(
    () => [
      { value: 'apple', label: t('loyalty.toolbar.walletApple') },
      { value: 'google', label: t('loyalty.toolbar.walletGoogle') },
      { value: 'none', label: t('loyalty.toolbar.walletNone') },
    ],
    [t]
  );

  const resolvedCards = useMemo(
    () =>
      cards.map((card) => ({
        ...card,
        customerName:
          card.customerName ||
          customerNameByPhone[normalizeCustomerPhone(card.phoneDigits)] ||
          undefined,
      })),
    [cards, customerNameByPhone]
  );

  const dataFiltered = useMemo(() => {
    let rows = [...resolvedCards];

    const comparator = getComparator(table.order, table.orderBy) as (
      a: Record<string, unknown>,
      b: Record<string, unknown>
    ) => number;
    const stabilized = rows.map(
      (el, index) =>
        [
          {
            ...el,
            customerName: el.customerName || el.phoneDigits,
            updatedAt: el.lastUpdatedAt || el.updatedAt || el.createdAt || '',
          },
          index,
          el,
        ] as const
    );
    stabilized.sort((a, b) => {
      const order = comparator(a[0], b[0]);
      if (order !== 0) return order;
      return a[1] - b[1];
    });
    rows = stabilized.map((el) => el[2]);

    if (currentTab === 'wallet') {
      rows = rows.filter((r) =>
        Boolean(
          r.appleWalletIssuedAt ||
            r.appleSerialNumber ||
            r.googleWalletIssuedAt ||
            r.googleObjectId
        )
      );
    } else if (currentTab === 'has_reward') {
      rows = rows.filter((r) => r.rewardsAvailable >= 1);
    } else if (currentTab === 'near_reward') {
      rows = rows.filter((r) => isNearReward(r, stampsGoal));
    }

    if (walletFilters.length > 0) {
      rows = rows.filter((r) => {
        const hasApple = Boolean(r.appleWalletIssuedAt || r.appleSerialNumber);
        const hasGoogle = Boolean(r.googleWalletIssuedAt || r.googleObjectId);
        const hasNone = !hasApple && !hasGoogle;
        return (
          (walletFilters.includes('apple') && hasApple) ||
          (walletFilters.includes('google') && hasGoogle) ||
          (walletFilters.includes('none') && hasNone)
        );
      });
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const digitsQ = q.replace(/\D/g, '');
      rows = rows.filter(
        (r) =>
          r.customerName?.toLowerCase().includes(q) ||
          r.cardCode.toLowerCase().includes(q) ||
          r.phoneDigits.includes(digitsQ || q)
      );
    }

    return rows;
  }, [resolvedCards, currentTab, searchQuery, stampsGoal, table.order, table.orderBy, walletFilters]);

  const visibleHeadLabel = useMemo(
    () => tableHead.filter((col) => visibleColumns[col.id] !== false),
    [tableHead, visibleColumns]
  );

  const handleToggleColumn = useCallback((colId: string) => {
    setVisibleColumns((prev) => ({
      ...prev,
      [colId]: prev[colId] === false,
    }));
  }, []);

  const handleResetColumns = useCallback(() => {
    setVisibleColumns(DEFAULT_VISIBLE_COLUMNS);
  }, []);

  const handleExportCsv = useCallback(() => {
    const headers = [
      t('loyalty.columns.customer'),
      'Telefone',
      t('loyalty.columns.cardCode'),
      t('loyalty.columns.stamps'),
      t('loyalty.columns.points'),
      'Recompensas Disponíveis',
      'Recompensas Resgatadas',
      t('loyalty.columns.wallet'),
      t('loyalty.columns.updatedAt'),
    ];
    const csvRows = [
      headers.join(';'),
      ...dataFiltered.map((r) => {
        const wallets = [
          r.appleWalletIssuedAt || r.appleSerialNumber ? 'Apple' : null,
          r.googleWalletIssuedAt || r.googleObjectId ? 'Google' : null,
        ].filter(Boolean);
        const lastDate = r.lastUpdatedAt || r.updatedAt || r.createdAt;
        return [
          `"${(r.customerName || t('loyalty.badges.unnamedCustomer')).replace(/"/g, '""')}"`,
          `"${formatPhone(r.phoneDigits)}"`,
          `"${r.cardCode}"`,
          `"${r.stampsCount}/${stampsGoal}"`,
          r.pointsBalance,
          r.rewardsAvailable,
          r.rewardsRedeemed,
          `"${wallets.length ? wallets.join(', ') : t('loyalty.badges.webOnly')}"`,
          `"${lastDate ? fDateTime(lastDate) : ''}"`,
        ].join(';');
      }),
    ];
    const blob = new Blob([`\uFEFF${csvRows.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fidelidade-cartoes-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }, [dataFiltered, stampsGoal, t]);

  const handlePrepareSend = handleSubmit((values) => {
    setPendingCampaign(values);
    confirmSend.onTrue();
  });

  const handleConfirmSendCampaign = useCallback(async () => {
    if (!enterpriseId || !pendingCampaign) return;
    setSendingCampaign(true);
    try {
      const res = await sendWalletCampaignCf({
        enterpriseId,
        title: pendingCampaign.title.trim(),
        message: pendingCampaign.message.trim(),
        targetAudience: pendingCampaign.targetAudience,
      });
      toast.success(
        t('loyalty.campaign.success', {
          count: res.recipientsCount,
          apple: res.appleSentCount,
          google: res.googleSentCount,
        })
      );
      confirmSend.onFalse();
      campaignDialog.onFalse();
      setPendingCampaign(null);
      reset();
      const nextCampaigns = await listWalletCampaigns(enterpriseId).catch(() => campaigns);
      setCampaigns(nextCampaigns);
    } catch (error) {
      console.error(error);
      toast.error(getFirebaseErrorMessage(error, t('loyalty.campaign.error')));
    } finally {
      setSendingCampaign(false);
    }
  }, [campaignDialog, campaigns, confirmSend, enterpriseId, pendingCampaign, reset, t]);

  const notFound = !dataFiltered.length && !loading;

  return (
    <>
      <DashboardContent>
        <CustomBreadcrumbs
          heading={t('loyalty.heading')}
          links={[
            { name: t('app.dashboard'), href: paths.dashboard.root },
            { name: t('nav.loyalty') },
          ]}
          action={
            enterpriseId && canSendCampaign ? (
              <Button
                variant="contained"
                startIcon={<Iconify icon="solar:bell-bing-bold" />}
                onClick={campaignDialog.onTrue}
              >
                {t('loyalty.campaign.openButton')}
              </Button>
            ) : undefined
          }
          sx={{ mb: { xs: 3, md: 5 } }}
        />

        {!enterpriseId && (
          <EmptyContent filled title={t('loyalty.errorMissingEnterprise')} sx={{ py: 10 }} />
        )}

        {enterpriseId && (
          <Card>
            {/* Analytics Strip — 4 ErpTableAnalytic indicators */}
            <Scrollbar sx={{ minHeight: 108 }}>
              <Stack
                direction="row"
                divider={<Divider orientation="vertical" flexItem sx={{ borderStyle: 'dashed' }} />}
                sx={{ py: 2.5 }}
              >
                <ErpTableAnalytic
                  title={t('loyalty.analytics.activeCards')}
                  primaryValue={`${totalCards}`}
                  secondaryValue={t('loyalty.analytics.activeCardsSub', { count: totalCards })}
                  percent={totalCards > 0 ? 100 : 0}
                  icon="solar:card-2-bold-duotone"
                  color={theme.vars.palette.primary.main}
                />

                <ErpTableAnalytic
                  title={t('loyalty.analytics.withWallet')}
                  primaryValue={`${withWalletCards.length}`}
                  secondaryValue={t('loyalty.analytics.withWalletSub', {
                    apple: appleCardsCount,
                    google: googleCardsCount,
                    percent: walletPercent,
                  })}
                  percent={walletPercent}
                  icon="solar:smartphone-2-bold-duotone"
                  color={theme.vars.palette.info.main}
                />

                <ErpTableAnalytic
                  title={t('loyalty.analytics.rewardsAvailable')}
                  primaryValue={`${totalRewardsAvailable}`}
                  secondaryValue={t('loyalty.analytics.rewardsAvailableSub', {
                    cards: withRewardCards.length,
                  })}
                  percent={rewardCardsPercent}
                  icon="solar:gift-bold-duotone"
                  color={theme.vars.palette.success.main}
                />

                <ErpTableAnalytic
                  title={t('loyalty.analytics.rewardsRedeemed')}
                  primaryValue={`${totalRewardsRedeemed}`}
                  secondaryValue={t('loyalty.analytics.rewardsRedeemedSub', {
                    percent: redemptionRate,
                  })}
                  percent={redemptionRate}
                  icon="solar:cup-star-bold-duotone"
                  color={theme.vars.palette.warning.main}
                />
              </Stack>
            </Scrollbar>

            <Divider />

            {/* Status Tabs */}
            <Tabs
              value={currentTab}
              onChange={(_e, val: LoyaltyTabValue) => {
                table.onResetPage();
                setCurrentTab(val);
              }}
              sx={{
                px: 2.5,
                boxShadow: (th) =>
                  `inset 0 -2px 0 0 ${varAlpha(th.vars.palette.grey['500Channel'], 0.08)}`,
              }}
            >
              {tabs.map((tab) => (
                <Tab
                  key={tab.value}
                  value={tab.value}
                  label={tab.label}
                  iconPosition="end"
                  icon={
                    <Label
                      variant={
                        ((tab.value === 'all' || tab.value === currentTab) && 'filled') || 'soft'
                      }
                      color={tab.color}
                    >
                      {tab.count}
                    </Label>
                  }
                />
              ))}
            </Tabs>

            <ErpTableToolbar
              searchQuery={searchQuery}
              onSearchChange={(e) => setSearchQuery(e.target.value)}
              searchPlaceholder={t('loyalty.toolbar.searchPlaceholder')}
              onResetPage={table.onResetPage}
              selectFilters={[
                {
                  id: 'wallet',
                  label: t('loyalty.toolbar.walletFilter'),
                  options: walletFilterOptions,
                  value: walletFilters,
                  onChange: setWalletFilters,
                },
              ]}
              columns={tableHead}
              visibleColumns={visibleColumns}
              onToggleColumn={handleToggleColumn}
              onResetColumns={handleResetColumns}
              onExportCsv={handleExportCsv}
              filteredResults={dataFiltered.length}
            />

            <TableContainer sx={{ position: 'relative', overflow: 'unset' }}>
              <Scrollbar>
                <Table size={table.dense ? 'small' : 'medium'} sx={{ minWidth: 920 }}>
                  <TableHeadCustom
                    order={table.order}
                    orderBy={table.orderBy}
                    headLabel={visibleHeadLabel}
                    rowCount={dataFiltered.length}
                    onSort={table.onSort}
                  />

                  <TableBody>
                    {loading ? (
                      [...Array(table.rowsPerPage)].map((_, index) => (
                        <TableSkeleton key={index} sx={{ height: table.dense ? 56 : 72 }} />
                      ))
                    ) : (
                      <>
                        {dataFiltered
                          .slice(
                            table.page * table.rowsPerPage,
                            table.page * table.rowsPerPage + table.rowsPerPage
                          )
                          .map((row) => {
                            const lastDate = row.lastUpdatedAt || row.updatedAt || row.createdAt;
                            const customerId = customerIdByPhone[normalizeCustomerPhone(row.phoneDigits)];
                            const hasApple = Boolean(
                              row.appleWalletIssuedAt || row.appleSerialNumber
                            );
                            const hasGoogle = Boolean(
                              row.googleWalletIssuedAt || row.googleObjectId
                            );

                            return (
                              <TableRow key={row.phoneDigits} hover>
                                {visibleColumns.customerName !== false && (
                                  <TableCell>
                                    <Stack spacing={0.25}>
                                      {customerId ? (
                                        <Typography
                                          component={RouterLink}
                                          href={paths.dashboard.customers.edit(customerId)}
                                          variant="subtitle2"
                                          noWrap
                                          sx={{ color: 'inherit', textDecoration: 'none' }}
                                        >
                                          {row.customerName || t('loyalty.badges.unnamedCustomer')}
                                        </Typography>
                                      ) : (
                                        <Typography variant="subtitle2" noWrap>
                                          {row.customerName || t('loyalty.badges.unnamedCustomer')}
                                        </Typography>
                                      )}
                                      <Typography variant="caption" color="text.secondary" noWrap>
                                        {formatPhone(row.phoneDigits)}
                                      </Typography>
                                    </Stack>
                                  </TableCell>
                                )}

                                {visibleColumns.cardCode !== false && (
                                  <TableCell>
                                    <Typography
                                      variant="body2"
                                      sx={{ fontFamily: 'monospace', fontWeight: 600 }}
                                    >
                                      {row.cardCode || '—'}
                                    </Typography>
                                  </TableCell>
                                )}

                                {visibleColumns.stampsCount !== false && (
                                  <TableCell>
                                    <CustomerLoyaltyCell card={row} stampsGoal={stampsGoal} />
                                  </TableCell>
                                )}

                                {visibleColumns.pointsBalance !== false && (
                                  <TableCell align="right">
                                    <Typography variant="body2" fontWeight={600}>
                                      {row.pointsBalance}
                                    </Typography>
                                  </TableCell>
                                )}

                                {visibleColumns.rewardsAvailable !== false && (
                                  <TableCell>
                                    <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                                      <Label
                                        variant="soft"
                                        color={row.rewardsAvailable > 0 ? 'success' : 'default'}
                                      >
                                        {t('loyalty.badges.available', {
                                          count: row.rewardsAvailable,
                                        })}
                                      </Label>
                                      <Label variant="soft" color="warning">
                                        {t('loyalty.badges.redeemed', {
                                          count: row.rewardsRedeemed,
                                        })}
                                      </Label>
                                    </Stack>
                                  </TableCell>
                                )}

                                {visibleColumns.wallet !== false && (
                                  <TableCell>
                                    <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                                      {hasApple && (
                                        <Label variant="soft" color="default">
                                          <Iconify
                                            icon="ic:baseline-apple"
                                            width={14}
                                            sx={{ mr: 0.5 }}
                                          />
                                          {t('loyalty.badges.apple')}
                                        </Label>
                                      )}
                                      {hasGoogle && (
                                        <Label variant="soft" color="info">
                                          <Iconify
                                            icon="mdi:google"
                                            width={14}
                                            sx={{ mr: 0.5 }}
                                          />
                                          {t('loyalty.badges.google')}
                                        </Label>
                                      )}
                                      {!hasApple && !hasGoogle && (
                                        <Typography variant="caption" color="text.disabled">
                                          {t('loyalty.badges.webOnly')}
                                        </Typography>
                                      )}
                                    </Stack>
                                  </TableCell>
                                )}

                                {visibleColumns.updatedAt !== false && (
                                  <TableCell>
                                    <Typography variant="body2" color="text.secondary" noWrap>
                                      {lastDate ? fDateTime(lastDate) : '—'}
                                    </Typography>
                                  </TableCell>
                                )}
                              </TableRow>
                            );
                          })}

                        <TableEmptyRows
                          height={table.dense ? 56 : 72}
                          emptyRows={emptyRows(
                            table.page,
                            table.rowsPerPage,
                            dataFiltered.length
                          )}
                        />

                        <TableNoData notFound={notFound} />
                      </>
                    )}
                  </TableBody>
                </Table>
              </Scrollbar>
            </TableContainer>

            <TablePaginationCustom
              count={dataFiltered.length}
              page={table.page}
              rowsPerPage={table.rowsPerPage}
              onPageChange={table.onChangePage}
              onRowsPerPageChange={table.onChangeRowsPerPage}
              dense={table.dense}
              onChangeDense={table.onChangeDense}
            />
          </Card>
        )}
      </DashboardContent>

      {/* Campaign Push Modal */}
      <Dialog
        open={campaignDialog.value}
        onClose={() => {
          if (!sendingCampaign) campaignDialog.onFalse();
        }}
        fullWidth
        maxWidth="sm"
      >
        <Form methods={methods} onSubmit={handlePrepareSend}>
          <DialogTitle>{t('loyalty.campaign.dialogTitle')}</DialogTitle>

          <DialogContent dividers>
            <Stack spacing={2.5} sx={{ pt: 1 }}>
              <Typography variant="body2" color="text.secondary">
                {t('loyalty.campaign.dialogSubtitle')}
              </Typography>

              {cooldownNextIso ? (
                <Alert severity="warning">
                  {t('loyalty.campaign.cooldownActive', {
                    date: fDateTime(cooldownNextIso),
                  })}
                </Alert>
              ) : (
                <Alert severity="info">{t('loyalty.campaign.cooldownNotice')}</Alert>
              )}

              <Typography variant="caption" color="text.secondary">
                {lastCampaign?.sentAt
                  ? t('loyalty.campaign.lastSent', { date: fDateTime(lastCampaign.sentAt) })
                  : t('loyalty.campaign.neverSent')}
              </Typography>

              <Field.Text
                name="title"
                label={t('loyalty.campaign.titleLabel')}
                placeholder={t('loyalty.campaign.titlePlaceholder')}
                inputProps={{ maxLength: 60 }}
              />

              <Box>
                <Field.Text
                  name="message"
                  label={t('loyalty.campaign.messageLabel')}
                  placeholder={t('loyalty.campaign.messagePlaceholder')}
                  multiline
                  rows={3}
                  inputProps={{ maxLength: 160 }}
                />
                <Stack direction="row" justifyContent="flex-end" sx={{ mt: 0.5 }}>
                  <Typography
                    variant="caption"
                    color={watchedMessage.length > 145 ? 'warning.main' : 'text.secondary'}
                  >
                    {watchedMessage.length}/160
                  </Typography>
                </Stack>
              </Box>

              <Field.Select name="targetAudience" label={t('loyalty.campaign.audienceLabel')}>
                <MenuItem value="all_active">{t('loyalty.campaign.audienceAll')}</MenuItem>
                <MenuItem value="near_reward">{t('loyalty.campaign.audienceNear')}</MenuItem>
                <MenuItem value="has_reward">{t('loyalty.campaign.audienceReward')}</MenuItem>
              </Field.Select>

              <Box
                sx={{
                  px: 2,
                  py: 1.25,
                  borderRadius: 1,
                  bgcolor: 'background.neutral',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <Typography variant="subtitle2">
                  {t('loyalty.campaign.estimatedRecipients', { count: estimatedRecipients })}
                </Typography>
                <Label color={estimatedRecipients > 0 ? 'primary' : 'default'}>
                  {estimatedRecipients}
                </Label>
              </Box>
            </Stack>
          </DialogContent>

          <DialogActions>
            <Button color="inherit" onClick={campaignDialog.onFalse} disabled={sendingCampaign}>
              {t('loyalty.campaign.cancel')}
            </Button>
            <Button
              type="submit"
              variant="contained"
              disabled={Boolean(cooldownNextIso) || estimatedRecipients === 0}
              startIcon={<Iconify icon="solar:plain-bold" />}
            >
              {t('loyalty.campaign.submit')}
            </Button>
          </DialogActions>
        </Form>
      </Dialog>

      {/* Confirm Push Campaign Dispatch */}
      <ConfirmDialog
        open={confirmSend.value}
        onClose={() => {
          if (!sendingCampaign) confirmSend.onFalse();
        }}
        title={t('loyalty.campaign.confirmTitle')}
        content={t('loyalty.campaign.confirmContent', {
          title: pendingCampaign?.title || '',
          count: estimatedRecipients,
        })}
        action={
          <LoadingButton
            variant="contained"
            color="primary"
            loading={sendingCampaign}
            onClick={handleConfirmSendCampaign}
          >
            {t('loyalty.campaign.confirmAction')}
          </LoadingButton>
        }
      />
    </>
  );
}
