
import { useState } from 'react';

import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import ListItemText from '@mui/material/ListItemText';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { fNumber, fPercent, fCurrency } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';

import { ScopeChip } from './scope-chip';
import { ActionableEmptyState } from './actionable-empty-state';

import type { MenuProductConversionRow } from '../menu-analytics';

// ----------------------------------------------------------------------

type Props = {
  topSelling: MenuProductConversionRow[];
  leastSelling: MenuProductConversionRow[];
};

export function MenuTopBottomCard({ topSelling, leastSelling }: Props) {
  const { t } = useTranslate('common');
  const [tab, setTab] = useState<'top' | 'least'>('top');

  const activeRows = tab === 'top' ? topSelling : leastSelling;

  return (
    <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <CardHeader
        title={t('menuAnalytics.topBottom.title', { defaultValue: 'Mais vendem × Menos vendem' })}
        subheader={t('menuAnalytics.topBottom.subheader', {
          defaultValue: 'Ranking dos produtos publicados no Cardápio Digital no período',
        })}
        action={<ScopeChip scope="digital_only" />}
      />

      <Tabs
        value={tab}
        onChange={(_, val: 'top' | 'least') => setTab(val)}
        sx={{
          px: 2.5,
          mt: 1,
          boxShadow: (theme) => `inset 0 -2px 0 0 ${theme.vars.palette.divider}`,
        }}
      >
        <Tab
          value="top"
          label={t('menuAnalytics.topBottom.tabTop', { defaultValue: 'Mais vendem' })}
          icon={
            <Label variant={tab === 'top' ? 'filled' : 'soft'} color="success">
              {topSelling.length}
            </Label>
          }
          iconPosition="end"
        />
        <Tab
          value="least"
          label={t('menuAnalytics.topBottom.tabLeast', {
            defaultValue: 'Menos vendem / Sem saída',
          })}
          icon={
            <Label variant={tab === 'least' ? 'filled' : 'soft'} color="warning">
              {leastSelling.length}
            </Label>
          }
          iconPosition="end"
        />
      </Tabs>

      {activeRows.length === 0 ? (
        <ActionableEmptyState
          severity="info"
          icon="solar:box-minimalistic-bold-duotone"
          title={t('menuAnalytics.topBottom.noSales', { defaultValue: 'Sem vendas no período' })}
          description={t('menuAnalytics.table.emptyDescription', {
            defaultValue:
              'Ajuste o período ou publique produtos no Cardápio Digital para acompanhar o ranking.',
          })}
          actionLabel={t('menuAnalytics.complements.goToProducts', {
            defaultValue: 'Gerenciar produtos',
          })}
          actionHref={paths.dashboard.products.list}
        />
      ) : (
        <Scrollbar sx={{ maxHeight: 420 }}>
          <Stack divider={<Divider sx={{ borderStyle: 'dashed' }} />} sx={{ px: 2.5, py: 1 }}>
            {activeRows.map((row, idx) => (
              <Stack
                key={row.productId}
                direction="row"
                alignItems="center"
                spacing={1.5}
                sx={{ py: 1.25 }}
              >
                <Label
                  variant="soft"
                  color={tab === 'top' ? (idx < 3 ? 'success' : 'default') : 'warning'}
                  sx={{ minWidth: 26, justifyContent: 'center' }}
                >
                  #{idx + 1}
                </Label>

                <Avatar
                  src={row.imageUrl}
                  alt={row.productName}
                  variant="rounded"
                  sx={{ width: 40, height: 40, bgcolor: 'background.neutral' }}
                >
                  <Iconify icon="solar:cup-hot-bold-duotone" width={20} />
                </Avatar>

                <ListItemText
                  primary={row.productName}
                  secondary={
                    <Stack direction="row" spacing={1} alignItems="center" component="span">
                      <span>{row.category}</span>
                      <span>·</span>
                      <span>
                        {t('menuAnalytics.topBottom.viewsCount', {
                          count: row.views,
                          defaultValue: `${fNumber(row.views)} visualizações`,
                        })}
                      </span>
                      {row.conversionRate !== null && (
                        <>
                          <span>·</span>
                          <span>{fPercent(row.conversionRate)}</span>
                        </>
                      )}
                    </Stack>
                  }
                  primaryTypographyProps={{ variant: 'subtitle2', noWrap: true }}
                  secondaryTypographyProps={{
                    component: 'span',
                    variant: 'caption',
                    color: 'text.secondary',
                    noWrap: true,
                  }}
                />

                <Stack alignItems="flex-end" spacing={0.25} sx={{ flexShrink: 0 }}>
                  <Typography
                    variant="subtitle2"
                    color={row.qtySold === 0 ? 'warning.main' : 'text.primary'}
                  >
                    {row.qtySold === 0
                      ? t('menuAnalytics.topBottom.noSales', { defaultValue: '0 vendas' })
                      : fCurrency(row.revenue)}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {t('menuAnalytics.topBottom.qtySold', {
                      qty: row.qtySold,
                      defaultValue: `${fNumber(row.qtySold)} un`,
                    })}
                  </Typography>
                </Stack>

                <Button
                  component={RouterLink}
                  href={paths.dashboard.products.edit(row.productId)}
                  size="small"
                  color="inherit"
                  variant="outlined"
                  sx={{ minWidth: 'auto', px: 1.25 }}
                >
                  {t('menuAnalytics.topBottom.editProduct', { defaultValue: 'Editar' })}
                </Button>
              </Stack>
            ))}
          </Stack>
        </Scrollbar>
      )}
    </Card>
  );
}
