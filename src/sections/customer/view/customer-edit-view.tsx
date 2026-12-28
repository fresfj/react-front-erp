import type { Sale } from 'src/api/firestore/sales';
import type { Customer } from 'src/api/firestore/customers';
import type { OnlineOrder } from 'src/api/firestore/online-orders';

import { useMemo, useState, useEffect, useCallback } from 'react';

import Tab from '@mui/material/Tab';
import Box from '@mui/material/Box';
import Tabs from '@mui/material/Tabs';
import Card from '@mui/material/Card';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import IconButton from '@mui/material/IconButton';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';
import { RouterLink } from 'src/routes/components';

import { fDateTime } from 'src/utils/format-time';
import { fCurrency } from 'src/utils/format-number';
import { getFirebaseErrorMessage } from 'src/utils/firebase-error';

import { useTranslate } from 'src/locales';
import { listSales } from 'src/api/firestore/sales';
import { DashboardContent } from 'src/layouts/dashboard';
import { getCustomer } from 'src/api/firestore/customers';
import { listOnlineOrders } from 'src/api/firestore/online-orders';
import { hydrateCustomerAddressFromOrders } from 'src/api/firestore/customer-sync';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';
import { EmptyContent } from 'src/components/empty-content';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { PaymentMethodIcon, getPaymentMethodBrand } from 'src/components/payment-method-icon';
import {
  useTable,
  emptyRows,
  TableNoData,
  TableSkeleton,
  TableEmptyRows,
  TableHeadCustom,
  TablePaginationCustom,
} from 'src/components/table';

import { useAuthContext } from 'src/auth/hooks';

import { CustomerForm } from '../customer-form';
import { CustomerLoyaltyPanel } from '../customer-loyalty-panel';
import { buildCustomerOrderHistory } from '../customer-order-history';

// ----------------------------------------------------------------------

type Props = {
  customerId: string;
};

type CustomerEditTab = 'details' | 'lastOrders' | 'loyalty';

