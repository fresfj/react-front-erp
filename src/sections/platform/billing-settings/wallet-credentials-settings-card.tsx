import type {
  WalletSecretsStatus,
  TestPlatformWalletSecretsResult,
} from 'src/api/firestore/loyalty';

import { useState, useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Switch from '@mui/material/Switch';
import Divider from '@mui/material/Divider';
import Collapse from '@mui/material/Collapse';
import TextField from '@mui/material/TextField';
import CardHeader from '@mui/material/CardHeader';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import LoadingButton from '@mui/lab/LoadingButton';
import FormControlLabel from '@mui/material/FormControlLabel';

import { useBoolean } from 'src/hooks/use-boolean';

import { fDate } from 'src/utils/format-time';
import { getFirebaseErrorMessage } from 'src/utils/firebase-error';

import { useTranslate } from 'src/locales';
import {
  savePlatformWalletSecretsCf,
  testPlatformWalletSecretsCf,
  getPlatformWalletSecretsStatusCf,
} from 'src/api/firestore/loyalty';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

// ----------------------------------------------------------------------

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = raw.indexOf(',');
      resolve(commaIdx >= 0 ? raw.slice(commaIdx + 1) : raw);
    };
    reader.onerror = () => reject(reader.error || new Error('Falha ao ler arquivo.'));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error || new Error('Falha ao ler arquivo.'));
    reader.readAsText(file);
  });
}

// ----------------------------------------------------------------------

