import { useState, useEffect } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Collapse from '@mui/material/Collapse';
import Accordion from '@mui/material/Accordion';
import CardHeader from '@mui/material/CardHeader';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import CardActionArea from '@mui/material/CardActionArea';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';

import { useBoolean } from 'src/hooks/use-boolean';

import { useTranslate } from 'src/locales';
import { detectPrinterApisFromWindow } from 'src/lib/printer/printer-capabilities';
import { readPrinterSettings, type PrinterSettings } from 'src/lib/printer/printer-storage';
import {
  connectDriverPrinter,
  connectUsbSerialPrinter,
  connectBluetoothPrinter,
  restoreSerialPrinterIfPossible,
} from 'src/lib/printer/printer-connection';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

import { PrinterSearchDialog } from './printer-search-dialog';
import { DevicePermissionsCard } from './device-permissions-card';

// ----------------------------------------------------------------------

export function PrinterSettingsCard() {
  const { t } = useTranslate('common');
  const openCard = useBoolean(true);
  const search = useBoolean();
  const [settings, setSettings] = useState<PrinterSettings>(() => readPrinterSettings());
  const support = detectPrinterApisFromWindow();

  useEffect(() => {
    restoreSerialPrinterIfPossible().catch(() => {});
  }, []);

  const applySettings = (next: PrinterSettings) => {
    setSettings(next);
  };

  const savedPrinterName =
    settings.kind === 'driver'
      ? t('printer.search.driver', {
          defaultValue: 'Impressora do computador (driver instalado)',
        })
      : settings.name;

  const handleKind = async (kind: PrinterSettings['kind']) => {
    if (kind === 'driver') {
      applySettings(connectDriverPrinter());
      toast.success(
        t('printer.search.driverSuccess', { defaultValue: 'Impressora do computador selecionada.' })
      );
      return;
    }

    const result = kind === 'serial' ? await connectUsbSerialPrinter() : await connectBluetoothPrinter();
    if (result.ok) {
      applySettings(result.settings);
      toast.success(t('printer.connected', { defaultValue: 'Impressora conectada.' }));
      return;
    }
    if (!result.cancelled) {
      toast.error(result.message);
    }
  };

  const kinds: Array<{
    kind: PrinterSettings['kind'];
    icon: string;
    title: string;
    hint: string;
  }> = [
    {
      kind: 'bluetooth',
      icon: 'solar:bluetooth-bold',
      title: t('printer.kinds.bluetooth', { defaultValue: 'Bluetooth' }),
      hint: t('printer.kinds.bluetoothHint', { defaultValue: 'Impressoras portáteis de 58mm' }),
    },
    {
      kind: 'serial',
      icon: 'solar:usb-bold',
      title: t('printer.kinds.usb', { defaultValue: 'Cabo USB' }),
      hint: t('printer.kinds.usbHint', { defaultValue: 'Impressoras de balcão' }),
    },
    {
      kind: 'driver',
      icon: 'solar:monitor-bold',
      title: t('printer.kinds.driver', { defaultValue: 'Impressora instalada' }),
      hint: t('printer.kinds.driverHint', { defaultValue: 'Driver do computador' }),
    },
  ];

  return (
    <Stack spacing={3} id="printer-settings">
      <Card>
        <CardHeader
          title={t('printer.title', { defaultValue: 'Impressora' })}
          subheader={t('printer.subtitle', {
            defaultValue: 'Conecte uma vez. Depois, imprima cada conta com um toque.',
          })}
          action={
            <IconButton onClick={openCard.onToggle}>
              <Iconify
                icon={openCard.value ? 'eva:arrow-ios-upward-fill' : 'eva:arrow-ios-downward-fill'}
              />
            </IconButton>
          }
          sx={{ mb: 3 }}
        />

        <Collapse in={openCard.value}>
          <Divider />
          <Stack spacing={3} sx={{ p: 3 }}>
            {!support.secureContext && (
              <Typography variant="body2" color="warning.main">
                {t('printer.fallback.insecure', {
                  defaultValue:
                    'USB e Bluetooth exigem HTTPS ou localhost. A impressora instalada continua disponível.',
                })}
              </Typography>
            )}

            <Card variant="outlined">
              <CardHeader
                title={t('printer.saved.title', { defaultValue: 'Impressora salva' })}
                subheader={savedPrinterName}
                sx={{ mb: 3 }}
              />
              <Divider />
              <Stack spacing={2} sx={{ p: 3 }}>
                <Stack direction="row" alignItems="center" spacing={1}>
                  <Iconify icon="solar:check-circle-bold" width={20} sx={{ color: 'success.main' }} />
                  <Typography variant="body2" color="text.secondary">
                    {t('printer.saved.verified', { defaultValue: 'Verificada a cada impressão' })}
                  </Typography>
                </Stack>
                <Button
                  fullWidth
                  size="large"
                  variant="contained"
                  color="primary"
                  startIcon={<Iconify icon="solar:magnifer-bold" />}
                  onClick={search.onTrue}
                >
                  {t('printer.saved.searchAnother', { defaultValue: 'Buscar outra impressora' })}
                </Button>
              </Stack>
            </Card>

            <Box
              sx={{
                display: 'grid',
                gap: 2,
                gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' },
              }}
            >
              {kinds.map((item) => {
                const selected = settings.kind === item.kind;
                return (
                  <Card
                    key={item.kind}
                    variant="outlined"
                    sx={{
                      borderColor: selected ? 'primary.main' : 'divider',
                    }}
                  >
                    <CardActionArea onClick={() => handleKind(item.kind)} sx={{ p: 2.5, height: 1 }}>
                      <Stack spacing={1}>
                        <Iconify icon={item.icon} width={28} />
                        <Typography variant="subtitle1">{item.title}</Typography>
                        <Typography variant="body2" color="text.secondary">
                          {item.hint}
                        </Typography>
                      </Stack>
                    </CardActionArea>
                  </Card>
                );
              })}
            </Box>
          </Stack>
        </Collapse>
      </Card>

      <DevicePermissionsCard />

      <Accordion
        disableGutters
        sx={{
          borderRadius: 2,
          border: (theme) => `1px solid ${theme.vars.palette.divider}`,
          '&:before': { display: 'none' },
        }}
      >
        <AccordionSummary expandIcon={<Iconify icon="eva:arrow-ios-downward-fill" />}>
          <Typography variant="subtitle1">
            {t('printer.help.title', { defaultValue: 'Ajuda e solução de problemas' })}
          </Typography>
        </AccordionSummary>
        <AccordionDetails>
          <Stack spacing={1.25} component="ol" sx={{ pl: 2, m: 0 }}>
            <Typography component="li" variant="body2">
              {t('printer.help.step1', {
                defaultValue: 'Ligue a impressora e o Bluetooth do aparelho.',
              })}
            </Typography>
            <Typography component="li" variant="body2">
              {t('printer.help.step2', {
                defaultValue: 'Toque em Buscar outra impressora e escolha USB, Bluetooth ou o driver.',
              })}
            </Typography>
            <Typography component="li" variant="body2">
              {t('printer.help.step3', {
                defaultValue:
                  'No Android, permita dispositivos próximos e localização para encontrar impressoras.',
              })}
            </Typography>
          </Stack>
        </AccordionDetails>
      </Accordion>

      <PrinterSearchDialog open={search.value} onClose={search.onFalse} onSelected={applySettings} />
    </Stack>
  );
}