export function CustomerEditView({ customerId }: Props) {
  const { t } = useTranslate('common');
  const router = useRouter();
  const table = useTable({ defaultRowsPerPage: 5, defaultOrderBy: 'createdAt', defaultOrder: 'desc' });
  const { user } = useAuthContext();
  const enterpriseId = user?.enterpriseId as string | undefined;

  const [loading, setLoading] = useState(true);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [sales, setSales] = useState<Sale[]>([]);
  const [onlineOrders, setOnlineOrders] = useState<OnlineOrder[]>([]);
  const [activeTab, setActiveTab] = useState<CustomerEditTab>('details');

  const load = useCallback(async () => {
    if (!enterpriseId || !customerId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [data, loadedSales, loadedOrders] = await Promise.all([
        getCustomer(enterpriseId, customerId),
        listSales(enterpriseId).catch(() => [] as Sale[]),
        listOnlineOrders(enterpriseId).catch(() => [] as OnlineOrder[]),
      ]);
      const hydrated =
        data && enterpriseId
          ? await hydrateCustomerAddressFromOrders(enterpriseId, data, loadedOrders).catch(() => data)
          : data;
      setCustomer(hydrated);
      setSales(loadedSales);
      setOnlineOrders(loadedOrders);
    } catch (error) {
      console.error(error);
      toast.error(getFirebaseErrorMessage(error, t('customers.lastOrders.loadError')));
      setCustomer(null);
    } finally {
      setLoading(false);
    }
  }, [customerId, enterpriseId, t]);

  useEffect(() => {
    load();
  }, [load]);

  const orderRows = useMemo(
    () => (customer ? buildCustomerOrderHistory(customer, sales, onlineOrders) : []),
    [customer, onlineOrders, sales]
  );

  const tableHead = useMemo(
    () => [
      { id: 'code', label: t('customers.lastOrders.columns.order'), hideable: false },
      { id: 'channel', label: t('customers.lastOrders.columns.channel'), width: 150 },
      { id: 'items', label: t('customers.lastOrders.columns.items') },
      { id: 'payments', label: t('customers.lastOrders.columns.payment'), width: 160 },
      { id: 'total', label: t('customers.lastOrders.columns.total'), width: 120, align: 'right' as const },
      { id: 'status', label: t('customers.lastOrders.columns.status'), width: 130 },
      { id: 'actions', label: '', width: 64, align: 'right' as const, hideable: false },
    ],
    [t]
  );

  if (!loading && !customer) {
    return (
      <DashboardContent>
        <EmptyContent
          filled
          title={t('customers.notFound', { defaultValue: 'Cliente não encontrado' })}
          sx={{ py: 10 }}
        />
      </DashboardContent>
    );
  }

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={t('customers.editHeading', { defaultValue: 'Editar cliente' })}
        links={[
          { name: t('app.dashboard'), href: paths.dashboard.root },
          {
            name: t('nav.customers', { defaultValue: 'Clientes' }),
            href: paths.dashboard.customers.list,
          },
          { name: customer?.name || customerId },
        ]}
        sx={{ mb: { xs: 3, md: 5 } }}
      />

      <Tabs
        value={activeTab}
        onChange={(_e, value) => setActiveTab(value as CustomerEditTab)}
        sx={{ mb: 3 }}
      >
        <Tab value="details" label={t('customers.tabs.details', { defaultValue: 'Dados' })} />
        <Tab
          value="lastOrders"
          label={t('customers.tabs.lastOrders', { defaultValue: 'Últimos pedidos' })}
        />
        <Tab value="loyalty" label={t('customers.tabs.loyalty', { defaultValue: 'Fidelidade' })} />
      </Tabs>

      {activeTab === 'details' && customer && <CustomerForm currentCustomer={customer} />}

      {activeTab === 'lastOrders' && (
        <Card>
          <Box sx={{ position: 'relative' }}>
            <Scrollbar>
              <Table size={table.dense ? 'small' : 'medium'} sx={{ minWidth: 880 }}>
                <TableHeadCustom
                  order={table.order}
                  orderBy={table.orderBy}
                  headLabel={tableHead}
                  rowCount={orderRows.length}
                  onSort={table.onSort}
                />
                <TableBody>
                  {loading ? (
                    [...Array(table.rowsPerPage)].map((_, index) => (
                      <TableSkeleton key={index} sx={{ height: table.dense ? 56 : 76 }} />
                    ))
                  ) : (
                    <>
                      {orderRows
                        .slice(
                          table.page * table.rowsPerPage,
                          table.page * table.rowsPerPage + table.rowsPerPage
                        )
                        .map((row) => (
                          <TableRow key={row.id} hover>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>
                              <Link
                                component={RouterLink}
                                href={row.href}
                                color="inherit"
                                underline="hover"
                                sx={{ typography: 'subtitle2', fontWeight: 600 }}
                              >
                                {row.code}
                              </Link>
                              <Box
                                component="span"
                                sx={{ display: 'block', typography: 'caption', color: 'text.disabled' }}
                              >
                                {row.createdAt ? fDateTime(row.createdAt) : '—'}
                              </Box>
                            </TableCell>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>
                              <Label
                                variant="soft"
                                color={
                                  row.channel === 'online'
                                    ? 'info'
                                    : row.channel === 'table'
                                      ? 'warning'
                                      : 'default'
                                }
                              >
                                {t(`customers.lastOrders.channel.${row.channel}`)}
                              </Label>
                            </TableCell>
                            <TableCell sx={{ typography: 'body2', color: 'text.secondary' }}>
                              {row.itemsLabel}
                            </TableCell>
                            <TableCell sx={{ typography: 'caption', whiteSpace: 'nowrap' }}>
                              {row.paymentMethods.length ? (
                                <Stack spacing={0.5}>
                                  {row.paymentMethods.map((method, idx) => (
                                    <Stack
                                      key={`${row.id}-${method}-${idx}`}
                                      direction="row"
                                      spacing={0.75}
                                      alignItems="center"
                                    >
                                      <PaymentMethodIcon method={method} size={16} />
                                      <span>{getPaymentMethodBrand(method).defaultLabel}</span>
                                    </Stack>
                                  ))}
                                </Stack>
                              ) : (
                                '—'
                              )}
                            </TableCell>
                            <TableCell align="right" sx={{ typography: 'subtitle2', whiteSpace: 'nowrap' }}>
                              {fCurrency(row.total)}
                            </TableCell>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>
                              <Label variant="soft" color={row.statusColor}>
                                {t(`customers.lastOrders.status.${row.statusKey}`)}
                              </Label>
                            </TableCell>
                            <TableCell align="right">
                              <IconButton onClick={() => router.push(row.href)}>
                                <Iconify icon="eva:eye-fill" />
                              </IconButton>
                            </TableCell>
                          </TableRow>
                        ))}

                      <TableEmptyRows
                        height={table.dense ? 56 : 76}
                        emptyRows={emptyRows(table.page, table.rowsPerPage, orderRows.length)}
                      />
                      <TableNoData notFound={!orderRows.length} />
                    </>
                  )}
                </TableBody>
              </Table>
            </Scrollbar>
          </Box>

          <TablePaginationCustom
            count={orderRows.length}
            page={table.page}
            rowsPerPage={table.rowsPerPage}
            onPageChange={table.onChangePage}
            onRowsPerPageChange={table.onChangeRowsPerPage}
            dense={table.dense}
            onChangeDense={table.onChangeDense}
          />
        </Card>
      )}

      {activeTab === 'loyalty' && customer && enterpriseId && (
        <CustomerLoyaltyPanel enterpriseId={enterpriseId} customer={customer} />
      )}
    </DashboardContent>
  );
}