export function WalletCredentialsSettingsCard() {
  const { t } = useTranslate('common');
  const open = useBoolean(true);

  const [status, setStatus] = useState<WalletSecretsStatus | null>(null);

  // Apple Wallet fields
  const [appleEnabled, setAppleEnabled] = useState(false);
  const [passTypeIdentifier, setPassTypeIdentifier] = useState('');
  const [teamIdentifier, setTeamIdentifier] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [p12Base64, setP12Base64] = useState('');
  const [p12FileName, setP12FileName] = useState('');
  const [p12Password, setP12Password] = useState('');
  const [wwdrCertPem, setWwdrCertPem] = useState('');

  // Google Wallet fields
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [issuerId, setIssuerId] = useState('');
  const [serviceAccountJson, setServiceAccountJson] = useState('');

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestPlatformWalletSecretsResult | null>(null);

  const applyStatus = useCallback((res: WalletSecretsStatus) => {
    setStatus(res);
    setAppleEnabled(Boolean(res.apple.enabled));
    setPassTypeIdentifier(res.apple.passTypeIdentifier || '');
    setTeamIdentifier(res.apple.teamIdentifier || '');
    setOrganizationName(res.apple.organizationName || '');
    setGoogleEnabled(Boolean(res.google.enabled));
    setIssuerId(res.google.issuerId || '');
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await getPlatformWalletSecretsStatusCf();
      applyStatus(res);
    } catch {
      // silent if not configured yet
    }
  }, [applyStatus]);

  useEffect(() => {
    load();
  }, [load]);

  const handleP12FileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const base64 = await readFileAsBase64(file);
      setP12Base64(base64);
      setP12FileName(file.name);
    } catch (error) {
      toast.error(getFirebaseErrorMessage(error, t('loyalty.platformCard.saveError')));
    }
  };

  const handleGoogleJsonFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await readFileAsText(file);
      setServiceAccountJson(text);
    } catch (error) {
      toast.error(getFirebaseErrorMessage(error, t('loyalty.platformCard.saveError')));
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setTestResult(null);
    try {
      const res = await savePlatformWalletSecretsCf({
        apple: {
          enabled: appleEnabled,
          passTypeIdentifier: passTypeIdentifier.trim(),
          teamIdentifier: teamIdentifier.trim(),
          organizationName: organizationName.trim(),
          ...(p12Base64 ? { p12Base64 } : {}),
          ...(p12Password.trim() ? { p12Password: p12Password.trim() } : {}),
          ...(wwdrCertPem.trim() ? { wwdrCertPem: wwdrCertPem.trim() } : {}),
        },
        google: {
          enabled: googleEnabled,
          issuerId: issuerId.trim(),
          ...(serviceAccountJson.trim()
            ? { serviceAccountJson: serviceAccountJson.trim() }
            : {}),
        },
      });
      applyStatus(res.status);
      setP12Base64('');
      setP12FileName('');
      setP12Password('');
      setWwdrCertPem('');
      setServiceAccountJson('');
      toast.success(t('loyalty.platformCard.saveSuccess'));
    } catch (error) {
      toast.error(getFirebaseErrorMessage(error, t('loyalty.platformCard.saveError')));
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testPlatformWalletSecretsCf({ provider: 'all' });
      setTestResult(res);
      toast.success(t('loyalty.platformCard.testSuccess'));
    } catch (error) {
      toast.error(getFirebaseErrorMessage(error, t('loyalty.platformCard.testError')));
    } finally {
      setTesting(false);
    }
  };

  const appleConfigured = Boolean(status?.apple.hasP12 && status?.apple.passTypeIdentifier);
  const googleConfigured = Boolean(status?.google.hasPrivateKey && status?.google.issuerId);
  const anyConfigured = appleConfigured || googleConfigured;

  return (
    <Card sx={{ mt: 3 }}>
      <CardHeader
        title={t('loyalty.platformCard.title')}
        subheader={t('loyalty.platformCard.subheader')}
        action={
          <Stack direction="row" spacing={1} alignItems="center">
            <Label variant="soft" color={appleConfigured ? 'success' : 'warning'}>
              Apple: {appleConfigured ? t('loyalty.platformCard.configured') : t('loyalty.platformCard.pending')}
            </Label>
            <Label variant="soft" color={googleConfigured ? 'success' : 'warning'}>
              Google: {googleConfigured ? t('loyalty.platformCard.configured') : t('loyalty.platformCard.pending')}
            </Label>
            <IconButton onClick={open.onToggle}>
              <Iconify
                icon={open.value ? 'eva:arrow-ios-upward-fill' : 'eva:arrow-ios-downward-fill'}
              />
            </IconButton>
          </Stack>
        }
        sx={{ mb: 3 }}
      />

      <Collapse in={open.value}>
        <Divider />

        <Stack spacing={3} sx={{ p: 3 }}>
          {/* Apple Wallet Section */}
          <Stack spacing={2}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              alignItems={{ sm: 'center' }}
              justifyContent="space-between"
              spacing={1}
            >
              <Typography variant="subtitle1">{t('loyalty.platformCard.appleSection')}</Typography>
              <FormControlLabel
                control={
                  <Switch
                    checked={appleEnabled}
                    onChange={(e) => setAppleEnabled(e.target.checked)}
                  />
                }
                label={t('loyalty.platformCard.appleEnabled')}
              />
            </Stack>

            <Box
              sx={{
                display: 'grid',
                gap: 2,
                gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' },
              }}
            >
              <TextField
                fullWidth
                label={t('loyalty.platformCard.passTypeIdentifier')}
                placeholder={t('loyalty.platformCard.passTypePlaceholder')}
                value={passTypeIdentifier}
                onChange={(e) => setPassTypeIdentifier(e.target.value)}
              />
              <TextField
                fullWidth
                label={t('loyalty.platformCard.teamIdentifier')}
                placeholder={t('loyalty.platformCard.teamPlaceholder')}
                value={teamIdentifier}
                onChange={(e) => setTeamIdentifier(e.target.value)}
              />
              <TextField
                fullWidth
                label={t('loyalty.platformCard.organizationName')}
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
              />
            </Box>

            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={2}
              alignItems={{ sm: 'center' }}
            >
              <Button
                component="label"
                variant="outlined"
                color="inherit"
                startIcon={<Iconify icon="solar:upload-minimalistic-bold" />}
                sx={{ flexShrink: 0 }}
              >
                {t('loyalty.platformCard.p12UploadButton')}
                <input
                  hidden
                  type="file"
                  accept=".p12,.pfx,application/x-pkcs12"
                  onChange={handleP12FileChange}
                />
              </Button>

              {p12FileName ? (
                <Label variant="soft" color="info">
                  {t('loyalty.platformCard.p12SelectedBadge', { name: p12FileName })}
                </Label>
              ) : status?.apple.hasP12 ? (
                <Label variant="soft" color="success">
                  {status.apple.certValidToIso
                    ? t('loyalty.platformCard.p12SavedBadgeWithDate', {
                        date: fDate(status.apple.certValidToIso),
                      })
                    : t('loyalty.platformCard.p12SavedBadge')}
                </Label>
              ) : null}

              {status?.apple.hasWwdr && (
                <Label variant="soft" color="success">
                  {t('loyalty.platformCard.wwdrSavedBadge')}
                </Label>
              )}
            </Stack>

            <TextField
              fullWidth
              type="password"
              label={t('loyalty.platformCard.p12Password')}
              placeholder={t('loyalty.platformCard.p12PasswordPlaceholder')}
              value={p12Password}
              onChange={(e) => setP12Password(e.target.value)}
            />

            <TextField
              fullWidth
              multiline
              rows={3}
              label={t('loyalty.platformCard.wwdrCertPem')}
              placeholder={t('loyalty.platformCard.wwdrPlaceholder')}
              value={wwdrCertPem}
              onChange={(e) => setWwdrCertPem(e.target.value)}
              InputProps={{ sx: { fontFamily: 'monospace', fontSize: 12 } }}
            />
          </Stack>

          <Divider sx={{ borderStyle: 'dashed' }} />

          {/* Google Wallet Section */}
          <Stack spacing={2}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              alignItems={{ sm: 'center' }}
              justifyContent="space-between"
              spacing={1}
            >
              <Typography variant="subtitle1">{t('loyalty.platformCard.googleSection')}</Typography>
              <FormControlLabel
                control={
                  <Switch
                    checked={googleEnabled}
                    onChange={(e) => setGoogleEnabled(e.target.checked)}
                  />
                }
                label={t('loyalty.platformCard.googleEnabled')}
              />
            </Stack>

            <TextField
              fullWidth
              label={t('loyalty.platformCard.issuerId')}
              placeholder={t('loyalty.platformCard.issuerIdPlaceholder')}
              value={issuerId}
              onChange={(e) => setIssuerId(e.target.value)}
            />

            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={2}
              alignItems={{ sm: 'center' }}
            >
              <Button
                component="label"
                variant="outlined"
                color="inherit"
                startIcon={<Iconify icon="solar:file-text-bold" />}
                sx={{ flexShrink: 0 }}
              >
                {t('loyalty.platformCard.serviceAccountUploadButton')}
                <input
                  hidden
                  type="file"
                  accept=".json,application/json"
                  onChange={handleGoogleJsonFileChange}
                />
              </Button>

              {status?.google.hasPrivateKey && status.google.serviceAccountEmail && (
                <Label variant="soft" color="success">
                  {t('loyalty.platformCard.serviceAccountSavedBadge', {
                    email: status.google.serviceAccountEmail,
                  })}
                </Label>
              )}
            </Stack>

            <TextField
              fullWidth
              multiline
              rows={4}
              label={t('loyalty.platformCard.serviceAccountJson')}
              placeholder={t('loyalty.platformCard.serviceAccountPlaceholder')}
              value={serviceAccountJson}
              onChange={(e) => setServiceAccountJson(e.target.value)}
              InputProps={{ sx: { fontFamily: 'monospace', fontSize: 12 } }}
            />
          </Stack>

          {/* Test feedback per provider */}
          {testResult && (
            <Stack spacing={1.5}>
              {testResult.apple && (
                <Alert severity={testResult.apple.ok ? 'success' : 'error'}>
                  <strong>{t('loyalty.platformCard.appleProvider')}:</strong>{' '}
                  {testResult.apple.detail}
                  {testResult.apple.validToIso
                    ? ` (${fDate(testResult.apple.validToIso)})`
                    : ''}
                </Alert>
              )}
              {testResult.google && (
                <Alert severity={testResult.google.ok ? 'success' : 'error'}>
                  <strong>{t('loyalty.platformCard.googleProvider')}:</strong>{' '}
                  {testResult.google.detail}
                </Alert>
              )}
            </Stack>
          )}

          <Stack direction="row" justifyContent="flex-end" spacing={1.5}>
            <LoadingButton
              variant="outlined"
              color="inherit"
              loading={testing}
              disabled={!anyConfigured}
              startIcon={<Iconify icon="solar:bolt-bold" />}
              onClick={handleTest}
            >
              {t('loyalty.platformCard.testButton')}
            </LoadingButton>
            <LoadingButton variant="contained" loading={saving} onClick={handleSave}>
              {t('loyalty.platformCard.saveButton')}
            </LoadingButton>
          </Stack>
        </Stack>
      </Collapse>
    </Card>
  );
}
