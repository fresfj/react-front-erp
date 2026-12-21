import type { WhatsappAutoReplyConfig } from 'src/api/firestore/whatsapp';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Switch from '@mui/material/Switch';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Collapse from '@mui/material/Collapse';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import CardHeader from '@mui/material/CardHeader';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import LoadingButton from '@mui/lab/LoadingButton';
import FormControlLabel from '@mui/material/FormControlLabel';

import { useBoolean } from 'src/hooks/use-boolean';

import { useTranslate } from 'src/locales';
import { DEFAULT_WHATSAPP_AUTO_REPLY } from 'src/api/firestore/whatsapp';

import { Iconify } from 'src/components/iconify';

// ----------------------------------------------------------------------

type Props = {
  value: WhatsappAutoReplyConfig;
  onChange: (next: WhatsappAutoReplyConfig) => void;
  onSave: () => Promise<void>;
  saving: boolean;
  canEdit: boolean;
  storeSlug?: string;
  inboundWebhookUrl?: string;
  onEnableInboundWebhook: () => Promise<void>;
  enablingWebhook: boolean;
};

export function WhatsappAutoReplyCard({
  value,
  onChange,
  onSave,
  saving,
  canEdit,
  storeSlug,
  inboundWebhookUrl,
  onEnableInboundWebhook,
  enablingWebhook,
}: Props) {
  const { t } = useTranslate('common');
  const open = useBoolean(true);

  const catalogPreviewUrl =
    storeSlug && typeof window !== 'undefined' ? `${window.location.origin}/p/${storeSlug}` : '';

  return (
    <Card>
      <CardHeader
        title={t('whatsappAttendance.autoReply.title', {
          defaultValue: 'Auto-resposta (Cardápio Online)',
        })}
        subheader={t('whatsappAttendance.autoReply.subheader', {
          defaultValue:
            'Quando um cliente enviar mensagem no WhatsApp, informe automaticamente o link do cardápio online para fazer o pedido.',
        })}
        action={
          <IconButton onClick={open.onToggle}>
            <Iconify
              icon={open.value ? 'eva:arrow-ios-upward-fill' : 'eva:arrow-ios-downward-fill'}
            />
          </IconButton>
        }
        sx={{ mb: 2 }}
      />

      <Collapse in={open.value}>
        <Divider />

        <Stack spacing={2.5} sx={{ p: 3 }}>
          <FormControlLabel
            control={
              <Switch
                checked={value.enabled}
                disabled={!canEdit}
                onChange={(e) => onChange({ ...value, enabled: e.target.checked })}
              />
            }
            label={
              <Box>
                <Typography variant="subtitle2">
                  {t('whatsappAttendance.autoReply.enableLabel', {
                    defaultValue: 'Ativar auto-resposta com link do cardápio online',
                  })}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {t('whatsappAttendance.autoReply.enableHint', {
                    defaultValue:
                      'Custo zero de IA. Se o Atendente IA abaixo estiver ligado, a IA assume a conversa e usa este texto como fallback.',
                  })}
                </Typography>
              </Box>
            }
          />

          <Box
            sx={{
              display: 'grid',
              gap: 2,
              gridTemplateColumns: { xs: '1fr', sm: '240px 1fr' },
              alignItems: 'center',
            }}
          >
            <TextField
              select
              label={t('whatsappAttendance.autoReply.cooldownLabel', {
                defaultValue: 'Intervalo mínimo por cliente',
              })}
              value={value.cooldownHours}
              disabled={!canEdit}
              onChange={(e) => onChange({ ...value, cooldownHours: Number(e.target.value) })}
            >
              <MenuItem value={1}>1 hora</MenuItem>
              <MenuItem value={6}>6 horas (Recomendado)</MenuItem>
              <MenuItem value={12}>12 horas</MenuItem>
              <MenuItem value={24}>24 horas</MenuItem>
            </TextField>

            <FormControlLabel
              control={
                <Switch
                  checked={value.onlyWhenStoreClosed}
                  disabled={!canEdit}
                  onChange={(e) => onChange({ ...value, onlyWhenStoreClosed: e.target.checked })}
                />
              }
              label={t('whatsappAttendance.autoReply.onlyWhenClosed', {
                defaultValue: 'Enviar somente quando a loja estiver fechada',
              })}
            />
          </Box>

          <TextField
            fullWidth
            multiline
            rows={4}
            label={t('whatsappAttendance.autoReply.messageLabel', {
              defaultValue: 'Mensagem de boas-vindas',
            })}
            value={value.messageTemplate}
            disabled={!canEdit}
            onChange={(e) => onChange({ ...value, messageTemplate: e.target.value })}
            helperText={
              catalogPreviewUrl
                ? `Variáveis: {{loja}}, {{link}} (${catalogPreviewUrl}), {{horario}}`
                : 'Variáveis: {{loja}}, {{link}}, {{horario}} — configure o slug em Loja Online para gerar o link automático.'
            }
          />

          {inboundWebhookUrl && canEdit && (
            <Alert
              severity="info"
              action={
                <LoadingButton
                  sx={{width: 180}}
                  color="info"
                  variant="soft"
                  loading={enablingWebhook}
                  onClick={onEnableInboundWebhook}
                >
                  {t('whatsappAttendance.autoReply.enableWebhookBtn', {
                    defaultValue: 'Ativar webhook',
                  })}
                </LoadingButton>
              }
            >
              {t('whatsappAttendance.autoReply.webhookHint', {
                defaultValue:
                  'Para responder mensagens recebidas automaticamente, aponte o webhook da instância para o receptor oficial de atendimento (MESSAGES_UPSERT).',
              })}
            </Alert>
          )}

          {canEdit && (
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Button
                size="small"
                color="inherit"
                variant="outlined"
                startIcon={<Iconify icon="solar:restart-bold" width={16} />}
                onClick={() =>
                  onChange({
                    ...value,
                    messageTemplate: DEFAULT_WHATSAPP_AUTO_REPLY.messageTemplate,
                  })
                }
              >
                {t('whatsappAttendance.autoReply.resetTemplate', {
                  defaultValue: 'Restaurar mensagem padrão',
                })}
              </Button>

              <LoadingButton
                variant="contained"
                loading={saving}
                startIcon={<Iconify icon="solar:diskette-bold" />}
                onClick={onSave}
              >
                {t('whatsappAttendance.autoReply.save', { defaultValue: 'Salvar auto-resposta' })}
              </LoadingButton>
            </Stack>
          )}
        </Stack>
      </Collapse>
    </Card>
  );
}
