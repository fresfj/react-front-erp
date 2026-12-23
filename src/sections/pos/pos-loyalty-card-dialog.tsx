import type { LoyaltyCard } from 'src/api/firestore/loyalty';
import type { OnlineStoreLoyaltyConfig } from 'src/api/firestore/platform';

import { useRef, useMemo, useState, useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Paper from '@mui/material/Paper';
import Button from '@mui/material/Button';
import Switch from '@mui/material/Switch';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import LoadingButton from '@mui/lab/LoadingButton';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import InputAdornment from '@mui/material/InputAdornment';
import LinearProgress from '@mui/material/LinearProgress';
import FormControlLabel from '@mui/material/FormControlLabel';

import { fCurrency } from 'src/utils/format-number';
import { getFirebaseErrorMessage } from 'src/utils/firebase-error';

import { lookupLoyaltyCardCf } from 'src/api/firestore/loyalty';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

import { calculateClientRewardDiscount } from 'src/sections/public-store/wallet-platform';

// ----------------------------------------------------------------------

export type AppliedPosLoyaltyCard = {
  card: LoyaltyCard;
  loyaltyConfig: OnlineStoreLoyaltyConfig;
  redeemReward: boolean;
  discountAmount: number;
  rewardLabel: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  enterpriseId: string;
  subtotal: number;
  currentCard?: AppliedPosLoyaltyCard | null;
  onApply: (applied: AppliedPosLoyaltyCard) => void;
  onClear?: () => void;
};

type BarcodeDetectorInstance = {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
};

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorInstance;

function formatBrPhone(digits: string): string {
  const clean = digits.replace(/\D/g, '');
  if (clean.length === 11) {
    return `(${clean.slice(0, 2)}) ${clean.slice(2, 7)}-${clean.slice(7)}`;
  }
  if (clean.length === 10) {
    return `(${clean.slice(0, 2)}) ${clean.slice(2, 6)}-${clean.slice(6)}`;
  }
  return digits;
}

// ----------------------------------------------------------------------

export function PosLoyaltyCardDialog({
  open,
  onClose,
  enterpriseId,
  subtotal,
  currentCard,
  onApply,
  onClear,
}: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanIntervalRef = useRef<number | null>(null);

  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [foundCard, setFoundCard] = useState<LoyaltyCard | null>(null);
  const [loyaltyConfig, setLoyaltyConfig] = useState<OnlineStoreLoyaltyConfig | null>(null);
  const [redeemReward, setRedeemReward] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);

  const canUseCameraScanner = useMemo(
    () =>
      typeof window !== 'undefined' &&
      'BarcodeDetector' in window &&
      Boolean(navigator.mediaDevices?.getUserMedia),
    []
  );

  const stopCamera = useCallback(() => {
    if (scanIntervalRef.current !== null) {
      window.clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (open) {
      if (currentCard) {
        setQuery(currentCard.card.cardCode || currentCard.card.phoneDigits);
        setFoundCard(currentCard.card);
        setLoyaltyConfig(currentCard.loyaltyConfig);
        setRedeemReward(currentCard.redeemReward);
        setErrorMsg(null);
      } else {
        setQuery('');
        setFoundCard(null);
        setLoyaltyConfig(null);
        setRedeemReward(false);
        setErrorMsg(null);
      }

      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 120);
      return () => window.clearTimeout(timer);
    }

    stopCamera();
    return undefined;
  }, [open, currentCard, stopCamera]);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const handleLookup = useCallback(
    async (rawInput?: string) => {
      const targetQuery = (rawInput ?? query).trim();
      if (!targetQuery) {
        setErrorMsg('Digite o telefone, código do cartão ou leia o QR Code.');
        return;
      }

      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await lookupLoyaltyCardCf({
          enterpriseId,
          query: targetQuery,
        });

        setLoyaltyConfig(res.loyaltyConfig);

        if (res.found && res.card) {
          setFoundCard(res.card);
          setRedeemReward((prev) => (res.card && res.card.rewardsAvailable >= 1 ? prev : false));
        } else {
          setFoundCard(null);
          setRedeemReward(false);
          if (res.reason) {
            setErrorMsg(
              'QR Code inválido ou não reconhecido. Tente ler novamente ou busque pelo telefone.'
            );
          } else {
            setErrorMsg(
              'Cartão fidelidade não encontrado para este telefone, código ou QR Code.'
            );
          }
        }
      } catch (error) {
        console.error(error);
        const msg = getFirebaseErrorMessage(
          error,
          'Não foi possível consultar o cartão fidelidade.'
        );
        setErrorMsg(msg);
        toast.error(msg);
      } finally {
        setLoading(false);
      }
    },
    [enterpriseId, query]
  );

  const handleStartCamera = useCallback(async () => {
    if (!canUseCameraScanner) return;

    stopCamera();
    setErrorMsg(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });

      streamRef.current = stream;
      setCameraActive(true);

      const DetectorCtor = (
        window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }
      ).BarcodeDetector;

      if (!DetectorCtor) {
        stopCamera();
        return;
      }

      const detector = new DetectorCtor({ formats: ['qr_code'] });

      window.setTimeout(() => {
        if (videoRef.current && streamRef.current) {
          videoRef.current.srcObject = streamRef.current;
          videoRef.current.play().catch(() => {});
        }
      }, 60);

      scanIntervalRef.current = window.setInterval(async () => {
        const videoEl = videoRef.current;
        if (!videoEl || videoEl.readyState < 2) return;
        try {
          const codes = await detector.detect(videoEl);
          const rawValue = codes[0]?.rawValue?.trim();
          if (rawValue) {
            stopCamera();
            setQuery(rawValue);
            await handleLookup(rawValue);
          }
        } catch {
          // ignore transient frame decode errors
        }
      }, 250);
    } catch {
      stopCamera();
      setErrorMsg(
        'Não foi possível acessar a câmera. Use o leitor USB ou digite o telefone/código.'
      );
    }
  }, [canUseCameraScanner, handleLookup, stopCamera]);

  const rewardPreview = useMemo(
    () => calculateClientRewardDiscount(loyaltyConfig, subtotal),
    [loyaltyConfig, subtotal]
  );

  const stampsGoal = Math.max(1, loyaltyConfig?.stampsGoal || 10);
  const stampsCount = foundCard?.stampsCount ?? 0;
  const stampsProgress = Math.min(100, Math.round((stampsCount / stampsGoal) * 100));
  const canRedeem = Boolean(foundCard && foundCard.rewardsAvailable >= 1 && loyaltyConfig?.enabled);

  const handleConfirmApply = () => {
    if (!foundCard || !loyaltyConfig) return;
    const willRedeem = canRedeem && redeemReward;
    onApply({
      card: foundCard,
      loyaltyConfig,
      redeemReward: willRedeem,
      discountAmount: willRedeem ? rewardPreview.discountAmount : 0,
      rewardLabel: willRedeem ? rewardPreview.label : '',
    });
    stopCamera();
    onClose();
  };

  const handleRemoveLink = () => {
    stopCamera();
    onClear?.();
    onClose();
  };

  const handleClose = () => {
    stopCamera();
    onClose();
  };

  return (
    <Dialog open={open} onClose={handleClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ pb: 1.5 }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between">
          <Stack direction="row" alignItems="center" spacing={1}>
            <Iconify icon="mdi:qrcode-scan" width={22} sx={{ color: 'primary.main' }} />
            <Typography variant="h6">Cartão Fidelidade</Typography>
          </Stack>
          <IconButton size="small" onClick={handleClose} aria-label="Fechar">
            <Iconify icon="mingcute:close-line" width={20} />
          </IconButton>
        </Stack>
      </DialogTitle>

      <DialogContent dividers>
        <Stack spacing={2.5} sx={{ pt: 0.5 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            <TextField
              fullWidth
              inputRef={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleLookup();
                }
              }}
              label="QR Code, telefone ou código do cartão"
              placeholder="Bipar QR (FID1:...), telefone ou FID-XXXX-YYYY"
              disabled={loading}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <Iconify icon="solar:card-bold" width={20} sx={{ color: 'text.disabled' }} />
                  </InputAdornment>
                ),
                endAdornment: query ? (
                  <InputAdornment position="end">
                    <IconButton
                      size="small"
                      onClick={() => {
                        setQuery('');
                        setErrorMsg(null);
                        inputRef.current?.focus();
                      }}
                      aria-label="Limpar busca"
                    >
                      <Iconify icon="mingcute:close-line" width={16} />
                    </IconButton>
                  </InputAdornment>
                ) : undefined,
              }}
            />

            <LoadingButton
              variant="contained"
              loading={loading}
              onClick={() => handleLookup()}
              sx={{ flexShrink: 0, minWidth: 108 }}
            >
              Buscar
            </LoadingButton>
          </Stack>

          {canUseCameraScanner && (
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="caption" color="text.secondary">
                Leitor USB dispara automaticamente ao pressionar Enter.
              </Typography>
              <Button
                size="small"
                variant={cameraActive ? 'outlined' : 'soft'}
                color={cameraActive ? 'error' : 'primary'}
                startIcon={
                  <Iconify
                    icon={cameraActive ? 'solar:stop-circle-bold' : 'solar:camera-bold'}
                    width={16}
                  />
                }
                onClick={cameraActive ? stopCamera : () => handleStartCamera()}
              >
                {cameraActive ? 'Parar câmera' : 'Ler QR pela câmera'}
              </Button>
            </Stack>
          )}

          {cameraActive && (
            <Box
              sx={{
                position: 'relative',
                borderRadius: 1.5,
                overflow: 'hidden',
                bgcolor: 'common.black',
                height: 220,
              }}
            >
              <Box
                component="video"
                ref={videoRef}
                playsInline
                muted
                sx={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
              <Typography
                variant="caption"
                sx={{
                  position: 'absolute',
                  bottom: 8,
                  left: 0,
                  right: 0,
                  textAlign: 'center',
                  color: 'common.white',
                  bgcolor: 'rgba(0,0,0,0.55)',
                  py: 0.5,
                }}
              >
                Aponte o QR Code da carteira do cliente para a câmera
              </Typography>
            </Box>
          )}

          {errorMsg && <Alert severity="warning">{errorMsg}</Alert>}

          {foundCard && loyaltyConfig && (
            <Paper
              variant="outlined"
              sx={{
                p: 2.5,
                borderRadius: 2,
                borderColor: 'primary.main',
                bgcolor: 'background.neutral',
              }}
            >
              <Stack spacing={2}>
                <Stack
                  direction="row"
                  alignItems="flex-start"
                  justifyContent="space-between"
                  spacing={1.5}
                >
                  <Box>
                    <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                      {foundCard.customerName || 'Cliente Fidelidade'}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {formatBrPhone(foundCard.phoneDigits)}
                    </Typography>
                  </Box>
                  <Label color="primary" variant="soft">
                    {foundCard.cardCode}
                  </Label>
                </Stack>

                <Box>
                  <Stack direction="row" justifyContent="space-between" sx={{ mb: 0.75 }}>
                    <Typography variant="caption" color="text.secondary">
                      Selos no ciclo atual
                    </Typography>
                    <Typography variant="subtitle2">
                      {stampsCount} / {stampsGoal}
                    </Typography>
                  </Stack>
                  <LinearProgress
                    variant="determinate"
                    value={stampsProgress}
                    color={foundCard.rewardsAvailable >= 1 ? 'success' : 'primary'}
                    sx={{ height: 8, borderRadius: 4 }}
                  />
                </Box>

                <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap>
                  <Label color="info" variant="soft">
                    {foundCard.pointsBalance} pts
                  </Label>
                  <Label
                    color={foundCard.rewardsAvailable >= 1 ? 'success' : 'default'}
                    variant="soft"
                  >
                    {foundCard.rewardsAvailable}{' '}
                    {foundCard.rewardsAvailable === 1
                      ? 'recompensa disponível'
                      : 'recompensas disponíveis'}
                  </Label>
                </Stack>

                {canRedeem && (
                  <>
                    <Divider sx={{ borderStyle: 'dashed' }} />
                    <Box
                      sx={{
                        p: 1.5,
                        borderRadius: 1.5,
                        bgcolor: 'background.paper',
                        border: (theme) => `1px dashed ${theme.vars.palette.success.main}`,
                      }}
                    >
                      <FormControlLabel
                        control={
                          <Switch
                            color="success"
                            checked={redeemReward}
                            onChange={(e) => setRedeemReward(e.target.checked)}
                          />
                        }
                        label={
                          <Box>
                            <Typography variant="subtitle2">
                              Resgatar recompensa nesta venda
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {rewardPreview.label}
                              {rewardPreview.discountAmount > 0
                                ? ` (- ${fCurrency(rewardPreview.discountAmount)})`
                                : ''}
                            </Typography>
                          </Box>
                        }
                      />
                    </Box>
                  </>
                )}
              </Stack>
            </Paper>
          )}
        </Stack>
      </DialogContent>

      <DialogActions sx={{ px: 3, py: 2 }}>
        {currentCard && onClear && (
          <Button color="error" onClick={handleRemoveLink} sx={{ mr: 'auto' }}>
            Remover vínculo
          </Button>
        )}
        <Button color="inherit" variant="outlined" onClick={handleClose}>
          Cancelar
        </Button>
        <Button
          variant="contained"
          color="primary"
          disabled={!foundCard || !loyaltyConfig}
          onClick={handleConfirmApply}
          startIcon={<Iconify icon="solar:check-circle-bold" width={18} />}
        >
          Vincular cartão à venda
        </Button>
      </DialogActions>
    </Dialog>
  );
}
