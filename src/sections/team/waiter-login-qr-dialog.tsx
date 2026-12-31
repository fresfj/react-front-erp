import type { TeamMember } from 'src/api/firestore/members';

import { QRCodeSVG } from 'qrcode.react';
import { useRef, useState, useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Typography from '@mui/material/Typography';
import LoadingButton from '@mui/lab/LoadingButton';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { getFirebaseErrorMessage } from 'src/utils/firebase-error';

import { useTranslate } from 'src/locales';
import {
  getWaiterLoginQr,
  revokeWaiterLoginQr,
  generateWaiterLoginQr,
} from 'src/api/firestore/platform';

import { toast } from 'src/components/snackbar';
import { ConfirmDialog } from 'src/components/custom-dialog';

// ----------------------------------------------------------------------

type Props = {
  open: boolean;
  member: TeamMember | null;
  enterpriseId: string;
  onClose: () => void;
};

export function WaiterLoginQrDialog({ open, member, enterpriseId, onClose }: Props) {
  const { t } = useTranslate('common');
  const [loading, setLoading] = useState(false);
  const [payload, setPayload] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'rotate' | 'revoke' | null>(null);

  const requestIdRef = useRef(0);
  const openRef = useRef(open);
  const uidRef = useRef<string | null>(member?.uid ?? null);
  openRef.current = open;
  uidRef.current = member?.uid ?? null;

  const memberName = member?.displayName || member?.email.split('@')[0] || '';

  const isActiveRequest = (uid: string, requestId: number) =>
    openRef.current && uidRef.current === uid && requestIdRef.current === requestId;

  const invalidateInFlight = () => {
    requestIdRef.current += 1;
    openRef.current = false;
    uidRef.current = null;
  };

  const handleClose = () => {
    invalidateInFlight();
    setPayload(null);
    setConfirm(null);
    setLoading(false);
    onClose();
  };

  const load = useCallback(async () => {
    if (!member) return;
    const {uid} = member;
    requestIdRef.current += 1;
    const requestId = requestIdRef.current;
    setLoading(true);
    try {
      const result = await getWaiterLoginQr({ enterpriseId, uid });
      if (!isActiveRequest(uid, requestId)) return;
      setPayload(result.exists && result.payload ? result.payload : null);
    } catch (error) {
      if (!isActiveRequest(uid, requestId)) return;
      toast.error(getFirebaseErrorMessage(error, t('team.qr.denied')));
      setPayload(null);
    } finally {
      if (isActiveRequest(uid, requestId)) {
        setLoading(false);
      }
    }
  }, [enterpriseId, member, t]);

  useEffect(() => {
    if (open && member) {
      setPayload(null);
      setConfirm(null);
      load();
      return () => {
        requestIdRef.current += 1;
      };
    }

    requestIdRef.current += 1;
    setPayload(null);
    setConfirm(null);
    setLoading(false);
    return undefined;
  }, [load, member, open]);

  const handleGenerate = async (rotate: boolean) => {
    if (!member) return;
    const {uid} = member;
    requestIdRef.current += 1;
    const requestId = requestIdRef.current;
    setLoading(true);
    try {
      const result = await generateWaiterLoginQr({
        enterpriseId,
        uid,
        rotate,
      });
      if (!isActiveRequest(uid, requestId)) return;
      setPayload(result.payload);
    } catch (error) {
      if (!isActiveRequest(uid, requestId)) return;
      toast.error(getFirebaseErrorMessage(error, t('team.qr.denied')));
    } finally {
      if (isActiveRequest(uid, requestId)) {
        setLoading(false);
        setConfirm(null);
      }
    }
  };

  const handleRevoke = async () => {
    if (!member) return;
    const {uid} = member;
    requestIdRef.current += 1;
    const requestId = requestIdRef.current;
    setLoading(true);
    try {
      await revokeWaiterLoginQr({ enterpriseId, uid });
      if (!isActiveRequest(uid, requestId)) return;
      setPayload(null);
    } catch (error) {
      if (!isActiveRequest(uid, requestId)) return;
      toast.error(getFirebaseErrorMessage(error, t('team.qr.denied')));
    } finally {
      if (isActiveRequest(uid, requestId)) {
        setLoading(false);
        setConfirm(null);
      }
    }
  };

  return (
    <>
      <Dialog open={open} onClose={handleClose} fullWidth maxWidth="xs">
        <DialogTitle>{t('team.qr.title', { name: memberName })}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} alignItems="center" sx={{ pt: 1 }}>
            {payload ? (
              <Box sx={{ p: 1, bgcolor: 'common.white' }}>
                <QRCodeSVG value={payload} size={184} includeMargin={false} />
              </Box>
            ) : !loading ? (
              <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center' }}>
                {t('team.qr.empty')}
              </Typography>
            ) : null}
          </Stack>
        </DialogContent>
        <DialogActions>
          {payload ? (
            <>
              <Button color="inherit" onClick={() => setConfirm('revoke')} disabled={loading}>
                {t('team.qr.revoke')}
              </Button>
              <LoadingButton
                variant="contained"
                loading={loading}
                onClick={() => setConfirm('rotate')}
              >
                {t('team.qr.regenerate')}
              </LoadingButton>
            </>
          ) : (
            <LoadingButton
              variant="contained"
              loading={loading}
              onClick={() => handleGenerate(false)}
            >
              {t('team.qr.generate')}
            </LoadingButton>
          )}
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm === 'revoke' ? t('team.qr.revoke') : t('team.qr.regenerate')}
        content={confirm === 'revoke' ? t('team.qr.confirmRevoke') : t('team.qr.confirmRegenerate')}
        action={
          <LoadingButton
            variant="contained"
            color={confirm === 'revoke' ? 'error' : 'primary'}
            loading={loading}
            onClick={() => {
              if (confirm === 'revoke') handleRevoke();
              else handleGenerate(true);
            }}
          >
            {confirm === 'revoke' ? t('team.qr.revoke') : t('team.qr.regenerate')}
          </LoadingButton>
        }
      />
    </>
  );
}
