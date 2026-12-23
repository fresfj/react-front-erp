import dayjs from 'dayjs';

import Tab from '@mui/material/Tab';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';

import { useTranslate } from 'src/locales';

import { Iconify } from 'src/components/iconify';
import { CustomTabs } from 'src/components/custom-tabs';
import {
  CustomDateRangePicker,
  type UseDateRangePickerReturn,
} from 'src/components/custom-date-range-picker';

import {
  DEFAULT_PERIOD_PRESETS,
  isRangeExceedingMaxDays,
} from './resolve-period-bounds';

import type { DateFilterPreset } from './types';

// ----------------------------------------------------------------------

type Props = {
  preset: DateFilterPreset;
  onPresetChange: (preset: DateFilterPreset) => void;
  rangePicker: UseDateRangePickerReturn;
  title?: string;
  presets?: Exclude<DateFilterPreset, 'custom'>[];
  maxRangeDays?: number;
  onRefresh?: () => void;
  refreshing?: boolean;
  lastUpdatedAt?: string | null;
};

export function PeriodFilterBar({
  preset,
  onPresetChange,
  rangePicker,
  title,
  presets = DEFAULT_PERIOD_PRESETS,
  maxRangeDays,
  onRefresh,
  refreshing = false,
  lastUpdatedAt,
}: Props) {
  const { t } = useTranslate('common');

  const presetLabels: Record<Exclude<DateFilterPreset, 'custom'>, string> = {
    today: t('periodFilter.today', { defaultValue: 'Hoje' }),
    yesterday: t('periodFilter.yesterday', { defaultValue: 'Ontem' }),
    '7d': t('periodFilter.last7Days', { defaultValue: '7 dias' }),
    '30d': t('periodFilter.last30Days', { defaultValue: '30 dias' }),
    this_month: t('periodFilter.thisMonth', { defaultValue: 'Este mês' }),
    last_month: t('periodFilter.lastMonth', { defaultValue: 'Mês passado' }),
    '90d': t('periodFilter.last90Days', { defaultValue: '90 dias' }),
    all: t('periodFilter.all', { defaultValue: 'Todo o período' }),
  };

  const exceedsMaxDays =
    typeof maxRangeDays === 'number' && maxRangeDays > 0
      ? isRangeExceedingMaxDays(rangePicker.startDate, rangePicker.endDate, maxRangeDays)
      : false;

  const pickerError = Boolean(rangePicker.error || exceedsMaxDays);
  const pickerErrorMessage = exceedsMaxDays
    ? t('periodFilter.maxRangeError', {
        maxDays: maxRangeDays,
        defaultValue: `Selecione um intervalo de no máximo ${maxRangeDays} dias.`,
      })
    : t('periodFilter.invalidRange', {
        defaultValue: 'A data final deve ser igual ou posterior à data inicial.',
      });

  const updatedLabel = lastUpdatedAt
    ? t('periodFilter.updatedAt', {
        time: dayjs(lastUpdatedAt).format('HH:mm'),
        defaultValue: `Atualizado às ${dayjs(lastUpdatedAt).format('HH:mm')}`,
      })
    : t('periodFilter.refresh', { defaultValue: 'Atualizar dados' });

  return (
    <>
      <Card sx={{ p: 2, mb: 3 }}>
        <Stack
          direction={{ xs: 'column', lg: 'row' }}
          alignItems={{ lg: 'center' }}
          justifyContent="space-between"
          spacing={2}
        >
          <Stack direction="row" spacing={1} alignItems="center" sx={{ flexShrink: 0 }}>
            <Iconify
              icon="solar:calendar-mark-bold-duotone"
              width={24}
              sx={{ color: 'primary.main' }}
            />
            <Typography variant="subtitle2">
              {title ||
                t('periodFilter.title', {
                  defaultValue: 'Filtro de período',
                })}
            </Typography>
          </Stack>

          <Stack
            direction="row"
            spacing={1}
            alignItems="center"
            sx={{ minWidth: 0, maxWidth: '100%' }}
          >
            <CustomTabs
              value={preset}
              onChange={(_, next: DateFilterPreset) => {
                if (!next) return;
                onPresetChange(next);
                if (next === 'custom') {
                  rangePicker.onOpen?.();
                }
              }}
              variant="scrollable"
              scrollButtons="auto"
              sx={{
                borderRadius: 1.25,
                bgcolor: 'background.neutral',
                minHeight: 42,
                maxWidth: '100%',
              }}
              slotProps={{
                indicator: {
                  borderRadius: 1,
                  boxShadow: (theme) => theme.customShadows.z4,
                },
                tab: {
                  minHeight: 34,
                  py: 0.5,
                  px: 1.5,
                  typography: 'caption',
                  fontWeight: 700,
                },
              }}
            >
              {presets.map((key) => (
                <Tab key={key} value={key} label={presetLabels[key]} />
              ))}

              <Tab
                value="custom"
                label={
                  preset === 'custom' && rangePicker.shortLabel
                    ? rangePicker.shortLabel
                    : t('periodFilter.custom', { defaultValue: 'Personalizado' })
                }
                icon={<Iconify icon="solar:calendar-date-bold" width={16} />}
                iconPosition="start"
                onClick={() => {
                  if (preset === 'custom') {
                    rangePicker.onOpen?.();
                  }
                }}
              />
            </CustomTabs>

            {onRefresh && (
              <Tooltip title={updatedLabel}>
                <span>
                  <IconButton
                    size="small"
                    onClick={onRefresh}
                    disabled={refreshing}
                    aria-label={t('periodFilter.refresh', { defaultValue: 'Atualizar dados' })}
                    sx={{
                      bgcolor: 'background.neutral',
                      '&:hover': { bgcolor: 'action.hover' },
                    }}
                  >
                    <Iconify
                      icon={refreshing ? 'svg-spinners:ring-resize' : 'solar:refresh-bold'}
                      width={18}
                    />
                  </IconButton>
                </span>
              </Tooltip>
            )}
          </Stack>
        </Stack>
      </Card>

      <CustomDateRangePicker
        variant="calendar"
        startDate={rangePicker.startDate}
        endDate={rangePicker.endDate}
        onChangeStartDate={rangePicker.onChangeStartDate}
        onChangeEndDate={rangePicker.onChangeEndDate}
        open={rangePicker.open}
        onClose={rangePicker.onClose}
        selected={rangePicker.selected}
        error={pickerError}
        errorMessage={pickerErrorMessage}
        title={
          maxRangeDays
            ? t('periodFilter.pickRangeMax', {
                maxDays: maxRangeDays,
                defaultValue: `Selecionar período (máx. ${maxRangeDays} dias)`,
              })
            : t('periodFilter.pickRange', { defaultValue: 'Selecionar período' })
        }
      />
    </>
  );
}
