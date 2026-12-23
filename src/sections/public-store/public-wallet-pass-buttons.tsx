import { QRCodeSVG } from 'qrcode.react';
import { useMemo, useState } from 'react';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Skeleton from '@mui/material/Skeleton';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import LoadingButton from '@mui/lab/LoadingButton';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { paths } from 'src/routes/paths';

import { getFirebaseErrorMessage } from 'src/utils/firebase-error';

import { issueCustomerWalletPassCf } from 'src/api/firestore/loyalty';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

import { detectWalletPlatform } from './wallet-platform';

// ----------------------------------------------------------------------

export type PublicWalletPassButtonsProps = {
  slug: string;
  storeName?: string;
  walletStatus?: {
    appleEnabled?: boolean;
    googleEnabled?: boolean;
  };
  loading?: boolean;
  compact?: boolean;
};

export function PublicWalletPassButtons({
  slug,
  storeName,
  walletStatus,
  loading = false,
  compact = false,
}: PublicWalletPassButtonsProps) {
  const [issuingPlatform, setIssuingPlatform] = useState<'apple' | 'google' | null>(null);
  const [qrDialogOpen, setQrDialogOpen] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  const platform = useMemo(() => {
    if (typeof navigator === 'undefined') return 'desktop';
    return detectWalletPlatform(navigator.userAgent, navigator.maxTouchPoints);
  }, []);

  const appleEnabled = Boolean(walletStatus?.appleEnabled);
  const googleEnabled = Boolean(walletStatus?.googleEnabled);

  if (loading) {
    return (
      <Stack spacing={1} sx={{ mt: compact ? 1 : 1.5 }}>
        <Skeleton animation="wave" variant="rounded" height={compact ? 36 : 42} />
      </Stack>
    );
  }

  if (!appleEnabled && !googleEnabled) {
    return null;
  }

  const mobileStoreUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${paths.publicStore.root(slug)}`
      : paths.publicStore.root(slug);

  const handleIssueApple = async () => {
    setIssuingPlatform('apple');
    try {
      const res = await issueCustomerWalletPassCf({ slug, platform: 'apple' });
      if (res.platform === 'apple' && res.downloadUrl) {
        window.location.href = res.downloadUrl;
      }
    } catch (error) {
      toast.error(
        getFirebaseErrorMessage(error, 'Não foi possível gerar o cartão para a Carteira Apple.')
      );
    } finally {
      setIssuingPlatform(null);
    }
  };

  const handleIssueGoogle = async () => {
    setIssuingPlatform('google');
    try {
      const res = await issueCustomerWalletPassCf({ slug, platform: 'google' });
      if (res.platform === 'google' && res.saveUrl) {
        const opened = window.open(res.saveUrl, '_blank', 'noopener,noreferrer');
        if (!opened) {
          window.location.href = res.saveUrl;
        }
      }
    } catch (error) {
      toast.error(
        getFirebaseErrorMessage(
          error,
          'Não foi possível gerar o cartão para a Carteira do Google.'
        )
      );
    } finally {
      setIssuingPlatform(null);
    }
  };

  const handleCopyMobileUrl = async () => {
    try {
      await navigator.clipboard.writeText(mobileStoreUrl);
      setLinkCopied(true);
      toast.success('Link copiado! Abra no celular para salvar o cartão.');
      setTimeout(() => setLinkCopied(false), 2500);
    } catch {
      toast.error('Não foi possível copiar o link.');
    }
  };

  const buttonSize = compact ? 'small' : 'medium';

  const appleButton = appleEnabled ? (
    <LoadingButton
      fullWidth
      size={buttonSize}
      variant="contained"
      loading={issuingPlatform === 'apple'}
      disabled={issuingPlatform !== null && issuingPlatform !== 'apple'}
      onClick={handleIssueApple}
      startIcon={<Iconify icon="ic:baseline-apple" width={20} />}
      sx={{
        bgcolor: '#000000',
        color: '#FFFFFF',
        fontWeight: 700,
        borderRadius: 1.5,
        '&:hover': { bgcolor: '#1F1F1F' },
      }}
    >
      Adicionar à Carteira Apple
    </LoadingButton>
  ) : null;

  const googleButton = googleEnabled ? (
    <LoadingButton
      fullWidth
      size={buttonSize}
      variant="contained"
      loading={issuingPlatform === 'google'}
      disabled={issuingPlatform !== null && issuingPlatform !== 'google'}
      onClick={handleIssueGoogle}
      startIcon={<Iconify icon="solar:wallet-bold" width={19} />}
      sx={{
        bgcolor: '#1F1F1F',
        color: '#FFFFFF',
        fontWeight: 700,
        borderRadius: 1.5,
        '&:hover': { bgcolor: '#333333' },
      }}
    >
      Adicionar à Carteira do Google
    </LoadingButton>
  ) : null;

  return (
    <>
      <Stack spacing={1} sx={{ mt: compact ? 1 : 1.5 }}>
        {platform === 'ios' && (
          <>
            {appleButton}
            {googleEnabled && (
              <LoadingButton
                fullWidth
                size="small"
                variant={appleEnabled ? 'outlined' : 'contained'}
                color="inherit"
                loading={issuingPlatform === 'google'}
                disabled={issuingPlatform !== null && issuingPlatform !== 'google'}
                onClick={handleIssueGoogle}
                startIcon={<Iconify icon="solar:wallet-bold" width={18} />}
                sx={{ borderRadius: 1.5, fontWeight: 600 }}
              >
                Adicionar à Carteira do Google
              </LoadingButton>
            )}
          </>
        )}

        {platform === 'android' && (
          <>
            {googleButton}
            {googleEnabled && (
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ textAlign: 'center', display: 'block' }}
              >
                Funciona em Android e Samsung Galaxy
              </Typography>
            )}
            {!googleEnabled && appleButton}
          </>
        )}

        {platform === 'desktop' && (
          <>
            <Stack direction={{ xs: 'column', sm: compact ? 'column' : 'row' }} spacing={1}>
              {appleButton}
              {googleButton}
            </Stack>
            <Button
              fullWidth
              size="small"
              variant="soft"
              color="primary"
              onClick={() => setQrDialogOpen(true)}
              startIcon={<Iconify icon="solar:qr-code-bold" width={18} />}
              sx={{ borderRadius: 1.5, fontWeight: 600 }}
            >
              Abrir no celular (QR Code)
            </Button>
          </>
        )}
      </Stack>

      <Dialog
        open={qrDialogOpen}
        onClose={() => setQrDialogOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1,
          }}
        >
          <span>Abrir no celular</span>
          <IconButton size="small" onClick={() => setQrDialogOpen(false)}>
            <Iconify icon="mingcute:close-line" />
          </IconButton>
        </DialogTitle>

        <DialogContent>
          <Stack spacing={2} alignItems="center" sx={{ pt: 1, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              Aponte a câmera do seu celular para abrir a loja{' '}
              {storeName ? <strong>{storeName}</strong> : 'online'} e salvar seu cartão fidelidade
              na Apple Wallet ou Google Wallet.
            </Typography>

            <Box
              sx={{
                p: 2,
                borderRadius: 2,
                bgcolor: 'common.white',
                boxShadow: (theme) => theme.customShadows.z8,
              }}
            >
              <QRCodeSVG value={mobileStoreUrl} size={196} includeMargin={false} />
            </Box>

            <Button
              fullWidth
              variant="soft"
              color="primary"
              onClick={handleCopyMobileUrl}
              startIcon={
                <Iconify
                  icon={linkCopied ? 'solar:check-read-bold' : 'solar:copy-bold'}
                  width={18}
                />
              }
            >
              {linkCopied ? 'Link copiado!' : 'Copiar link da loja'}
            </Button>
          </Stack>
        </DialogContent>

        <DialogActions>
          <Button color="inherit" onClick={() => setQrDialogOpen(false)}>
            Fechar
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
