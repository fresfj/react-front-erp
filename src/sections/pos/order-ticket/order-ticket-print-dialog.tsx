import type { Enterprise } from 'src/api/firestore/platform';
import type { OnlineOrder } from 'src/api/firestore/online-orders';

import { useMemo, useState, useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';
import Tab from '@mui/material/Tab';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import DialogContent from '@mui/material/DialogContent';

import { useTranslate } from 'src/locales';
import { printTicketWithSelectedPrinter } from 'src/lib/printer/printer-connection';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { CustomTabs } from 'src/components/custom-tabs';

import { OrderTicketRenderer } from './order-ticket-renderer';
import { resolveOrderTicketConfig } from './order-ticket-config';

import type { OrderTicketPrintMode } from './order-ticket-config';

// ----------------------------------------------------------------------

type Props = {
  open: boolean;
  onClose: () => void;
  order: OnlineOrder;
  enterprise?: Enterprise | null;
  autoPrint?: boolean;
  onAutoPrintDone?: () => void;
};

export function OrderTicketPrintDialog({
  open,
  onClose,
  order,
  enterprise,
  autoPrint,
  onAutoPrintDone,
}: Props) {
  const { t } = useTranslate('common');
  const config = useMemo(
    () => resolveOrderTicketConfig(enterprise?.orderTicketConfig),
    [enterprise?.orderTicketConfig]
  );

  const [mode, setMode] = useState<OrderTicketPrintMode>(config.defaultPrintMode);

  useEffect(() => {
    if (open) {
      setMode(config.defaultPrintMode);
    }
  }, [open, config.defaultPrintMode]);

  const handlePrint = useCallback(() => {
    printTicketWithSelectedPrinter({ elementId: 'order-ticket-print-area' }).catch(() => {
      window.print();
    });
  }, []);

  useEffect(() => {
    if (!open || !autoPrint) {
      return undefined;
    }

    const handleAfterPrint = () => {
      onAutoPrintDone?.();
    };

    window.addEventListener('afterprint', handleAfterPrint, { once: true });
    const timer = window.setTimeout(() => {
      printTicketWithSelectedPrinter({ elementId: 'order-ticket-print-area' }).catch(() => {
        window.print();
      });
    }, 180);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('afterprint', handleAfterPrint);
    };
  }, [open, autoPrint, onAutoPrintDone]);

  useEffect(() => {
    if (!open) return undefined;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.getAttribute('contenteditable') === 'true'
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (e.key === 'Enter' || (!e.ctrlKey && !e.metaKey && key === 'p')) {
        e.preventDefault();
        handlePrint();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, handlePrint]);

  const showDelivery = mode === 'delivery' || mode === 'both';
  const showKitchen = mode === 'kitchen' || mode === 'both';
  const paperWidthMm = config.paperWidth;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      className="order-ticket-dialog-root"
      PaperProps={{
        sx: {
          '@media print': {
            boxShadow: 'none',
            m: 0,
            maxWidth: 'none',
            width: 'auto',
          },
        },
      }}
    >
      {open && (
        <style>{`
          @media print {
            @page {
              size: ${paperWidthMm} auto;
              margin: 0mm;
            }
            html, body {
              width: auto !important;
              height: auto !important;
              min-height: 0 !important;
              margin: 0 !important;
              padding: 0 !important;
              background: #FFFFFF !important;
              overflow: visible !important;
            }
            body > *:not(.order-ticket-dialog-root) {
              display: none !important;
            }
            .order-ticket-dialog-root,
            .order-ticket-dialog-root .MuiDialog-container,
            .order-ticket-dialog-root .MuiDialog-paper,
            .order-ticket-dialog-root .order-ticket-dialog-content {
              position: static !important;
              display: block !important;
              width: auto !important;
              height: auto !important;
              min-height: 0 !important;
              max-height: none !important;
              max-width: none !important;
              margin: 0 !important;
              padding: 0 !important;
              overflow: visible !important;
              background: #FFFFFF !important;
              box-shadow: none !important;
              transform: none !important;
            }
            .order-ticket-dialog-root .MuiBackdrop-root,
            .order-ticket-no-print {
              display: none !important;
            }
            #order-ticket-print-area {
              position: static !important;
              width: ${paperWidthMm} !important;
              max-width: ${paperWidthMm} !important;
              padding: 0 !important;
              margin: 0 !important;
              background: #FFFFFF !important;
            }
            .order-ticket-page-break {
              page-break-after: always !important;
              break-after: page !important;
            }
          }
        `}</style>
      )}

      <Stack
        className="order-ticket-no-print"
        direction={{ xs: 'column', sm: 'row' }}
        alignItems={{ xs: 'stretch', sm: 'center' }}
        justifyContent="space-between"
        spacing={1.5}
        sx={{
          px: 2.5,
          py: 1.75,
          borderBottom: (theme) => `1px solid ${theme.vars.palette.divider}`,
        }}
      >
        <Stack direction="row" alignItems="center" spacing={1}>
          <Iconify icon="solar:printer-minimalistic-bold" width={22} />
          <Box>
            <Typography variant="subtitle1">
              {t('orderTicket.printDialog.title', { defaultValue: 'Imprimir Pedido (Notinha)' })}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {order.code} • {order.customerName} ({paperWidthMm})
            </Typography>
          </Box>
        </Stack>

        <Stack direction="row" spacing={1} alignItems="center" justifyContent="flex-end">
          <Button
            variant="contained"
            size="small"
            startIcon={<Iconify icon="solar:printer-minimalistic-bold" />}
            onClick={handlePrint}
          >
            {t('orderTicket.printDialog.print', { defaultValue: 'Imprimir' })}
          </Button>
          <IconButton size="small" onClick={onClose}>
            <Iconify icon="mingcute:close-line" />
          </IconButton>
        </Stack>
      </Stack>

      <Box
        className="order-ticket-no-print"
        sx={{
          px: 2.5,
          py: 1.25,
          display: 'flex',
          justifyContent: 'center',
          borderBottom: (theme) => `1px solid ${theme.vars.palette.divider}`,
        }}
      >
        <CustomTabs
          value={mode}
          onChange={(_, val: OrderTicketPrintMode) => {
            if (val) setMode(val);
          }}
          sx={{
            borderRadius: 1.25,
            bgcolor: 'background.neutral',
            minHeight: 40,
            width: 1,
          }}
          slotProps={{
            indicator: {
              borderRadius: 1,
              boxShadow: (th) => th.customShadows.z4,
            },
            tab: {
              minHeight: 34,
              py: 0.5,
              px: 1.5,
              flex: 1,
              typography: 'caption',
              fontWeight: 700,
            },
          }}
        >
          <Tab
            value="both"
            label="Ambas"
            icon={
              <Label variant={mode === 'both' ? 'filled' : 'soft'} color="default">
                2
              </Label>
            }
            iconPosition="end"
          />
          <Tab value="delivery" label="Entregador" />
          <Tab value="kitchen" label="Cozinha" />
        </CustomTabs>
      </Box>

      <DialogContent
        className="order-ticket-dialog-content"
        sx={{
          bgcolor: 'grey.100',
          py: 3,
        }}
      >
        <Box id="order-ticket-print-area">
          {showDelivery && (
            <Box className={showKitchen ? 'order-ticket-page-break' : undefined}>
              <OrderTicketRenderer
                order={order}
                enterprise={enterprise}
                config={config}
                profile="delivery"
              />
            </Box>
          )}

          {showDelivery && showKitchen && (
            <Divider
              className="order-ticket-no-print"
              sx={{
                my: 2.5,
                borderStyle: 'dashed',
              }}
            >
              <Typography variant="caption" color="text.secondary">
                {t('orderTicket.printDialog.cutLine', {
                  defaultValue: 'Corte térmico — Cozinha',
                })}
              </Typography>
            </Divider>
          )}

          {showKitchen && (
            <Box>
              <OrderTicketRenderer
                order={order}
                enterprise={enterprise}
                config={config}
                profile="kitchen"
              />
            </Box>
          )}
        </Box>
      </DialogContent>
    </Dialog>
  );
}
