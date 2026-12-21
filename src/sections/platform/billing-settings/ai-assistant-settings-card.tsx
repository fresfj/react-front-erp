import type { AiPlatformProvider } from 'src/api/firestore/whatsapp';

import { useState, useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Divider from '@mui/material/Divider';
import Collapse from '@mui/material/Collapse';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import CardHeader from '@mui/material/CardHeader';
import IconButton from '@mui/material/IconButton';
import LoadingButton from '@mui/lab/LoadingButton';

import { useBoolean } from 'src/hooks/use-boolean';

import { getFirebaseErrorMessage } from 'src/utils/firebase-error';

import {
  getAiPlatformStatusCf,
  updateAiPlatformConfigCf,
  testAiPlatformConnectionCf,
} from 'src/api/firestore/whatsapp';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

// ----------------------------------------------------------------------

export function AiAssistantSettingsCard() {
  const open = useBoolean(true);

  const [provider, setProvider] = useState<AiPlatformProvider>('gemini');
  const [model, setModel] = useState('');
  const [effectiveModel, setEffectiveModel] = useState('gemini-2.5-flash');
  const [apiKey, setApiKey] = useState('');
  const [inboundWebhookUrl, setInboundWebhookUrl] = useState('');
  const [storefrontBaseUrl, setStorefrontBaseUrl] = useState(
    typeof window !== 'undefined' ? window.location.origin : ''
  );
  const [n8nSyncWebhookUrl, setN8nSyncWebhookUrl] = useState('');
  const [n8nSyncSecret, setN8nSyncSecret] = useState('');
  const [n8nSyncSecretConfigured, setN8nSyncSecretConfigured] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await getAiPlatformStatusCf();
      setProvider(res.provider);
      setModel(res.model || '');
      setEffectiveModel(res.effectiveModel);
      setConfigured(res.apiKeyConfigured);
      if (res.inboundWebhookUrl) setInboundWebhookUrl(res.inboundWebhookUrl);
      if (res.storefrontBaseUrl) setStorefrontBaseUrl(res.storefrontBaseUrl);
      if (res.n8nSyncWebhookUrl) setN8nSyncWebhookUrl(res.n8nSyncWebhookUrl);
      setN8nSyncSecretConfigured(Boolean(res.n8nSyncSecretConfigured));
    } catch {
      // silent if not configured yet
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSave = async () => {
    setSaving(true);
    setTestResult(null);
    try {
      const res = await updateAiPlatformConfigCf({
        provider,
        model: model.trim(),
        apiKey: apiKey.trim() || undefined,
        inboundWebhookUrl: inboundWebhookUrl.trim(),
        storefrontBaseUrl: storefrontBaseUrl.trim(),
        n8nSyncWebhookUrl: n8nSyncWebhookUrl.trim(),
        n8nSyncSecret: n8nSyncSecret.trim() || undefined,
      });
      setConfigured(res.apiKeyConfigured);
      setEffectiveModel(res.effectiveModel);
      setN8nSyncSecretConfigured(Boolean(res.n8nSyncSecretConfigured));
      setApiKey('');
      setN8nSyncSecret('');
      toast.success('Configuração da IA da Plataforma salva com segurança!');
    } catch (error) {
      toast.error(getFirebaseErrorMessage(error, 'Erro ao salvar configuração da IA.'));
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testAiPlatformConnectionCf();
      const msg = `${res.provider.toUpperCase()} (${res.model}): ${res.replyPreview}`;
      setTestResult(msg);
      toast.success('Conexão com a IA validada com sucesso!');
    } catch (error) {
      toast.error(getFirebaseErrorMessage(error, 'Falha ao testar conexão com a IA.'));
    } finally {
      setTesting(false);
    }
  };

  const defaultModelHint = provider === 'openai' ? 'gpt-4o-mini' : 'gemini-2.5-flash';

  return (
    <Card sx={{ mt: 3 }}>
      <CardHeader
        title="IA da Plataforma — Atendente WhatsApp (Gemini / OpenAI)"
        subheader="Credencial global armazenada exclusivamente em platformSecrets/aiAssistant (usada por todas as lojas que ativarem o Atendente IA)"
        action={
          <Stack direction="row" spacing={1} alignItems="center">
            <Label variant="soft" color={configured ? 'success' : 'warning'}>
              {configured ? `IA ativa (${effectiveModel})` : 'Chave pendente'}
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

        <Stack spacing={2.5} sx={{ p: 3 }}>
          <Box
            sx={{
              display: 'grid',
              gap: 2,
              gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)' },
            }}
          >
            <TextField
              select
              fullWidth
              label="Provedor de IA padrão"
              value={provider}
              onChange={(e) => setProvider(e.target.value as AiPlatformProvider)}
            >
              <MenuItem value="gemini">Google Gemini (Recomendado — Flash)</MenuItem>
              <MenuItem value="openai">OpenAI (GPT-4o mini)</MenuItem>
            </TextField>

            <TextField
              fullWidth
              label="Modelo (opcional — vazio usa o padrão)"
              placeholder={defaultModelHint}
              value={model}
              onChange={(e) => setModel(e.target.value)}
              helperText={`Padrão atual: ${defaultModelHint}`}
            />
          </Box>

          <TextField
            fullWidth
            type="password"
            label="API Key do Provedor (deixe em branco para manter a atual)"
            placeholder={
              configured
                ? '••••••••••••••••••••••••'
                : provider === 'openai'
                  ? 'sk-...'
                  : 'AIza...'
            }
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            helperText="Salva apenas em platformSecrets/aiAssistant nas Cloud Functions (nunca exposta ao navegador)."
          />

          <Box
            sx={{
              display: 'grid',
              gap: 2,
              gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)' },
            }}
          >
            <TextField
              fullWidth
              label="URL do Webhook de Atendimento (whatsappInboundWebhook)"
              placeholder="https://us-central1-checkout-shop-b5bb3.cloudfunctions.net/whatsappInboundWebhook"
              value={inboundWebhookUrl}
              onChange={(e) => setInboundWebhookUrl(e.target.value)}
              helperText="Usada pelo botão 1-clique 'Ativar webhook' em /dashboard/account/whatsapp."
            />

            <TextField
              fullWidth
              label="URL base do Cardápio Online"
              placeholder="https://erp.seudominio.com.br"
              value={storefrontBaseUrl}
              onChange={(e) => setStorefrontBaseUrl(e.target.value)}
              helperText="Prefixo usado pela IA e pela auto-resposta para montar o link /p/{slug}."
            />
          </Box>

          <Box
            sx={{
              display: 'grid',
              gap: 2,
              gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)' },
            }}
          >
            <TextField
              fullWidth
              label="URL de Sync n8n (Redis — custo zero Firebase)"
              placeholder="https://webhook.ds3i.com.br/webhook/erp-whatsapp-sync"
              value={n8nSyncWebhookUrl}
              onChange={(e) => setN8nSyncWebhookUrl(e.target.value)}
              helperText="Recebe o snapshot da loja e cardápio ao salvar em /dashboard/account/whatsapp."
            />

            <TextField
              fullWidth
              type="password"
              label="Segredo de Sync n8n (x-erp-sync-secret)"
              placeholder={n8nSyncSecretConfigured ? '••••••••••••••••' : 'Defina um segredo'}
              value={n8nSyncSecret}
              onChange={(e) => setN8nSyncSecret(e.target.value)}
              helperText="Armazenado apenas em platformSecrets/aiAssistant."
            />
          </Box>

          {testResult && <Alert severity="success">{testResult}</Alert>}

          <Stack direction="row" justifyContent="flex-end" spacing={1.5}>
            <LoadingButton
              variant="outlined"
              color="inherit"
              loading={testing}
              disabled={!configured}
              startIcon={<Iconify icon="solar:bolt-bold" />}
              onClick={handleTest}
            >
              Testar conexão IA
            </LoadingButton>
            <LoadingButton variant="contained" loading={saving} onClick={handleSave}>
              Salvar IA da Plataforma
            </LoadingButton>
          </Stack>
        </Stack>
      </Collapse>
    </Card>
  );
}
