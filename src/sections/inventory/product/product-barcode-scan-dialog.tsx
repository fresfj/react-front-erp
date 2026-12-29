import { useRef, useState, useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import TextField from '@mui/material/TextField';
import { useTheme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import DialogTitle from '@mui/material/DialogTitle';
import useMediaQuery from '@mui/material/useMediaQuery';
import DialogContent from '@mui/material/DialogContent';
import InputAdornment from '@mui/material/InputAdornment';

import { useTranslate } from 'src/locales';
import { isLookupBarcode, normalizeProductBarcode } from 'src/api/open-food-facts';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

import { resolvePosCameraErrorKey } from 'src/sections/pos/pos-camera-access';
import { attachBarcodeCameraScan } from 'src/sections/shared/barcode-camera-scan';

type Props = {
  open: boolean;
  onClose: () => void;
  onCode: (code: string) => void;
};

const cleanupRegistry = new WeakMap<HTMLVideoElement, () => void>();

export function ProductBarcodeScanDialog({ open, onClose, onCode }: Props) {
  const { t } = useTranslate('common');
  const theme = useTheme();
  const isXs = useMediaQuery(theme.breakpoints.only('xs'));

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const acceptedRef = useRef(false);
  const onCodeRef = useRef(onCode);
  const acceptCodeRef = useRef<(raw: string) => void>(() => undefined);
  const [manualCode, setManualCode] = useState('');

  onCodeRef.current = onCode;

  const stopCameraForElement = useCallback((el: HTMLVideoElement) => {
    const cleanup = cleanupRegistry.get(el);
    cleanup?.();
    cleanupRegistry.delete(el);
  }, []);

  const handleClose = useCallback(() => {
    if (videoRef.current) stopCameraForElement(videoRef.current);
    onClose();
  }, [onClose, stopCameraForElement]);

  const acceptCode = useCallback(
    (raw: string) => {
      const code = normalizeProductBarcode(raw);
      if (!isLookupBarcode(code)) {
        toast.error(t('products.lookupBarcodeInvalid'));
        return;
      }
      if (acceptedRef.current) return;
      acceptedRef.current = true;
      setManualCode('');
      if (videoRef.current) stopCameraForElement(videoRef.current);
      onCodeRef.current(code);
    },
    [stopCameraForElement, t]
  );

  acceptCodeRef.current = acceptCode;

  useEffect(() => {
    if (open) {
      acceptedRef.current = false;
      setManualCode('');
      return undefined;
    }
    if (videoRef.current) stopCameraForElement(videoRef.current);
    return undefined;
  }, [open, stopCameraForElement]);

  const handleVideoRef = useCallback(
    (el: HTMLVideoElement | null) => {
      const prev = videoRef.current;
      videoRef.current = el;
      if (prev && prev !== el) stopCameraForElement(prev);
      if (!el || !open) return;

      const stop = attachBarcodeCameraScan(el, {
        isPaused: () => acceptedRef.current,
        onCode: (code) => acceptCodeRef.current(code),
        onIdle: () => undefined,
        onError: (error) => {
          toast.error(
            t(
              resolvePosCameraErrorKey(error, {
                isSecureContext: window.isSecureContext,
              })
            )
          );
        },
      });
      cleanupRegistry.set(el, stop);
    },
    [open, stopCameraForElement, t]
  );

  return (
    <Dialog
      fullScreen={isXs}
      maxWidth="sm"
      fullWidth
      open={open}
      onClose={handleClose}
      PaperProps={{ sx: { display: 'flex', flexDirection: 'column' } }}
    >
      <DialogTitle sx={{ pb: 1 }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between">
          <Typography variant="h6">{t('products.scanTitle')}</Typography>
          <IconButton onClick={handleClose}>
            <Iconify icon="mingcute:close-line" />
          </IconButton>
        </Stack>
        <Typography variant="body2" color="text.secondary" mt={0.5}>
          {t('products.scanHint')}
        </Typography>
      </DialogTitle>

      <DialogContent dividers sx={{ p: 0 }}>
        <Box sx={{ position: 'relative', width: '100%', bgcolor: 'black', aspectRatio: '16/9' }}>
          <Box
            component="video"
            ref={handleVideoRef}
            playsInline
            muted
            autoPlay
            sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />

          {(['tl', 'tr', 'bl', 'br'] as const).map((corner) => (
            <Box
              key={corner}
              sx={{
                position: 'absolute',
                width: 24,
                height: 24,
                borderColor: 'white',
                borderStyle: 'solid',
                borderWidth: 0,
                ...(corner === 'tl' && {
                  top: 16,
                  left: 16,
                  borderTopWidth: 3,
                  borderLeftWidth: 3,
                  borderRadius: '4px 0 0 0',
                }),
                ...(corner === 'tr' && {
                  top: 16,
                  right: 16,
                  borderTopWidth: 3,
                  borderRightWidth: 3,
                  borderRadius: '0 4px 0 0',
                }),
                ...(corner === 'bl' && {
                  bottom: 16,
                  left: 16,
                  borderBottomWidth: 3,
                  borderLeftWidth: 3,
                  borderRadius: '0 0 0 4px',
                }),
                ...(corner === 'br' && {
                  bottom: 16,
                  right: 16,
                  borderBottomWidth: 3,
                  borderRightWidth: 3,
                  borderRadius: '0 0 4px 0',
                }),
              }}
            />
          ))}

          <Box
            sx={{
              position: 'absolute',
              top: '50%',
              left: 16,
              right: 16,
              height: 2,
              bgcolor: 'error.main',
              transform: 'translateY(-50%)',
              animation: 'scanLine 2s ease-in-out infinite',
              '@keyframes scanLine': {
                '0%, 100%': { top: '30%' },
                '50%': { top: '70%' },
              },
            }}
          />
        </Box>

        <Box sx={{ px: 2, py: 2 }}>
          <TextField
            fullWidth
            autoFocus
            placeholder={t('products.scanManualPlaceholder')}
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                acceptCode(manualCode);
              }
            }}
            InputProps={{
              endAdornment: (
                <InputAdornment position="end">
                  <Button
                    variant="contained"
                    disabled={!manualCode.trim()}
                    onClick={() => acceptCode(manualCode)}
                  >
                    {t('products.scanUse')}
                  </Button>
                </InputAdornment>
              ),
            }}
          />
        </Box>
      </DialogContent>
    </Dialog>
  );
}