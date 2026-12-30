import { useState } from 'react';

import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Typography from '@mui/material/Typography';
import LoadingButton from '@mui/lab/LoadingButton';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { useTranslate } from 'src/locales';
import { detectPrinterApisFromWindow } from 'src/lib/printer/printer-capabilities';
import { readPrinterSettings, type PrinterSettings } from 'src/lib/printer/printer-storage';
import {
  connectDriverPrinter,
  connectUsbSerialPrinter,
  connectBluetoothPrinter,
  connectPairedSerialPrinter,
} from 'src/lib/printer/printer-connection';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

// ----------------------------------------------------------------------

type Props = {
  open: boolean;
  onClose: () => void;
  onSelected: (settings: PrinterSettings) => void;
};

export function PrinterSearchDialog({ open, onClose, onSelected }: Props) {
  const { t } = useTranslate('common');
  const [busy, setBusy] = useState<'usb' | 'paired' | 'ble' | null>(null);
  const current = readPrinterSettings();
  const support = detectPrinterApisFromWindow();
  const currentName =
    current.kind === 'driver'
      ? t('printer.search.driver', {
          defaultValue: 'Impressora do computador (driver instalado)',
        })
      : current.name;

  const handleResult = (
    result: Awaited<ReturnType<typeof connectUsbSerialPrinter>>,
    successMessage: string
  ) => {
    if (result.ok) {
      toast.success(successMessage);
      onSelected(result.settings);
      onClose();
      return;
    }
    if (!result.cancelled) {
      toast.error(result.message);
    }
  };

  const handleUsb = async () => {
    setBusy('usb');
    try {
      handleResult(
        await connectUsbSerialPrinter(),
        t('printer.search.usbSuccess', { defaultValue: 'Impressora USB conectada.' })
      );
    } finally {
      setBusy(null);
    }
  };

  const handlePaired = async () => {
    setBusy('paired');
    try {
      handleResult(
        await connectPairedSerialPrinter(),
        t('printer.search.pairedSuccess', {
          defaultValue: 'Impressora Bluetooth/COM do computador conectada.',
        })
      );
    } finally {
      setBusy(null);
    }
  };

  const handleDriver = () => {
    const settings = connectDriverPrinter();
    toast.success(
      t('printer.search.driverSuccess', { defaultValue: 'Impressora do computador selecionada.' })
    );
    onSelected(settings);
    onClose();
  };

  const handleBle = async () => {
    setBusy('ble');
    try {
      handleResult(
        await connectBluetoothPrinter(),
        t('printer.search.bleSuccess', { defaultValue: 'Impressora Bluetooth conectada.' })
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>
        {t('printer.search.title', { defaultValue: 'Buscar impressoras' })}
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          {t('printer.search.subtitle', { defaultValue: 'Bluetooth · USB · Impressora instalada' })}
        </Typography>
      </DialogTitle>

      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          {!support.serial && (
            <Typography variant="caption" color="warning.main">
              {t('printer.fallback.serial', {
                defaultValue:
                  'USB/COM exige Chrome ou Edge em HTTPS/localhost. Você ainda pode usar o driver instalado.',
              })}
            </Typography>
          )}

          <LoadingButton
            fullWidth
            size="large"
            variant="contained"
            color="primary"
            loading={busy === 'usb'}
            startIcon={<Iconify icon="solar:usb-bold" />}
            onClick={handleUsb}
          >
            {t('printer.search.usb', { defaultValue: 'Buscar impressora USB' })}
          </LoadingButton>

          <LoadingButton
            fullWidth
            size="large"
            variant="outlined"
            color="inherit"
            loading={busy === 'paired'}
            startIcon={<Iconify icon="solar:bluetooth-bold" />}
            onClick={handlePaired}
          >
            {t('printer.search.paired', {
              defaultValue: 'Impressora do PC (emparelhada por Bluetooth / porta COM)',
            })}
          </LoadingButton>

          <Typography variant="body2" color="text.secondary">
            {t('printer.search.pairedHint', {
              defaultValue:
                'No computador, impressoras Bluetooth clássicas aparecem como porta COM. Escolha a porta correspondente ou use o driver já instalado.',
            })}
          </Typography>

          <Button
            fullWidth
            size="large"
            variant="outlined"
            color="inherit"
            startIcon={<Iconify icon="solar:monitor-bold" />}
            onClick={handleDriver}
          >
            {t('printer.search.driver', {
              defaultValue: 'Impressora do computador (driver instalado)',
            })}
          </Button>

          {!support.bluetooth && (
            <Typography variant="caption" color="warning.main">
              {t('printer.fallback.bluetooth', {
                defaultValue:
                  'Bluetooth BLE exige Chrome ou Edge em HTTPS/localhost. Você ainda pode usar o driver instalado.',
              })}
            </Typography>
          )}

          <LoadingButton
            fullWidth
            size="large"
            variant="outlined"
            color="inherit"
            loading={busy === 'ble'}
            startIcon={<Iconify icon="solar:bluetooth-square-bold" />}
            onClick={handleBle}
          >
            {t('printer.search.ble', { defaultValue: 'Procurar impressora Bluetooth (BLE)' })}
          </LoadingButton>
        </Stack>
      </DialogContent>

      <DialogActions sx={{ px: 3, pb: 2, justifyContent: 'space-between' }}>
        <Typography variant="caption" color="text.secondary">
          {t('printer.search.current', { defaultValue: 'Impressora atual' })}: {currentName}
        </Typography>
        <Button color="inherit" onClick={onClose}>
          {t('printer.search.close', { defaultValue: 'Fechar' })}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
