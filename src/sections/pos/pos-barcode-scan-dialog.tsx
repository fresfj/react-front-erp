import { useRef, useState, useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import TextField from '@mui/material/TextField';
import { useTheme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import DialogTitle from '@mui/material/DialogTitle';
import useMediaQuery from '@mui/material/useMediaQuery';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import InputAdornment from '@mui/material/InputAdornment';

import { fCurrency } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ConfirmDialog } from 'src/components/custom-dialog';

import {
  canRequestPosCamera,
  requestPosCameraStream,
  resolvePosCameraErrorKey,
} from './pos-camera-access';

// ----------------------------------------------------------------------

export type PosScanCartRow = {
  key: string;
  productName: string;
  qty: number;
  unitPrice: number;
  imageUrl?: string;
};

type Props = {
  open: boolean;
  paused: boolean;
  rows: PosScanCartRow[];
  onClose: () => void;
  onCode: (code: string, source: 'camera' | 'manual') => void;
  onCameraIdle: () => void;
  onIncrease: (rowKey: string) => void;
  onDecrease: (rowKey: string) => void;
  onClear: () => void;
};

type BarcodeDetectorInstance = {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
};

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorInstance;

// ----------------------------------------------------------------------

export function PosBarcodeScanDialog({
  open,
  paused,
  rows,
  onClose,
  onCode,
  onCameraIdle,
  onIncrease,
  onDecrease,
  onClear,
}: Props) {
  const { t } = useTranslate('common');
  const theme = useTheme();
  const isXs = useMediaQuery(theme.breakpoints.only('xs'));

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const manualRef = useRef<HTMLInputElement | null>(null);
  const pausedRef = useRef(paused);
  const onCodeRef = useRef(onCode);
  const onCameraIdleRef = useRef(onCameraIdle);
  const [manualCode, setManualCode] = useState('');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  pausedRef.current = paused;
  onCodeRef.current = onCode;
  onCameraIdleRef.current = onCameraIdle;

  const stopCameraForElement = useCallback((el: HTMLVideoElement) => {
    const cleanup = cleanupRegistry.get(el);
    cleanup?.();
    cleanupRegistry.delete(el);
  }, []);

  useEffect(() => {
    if (!open) {
      setConfirmClearOpen(false);
      if (videoRef.current) {
        stopCameraForElement(videoRef.current);
      }
    }
    return () => {
      if (videoRef.current) {
        stopCameraForElement(videoRef.current);
      }
    };
  }, [open, stopCameraForElement]);

  // ── Camera effect ────────────────────────────────────────────────────
  const handleVideoRef = useCallback(
    (el: HTMLVideoElement | null) => {
      const prev = videoRef.current;
      videoRef.current = el;

      if (prev && prev !== el) {
        stopCameraForElement(prev);
      }

      if (!el || !open) return;

      const videoEl = el;

      let cancelled = false;
      let intervalId: number | null = null;
      let zxingControls: { stop: () => void } | null = null;

      async function start() {
        try {
          if (
            !canRequestPosCamera({
              isSecureContext: window.isSecureContext,
              mediaDevices: navigator.mediaDevices,
            })
          ) {
            toast.error(t('pos.scanCameraInsecure'));
            return;
          }

          // Ask camera before any dynamic import so iOS Safari keeps the user gesture.
          const stream = await requestPosCameraStream();
          if (cancelled) {
            stream.getTracks().forEach((track) => track.stop());
            return;
          }
          videoEl.srcObject = stream;
          await videoEl.play().catch(() => {});
          if (cancelled) return;

          if ('BarcodeDetector' in window) {
            const Detector = (
              window as unknown as { BarcodeDetector: BarcodeDetectorCtor }
            ).BarcodeDetector;
            const detector = new Detector({
              formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39'],
            });

            intervalId = window.setInterval(async () => {
              if (pausedRef.current || !videoRef.current || videoRef.current.readyState < 2) return;
              const codes = await detector.detect(videoRef.current);
              const raw = codes[0]?.rawValue?.trim();
              if (raw) onCodeRef.current(raw, 'camera');
              else onCameraIdleRef.current();
            }, 250);
            return;
          }

          const { BrowserMultiFormatReader } = await import('@zxing/browser');
          if (cancelled) return;

          const reader = new BrowserMultiFormatReader();
          zxingControls = await reader.decodeFromStream(stream, videoEl, (result) => {
            if (pausedRef.current) return;
            const text = result?.getText()?.trim();
            if (text) onCodeRef.current(text, 'camera');
            else onCameraIdleRef.current();
          });
          if (cancelled) {
            zxingControls?.stop();
            const media = videoEl.srcObject as MediaStream | null;
            media?.getTracks().forEach((track) => track.stop());
            videoEl.srcObject = null;
            zxingControls = null;
          }
        } catch (error) {
          if (!cancelled) {
            toast.error(
              t(
                resolvePosCameraErrorKey(error, {
                  isSecureContext: window.isSecureContext,
                })
              )
            );
          }
        }
      }

      start();

      // Store cleanup on the element so we can run it on dialog close / unmount.
      // We piggyback the teardown on the ref callback's closure.
      const cleanup = () => {
        cancelled = true;
        if (intervalId !== null) window.clearInterval(intervalId);
        zxingControls?.stop();
        const media = videoEl.srcObject as MediaStream | null;
        media?.getTracks().forEach((track) => track.stop());
        videoEl.srcObject = null;
      };

      // Return cleanup via a module-level WeakMap so the effect can find it.
      cleanupRegistry.set(videoEl, cleanup);
    },
    [open, stopCameraForElement, t]
  );

  // ── Handle dialog close: stop camera ────────────────────────────────
  const handleClose = useCallback(() => {
    setConfirmClearOpen(false);
    if (videoRef.current) {
      stopCameraForElement(videoRef.current);
    }
    onClose();
  }, [onClose, stopCameraForElement]);

  // ── Manual submit ────────────────────────────────────────────────────
  const handleManualSubmit = () => {
    const val = manualCode.trim();
    if (!val) return;
    onCode(val, 'manual');
    setManualCode('');
  };

  // ── Totals ───────────────────────────────────────────────────────────
  const totalItems = rows.reduce((s, r) => s + r.qty, 0);
  const totalAmount = rows.reduce((s, r) => s + r.qty * r.unitPrice, 0);

  return (
    <>
      <Dialog
        fullScreen={isXs}
        maxWidth="sm"
        fullWidth
        open={open}
        onClose={handleClose}
        PaperProps={{ sx: { display: 'flex', flexDirection: 'column' } }}
      >
        {/* ── Header ── */}
        <DialogTitle sx={{ pb: 1 }}>
          <Stack direction="row" alignItems="center" justifyContent="space-between">
            <Typography variant="h6">{t('pos.scanTitle')}</Typography>
            <IconButton size="small" onClick={handleClose}>
              <Iconify icon="mingcute:close-line" />
            </IconButton>
          </Stack>

          <Typography variant="body2" color="text.secondary" mt={0.5}>
            {t('pos.scanHint')}
          </Typography>
        </DialogTitle>

        <DialogContent dividers sx={{ p: 0, flex: '1 1 auto', overflow: 'auto' }}>
          {/* ── Camera viewfinder ── */}
          <Box sx={{ position: 'relative', width: '100%', bgcolor: 'black', aspectRatio: '16/9' }}>
            {/* Video element — attached via ref callback so camera starts immediately */}
            <Box
              component="video"
              ref={handleVideoRef}
              playsInline
              muted
              autoPlay
              sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />

            {/* Overlay corners */}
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

            {/* Scan line */}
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

          {/* ── Manual input ── */}
          <Box sx={{ px: 2, pt: 2, pb: 1 }}>
            <TextField
              fullWidth
              size="small"
              autoFocus
              inputRef={manualRef}
              placeholder={t('pos.scanManualPlaceholder')}
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleManualSubmit();
                }
              }}
              InputProps={{
                endAdornment: (
                  <InputAdornment position="end">
                    <Button
                      size="small"
                      variant="contained"
                      disabled={!manualCode.trim()}
                      onClick={handleManualSubmit}
                    >
                      {t('pos.scanUse')}
                    </Button>
                  </InputAdornment>
                ),
              }}
            />
          </Box>

          <Divider sx={{ mx: 2 }} />

          {/* ── Cart rows ── */}
          <Box sx={{ px: 2, py: 1 }}>
            {rows.length === 0 ? (
              <Typography variant="body2" color="text.secondary" sx={{ py: 2, textAlign: 'center' }}>
                {t('pos.scanEmpty')}
              </Typography>
            ) : (
              <Stack spacing={1}>
                {rows.map((row) => (
                  <Stack
                    key={row.key}
                    direction="row"
                    alignItems="center"
                    spacing={1.5}
                    sx={{ py: 0.5 }}
                  >
                    <Avatar
                      src={row.imageUrl}
                      variant="rounded"
                      sx={{ width: 40, height: 40, flexShrink: 0 }}
                    >
                      <Iconify icon="solar:box-bold" />
                    </Avatar>

                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" noWrap>
                        {row.productName}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {fCurrency(row.unitPrice)}
                      </Typography>
                    </Box>

                    {/* Qty controls */}
                    <Stack direction="row" alignItems="center" spacing={0.5}>
                      <IconButton
                        size="small"
                        onClick={() => onDecrease(row.key)}
                        sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}
                      >
                        <Iconify icon="mingcute:minus-line" width={16} />
                      </IconButton>

                      <Typography variant="body2" sx={{ minWidth: 20, textAlign: 'center' }}>
                        {row.qty}
                      </Typography>

                      <IconButton
                        size="small"
                        onClick={() => onIncrease(row.key)}
                        sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}
                      >
                        <Iconify icon="mingcute:add-line" width={16} />
                      </IconButton>
                    </Stack>

                    <Typography variant="body2" sx={{ minWidth: 56, textAlign: 'right' }}>
                      {fCurrency(row.qty * row.unitPrice)}
                    </Typography>
                  </Stack>
                ))}
              </Stack>
            )}
          </Box>

          {/* ── Totals ── */}
          {rows.length > 0 && (
            <>
              <Divider sx={{ mx: 2 }} />
              <Stack sx={{ px: 2, py: 1 }} spacing={0.5}>
                <Stack direction="row" justifyContent="space-between">
                  <Typography variant="body2" color="text.secondary">
                    {t('pos.scanTotalItems')}
                  </Typography>
                  <Typography variant="body2">{totalItems}</Typography>
                </Stack>
                <Stack direction="row" justifyContent="space-between">
                  <Typography variant="subtitle2">{t('pos.scanTotalAmount')}</Typography>
                  <Typography variant="subtitle2">{fCurrency(totalAmount)}</Typography>
                </Stack>
              </Stack>
            </>
          )}
        </DialogContent>

        {/* ── Footer actions ── */}
        <DialogActions sx={{ gap: 1 }}>
          {rows.length > 0 && (
            <Button
              color="error"
              variant="soft"
              startIcon={<Iconify icon="solar:trash-bin-trash-bold" />}
              onClick={() => setConfirmClearOpen(true)}
            >
              {t('pos.scanClearAll')}
            </Button>
          )}

          <Box sx={{ flex: 1 }} />

          <Button variant="contained" color="primary" onClick={handleClose}>
            {t('pos.scanDone')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ── Confirm clear ── */}
      <ConfirmDialog
        open={confirmClearOpen}
        onClose={() => setConfirmClearOpen(false)}
        title={t('pos.scanClearAll')}
        content={t('pos.scanClearConfirm')}
        action={
          <Button
            variant="contained"
            color="error"
            onClick={() => {
              onClear();
              setConfirmClearOpen(false);
            }}
          >
            {t('pos.scanClearAll')}
          </Button>
        }
      />
    </>
  );
}

// Module-level WeakMap to hold per-video-element cleanup functions.
const cleanupRegistry = new WeakMap<HTMLVideoElement, () => void>();
