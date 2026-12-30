import type { Enterprise } from 'src/api/firestore/platform';
import type {
  OrderTicketConfig,
  OrderTicketPrintMode,
  OrderTicketSectionId,
  OrderTicketPaperWidth,
  OrderTicketProfileKey,
  OrderTicketSectionsConfig,
} from 'src/sections/pos/order-ticket/order-ticket-config';

import { useState, useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';
import Tab from '@mui/material/Tab';
import Card from '@mui/material/Card';
import Tabs from '@mui/material/Tabs';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Switch from '@mui/material/Switch';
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

import { getFirebaseErrorMessage } from 'src/utils/firebase-error';

import { useTranslate } from 'src/locales';
import { playSound } from 'src/lib/sound/play-sound';
import { updateEnterpriseSettings } from 'src/api/firestore/platform';
import { printTicketWithSelectedPrinter } from 'src/lib/printer/printer-connection';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

import { OrderTicketRenderer } from 'src/sections/pos/order-ticket/order-ticket-renderer';
import { SAMPLE_TICKET_ORDERS } from 'src/sections/pos/order-ticket/order-ticket-sample-orders';
import {
  FIXED_TOP_SECTIONS,
  FIXED_BOTTOM_SECTIONS,
  reorderMiddleSections,
  getDefaultProfileConfig,
  resolveOrderTicketConfig,
  countActiveSectionFields,
} from 'src/sections/pos/order-ticket/order-ticket-config';

import { PrinterSearchDialog } from './printer-search-dialog';

// ----------------------------------------------------------------------

type PreviewScenario = 'delivery' | 'pickup' | 'table';

const SECTION_META: Record<
  OrderTicketSectionId,
  { title: string; fixedHint?: string; fields: Array<{ key: string; label: string }> }
> = {
  header: {
    title: 'Cabeçalho',
    fixedHint: 'Sempre no começo',
    fields: [
      { key: 'showNonFiscalBanner', label: 'Faixa "CUPOM NÃO FISCAL" / "VIA COZINHA"' },
      { key: 'showStoreName', label: 'Nome da loja' },
      { key: 'showOrderTypeBadge', label: 'Modalidade (ENTREGA / RETIRADA / MESA)' },
      { key: 'showCodeBadge', label: 'Código do pedido em destaque' },
      { key: 'showCreatedAt', label: 'Data e hora de criação' },
      { key: 'showWaiterInfo', label: 'Garçom responsável (pedidos de mesa)' },
    ],
  },
  customer: {
    title: 'Cliente',
    fields: [
      { key: 'showName', label: 'Nome do cliente' },
      { key: 'showPhone', label: 'Telefone do cliente' },
    ],
  },
  fulfillment: {
    title: 'Entrega ou retirada',
    fields: [
      { key: 'showType', label: 'Tipo de entrega / retirada' },
      { key: 'showAddress', label: 'Endereço completo de entrega' },
      { key: 'showEstimate', label: 'Previsão / horário agendado' },
      { key: 'showTableNumber', label: 'Número da mesa' },
    ],
  },
  items: {
    title: 'Itens',
    fields: [
      { key: 'showComplements', label: 'Complementos e adicionais' },
      { key: 'showUnitPrices', label: 'Exibir valores dos itens' },
      { key: 'showItemNotes', label: 'Observação do item em destaque' },
      { key: 'showItemCount', label: 'Quantidade total de itens' },
      { key: 'showOrderNotes', label: 'Observações gerais do pedido' },
    ],
  },
  totals: {
    title: 'Valores',
    fields: [
      { key: 'showSubtotal', label: 'Total dos itens (=)' },
      { key: 'showDeliveryFee', label: 'Valor da entrega (+)' },
      { key: 'showTotal', label: 'TOTAL (=)' },
    ],
  },
  payment: {
    title: 'Pagamento',
    fields: [
      { key: 'showMethod', label: 'Forma de pagamento' },
      {
        key: 'showPaymentStatusBanner',
        label: 'Faixa de cobrança (PAGO ONLINE / COBRAR NA ENTREGA)',
      },
      { key: 'showChangeFor', label: 'Informações de troco' },
    ],
  },
  footer: {
    title: 'Rodapé',
    fixedHint: 'Sempre no fim',
    fields: [
      { key: 'showPrintedAt', label: 'Data e hora da impressão' },
      { key: 'showWhatsappPromo', label: 'Texto de divulgação WhatsApp / cardápio' },
    ],
  },
  qr: {
    title: 'QR Code (Entregador / Acompanhamento)',
    fixedHint: 'Sempre no fim',
    fields: [],
  },
};

type Props = {
  enterprise: Enterprise | null;
  enterpriseId?: string;
  canEdit: boolean;
};

export function OrderTicketConfigCard({ enterprise, enterpriseId, canEdit }: Props) {
  const { t } = useTranslate('common');
  const openCard = useBoolean(true);

  const [config, setConfig] = useState<OrderTicketConfig>(() =>
    resolveOrderTicketConfig(enterprise?.orderTicketConfig)
  );
  const [activeProfile, setActiveProfile] = useState<OrderTicketProfileKey>('delivery');
  const [previewScenario, setPreviewScenario] = useState<PreviewScenario>('delivery');
  const [expandedSection, setExpandedSection] = useState<OrderTicketSectionId | null>('items');
  const [saving, setSaving] = useState(false);
  const [printingTest, setPrintingTest] = useState(false);
  const printerSearch = useBoolean();

  useEffect(() => {
    setConfig(resolveOrderTicketConfig(enterprise?.orderTicketConfig));
  }, [enterprise?.orderTicketConfig]);

  const currentProfile = config.profiles[activeProfile];
  const middleSections = currentProfile.sectionOrder.filter(
    (id) => !FIXED_TOP_SECTIONS.includes(id) && !FIXED_BOTTOM_SECTIONS.includes(id)
  );

  const updateCurrentProfile = useCallback(
    (
      updater: (
        prev: OrderTicketConfig['profiles'][OrderTicketProfileKey]
      ) => OrderTicketConfig['profiles'][OrderTicketProfileKey]
    ) => {
      setConfig((prev) => ({
        ...prev,
        profiles: {
          ...prev.profiles,
          [activeProfile]: updater(prev.profiles[activeProfile]),
        },
      }));
    },
    [activeProfile]
  );

  const handleToggleSection = (sectionId: OrderTicketSectionId, enabled: boolean) => {
    updateCurrentProfile((prof) => ({
      ...prof,
      sections: {
        ...prof.sections,
        [sectionId]: {
          ...prof.sections[sectionId],
          enabled,
        },
      },
    }));
  };

  const handleUpdateSectionField = <K extends OrderTicketSectionId>(
    sectionId: K,
    fieldKey: string,
    value: unknown
  ) => {
    updateCurrentProfile((prof) => ({
      ...prof,
      sections: {
        ...prof.sections,
        [sectionId]: {
          ...prof.sections[sectionId],
          [fieldKey]: value,
        } as OrderTicketSectionsConfig[K],
      },
    }));
  };

  const handleMoveSection = (sectionId: OrderTicketSectionId, direction: 'up' | 'down') => {
    updateCurrentProfile((prof) => ({
      ...prof,
      sectionOrder: reorderMiddleSections(prof.sectionOrder, sectionId, direction),
    }));
  };

  const handleResetProfile = () => {
    updateCurrentProfile(() => getDefaultProfileConfig(activeProfile));
    toast.info(
      t('orderTicket.config.resetDone', {
        defaultValue: 'Perfil restaurado para o padrão. Clique em Salvar Notinha para aplicar.',
      })
    );
  };

  const handleSave = async () => {
    if (!enterpriseId || !canEdit) return;
    setSaving(true);
    try {
      await updateEnterpriseSettings(enterpriseId, { orderTicketConfig: config });
      playSound('success');
      toast.success(
        t('orderTicket.config.saveSuccess', {
          defaultValue: 'Configuração da Notinha salva com sucesso!',
        })
      );
    } catch (error) {
      playSound('error');
      toast.error(
        getFirebaseErrorMessage(
          error,
          t('orderTicket.config.saveError', { defaultValue: 'Erro ao salvar configuração da Notinha' })
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const handlePrintTest = () => {
    setPrintingTest(true);
    const cleanup = () => setPrintingTest(false);
    window.addEventListener('afterprint', cleanup, { once: true });
    window.setTimeout(() => {
      printTicketWithSelectedPrinter({ elementId: 'order-ticket-preview-print-area' })
        .then((result) => {
          if (result.fallbackToDriver) {
            toast.info(
              t('printer.print.fallbackDriver', {
                defaultValue:
                  'Não foi possível enviar para a impressora térmica. Abrindo o driver do computador.',
              })
            );
          }
          if (result.used !== 'driver') {
            cleanup();
            toast.success(
              t('printer.print.sent', { defaultValue: 'Cupom enviado para a impressora.' })
            );
          }
        })
        .catch(() => {
          cleanup();
          toast.error(t('printer.print.error', { defaultValue: 'Falha ao imprimir o cupom.' }));
        });
    }, 120);
  };

  return (
    <Card>
      {printingTest && (
        <style>{`
          @media print {
            @page {
              size: ${config.paperWidth} auto;
              margin: 0;
            }
            body * {
              visibility: hidden !important;
            }
            #order-ticket-preview-print-area,
            #order-ticket-preview-print-area * {
              visibility: visible !important;
            }
            #order-ticket-preview-print-area {
              position: fixed !important;
              left: 0 !important;
              top: 0 !important;
              width: ${config.paperWidth} !important;
              padding: 0 !important;
              margin: 0 !important;
              background: #fff !important;
            }
          }
        `}</style>
      )}

      <CardHeader
        title={t('orderTicket.config.title', { defaultValue: 'Notinha (Cupom Não Fiscal)' })}
        subheader={t('orderTicket.config.subheader', {
          defaultValue:
            'Configure a impressão operacional para Cozinha, Entregador e Cliente em bobina 80mm ou 58mm.',
        })}
        action={
          <IconButton onClick={openCard.onToggle}>
            <Iconify
              icon={openCard.value ? 'eva:arrow-ios-upward-fill' : 'eva:arrow-ios-downward-fill'}
            />
          </IconButton>
        }
        sx={{ mb: 2 }}
      />

      <Collapse in={openCard.value}>
        <Divider />

        <Box
          sx={{
            p: 3,
            display: 'grid',
            gap: 3,
            gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 340px' },
            alignItems: 'start',
          }}
        >
          {/* Left Column: Controls + Sections */}
          <Stack spacing={2.5}>
            <Box
              sx={{
                display: 'grid',
                gap: 2,
                gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)' },
              }}
            >
              <TextField
                select
                label={t('orderTicket.config.paperWidth', { defaultValue: 'Largura da bobina' })}
                value={config.paperWidth}
                disabled={!canEdit}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    paperWidth: e.target.value as OrderTicketPaperWidth,
                  }))
                }
              >
                <MenuItem value="80mm">Térmica 80mm (Padrão)</MenuItem>
                <MenuItem value="58mm">Térmica 58mm (Compacta)</MenuItem>
              </TextField>

              <TextField
                select
                label={t('orderTicket.config.defaultPrintMode', {
                  defaultValue: 'Padrão ao imprimir / aceitar pedido',
                })}
                value={config.defaultPrintMode}
                disabled={!canEdit}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    defaultPrintMode: e.target.value as OrderTicketPrintMode,
                  }))
                }
              >
                <MenuItem value="both">Ambas (Pedido/Entregador + Cozinha)</MenuItem>
                <MenuItem value="delivery">Somente Pedido / Entregador</MenuItem>
                <MenuItem value="kitchen">Somente Via Cozinha</MenuItem>
              </TextField>
            </Box>

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <FormControlLabel
                control={
                  <Switch
                    checked={config.fontWeight === 'bold'}
                    disabled={!canEdit}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        fontWeight: e.target.checked ? 'bold' : 'normal',
                      }))
                    }
                  />
                }
                label={t('orderTicket.config.boldText', {
                  defaultValue: 'Negrito reforçado (melhor leitura térmica)',
                })}
              />

              <FormControlLabel
                control={
                  <Switch
                    checked={config.highlightInverted}
                    disabled={!canEdit}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        highlightInverted: e.target.checked,
                      }))
                    }
                  />
                }
                label={t('orderTicket.config.highlightInverted', {
                  defaultValue: 'Destaque invertido (tarja preta)',
                })}
              />
            </Stack>

            <Divider />

            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              alignItems={{ xs: 'stretch', sm: 'center' }}
              justifyContent="space-between"
              spacing={1.5}
            >
              <Tabs
                value={activeProfile}
                onChange={(_, val: OrderTicketProfileKey) => setActiveProfile(val)}
                sx={{ minHeight: 40 }}
              >
                <Tab
                  value="delivery"
                  label={t('orderTicket.profiles.delivery', {
                    defaultValue: 'Via Pedido / Entregador',
                  })}
                  icon={<Iconify icon="solar:delivery-bold" width={18} />}
                  iconPosition="start"
                  sx={{ minHeight: 40 }}
                />
                <Tab
                  value="kitchen"
                  label={t('orderTicket.profiles.kitchen', { defaultValue: 'Via Cozinha' })}
                  icon={<Iconify icon="solar:chef-hat-bold" width={18} />}
                  iconPosition="start"
                  sx={{ minHeight: 40 }}
                />
              </Tabs>

              {canEdit && (
                <Button
                  size="small"
                  color="inherit"
                  variant="outlined"
                  startIcon={<Iconify icon="solar:restart-bold" width={16} />}
                  onClick={handleResetProfile}
                >
                  {t('orderTicket.config.resetDefault', { defaultValue: 'Restaurar padrão' })}
                </Button>
              )}
            </Stack>

            {/* Ordered Sections */}
            <Stack spacing={1.25}>
              {currentProfile.sectionOrder.map((secId) => {
                const meta = SECTION_META[secId];
                const isFixed =
                  FIXED_TOP_SECTIONS.includes(secId) || FIXED_BOTTOM_SECTIONS.includes(secId);
                const middleIdx = middleSections.indexOf(secId);
                const secState = currentProfile.sections[secId];
                const isExpanded = expandedSection === secId;
                const counts = countActiveSectionFields(secId, currentProfile.sections);

                return (
                  <Box
                    key={secId}
                    sx={{
                      border: (theme) => `1px solid ${theme.vars.palette.divider}`,
                      borderRadius: 1.5,
                      overflow: 'hidden',
                      bgcolor: secState.enabled ? 'background.paper' : 'background.neutral',
                    }}
                  >
                    <Stack
                      direction="row"
                      alignItems="center"
                      justifyContent="space-between"
                      spacing={1}
                      sx={{ px: 1.5, py: 1 }}
                    >
                      <Stack
                        direction="row"
                        alignItems="center"
                        spacing={1}
                        sx={{ flex: 1, cursor: 'pointer', minWidth: 0 }}
                        onClick={() => setExpandedSection(isExpanded ? null : secId)}
                      >
                        <Iconify
                          icon={
                            isExpanded
                              ? 'eva:arrow-ios-downward-fill'
                              : 'eva:arrow-ios-forward-fill'
                          }
                          width={18}
                        />
                        <Box sx={{ minWidth: 0 }}>
                          <Typography variant="subtitle2" noWrap>
                            {meta.title}
                          </Typography>
                          <Typography variant="caption" color="text.secondary" noWrap>
                            {meta.fixedHint ? `${meta.fixedHint} • ` : ''}
                            {counts.active} de {counts.total} ativo(s)
                          </Typography>
                        </Box>
                      </Stack>

                      <Stack direction="row" alignItems="center" spacing={0.5}>
                        {!isFixed && (
                          <>
                            <IconButton
                              size="small"
                              disabled={!canEdit || middleIdx <= 0}
                              onClick={() => handleMoveSection(secId, 'up')}
                            >
                              <Iconify icon="eva:arrow-upward-fill" width={16} />
                            </IconButton>
                            <IconButton
                              size="small"
                              disabled={!canEdit || middleIdx >= middleSections.length - 1}
                              onClick={() => handleMoveSection(secId, 'down')}
                            >
                              <Iconify icon="eva:arrow-downward-fill" width={16} />
                            </IconButton>
                          </>
                        )}
                        <Switch
                          size="small"
                          checked={secState.enabled}
                          disabled={!canEdit}
                          onChange={(e) => handleToggleSection(secId, e.target.checked)}
                        />
                      </Stack>
                    </Stack>

                    <Collapse in={isExpanded}>
                      <Divider />
                      <Stack spacing={1} sx={{ px: 2, py: 1.5 }}>
                        {meta.fields.map((field) => {
                          const checked = Boolean(
                            (secState as Record<string, unknown>)[field.key]
                          );
                          return (
                            <FormControlLabel
                              key={field.key}
                              control={
                                <Switch
                                  size="small"
                                  checked={checked}
                                  disabled={!canEdit || !secState.enabled}
                                  onChange={(e) =>
                                    handleUpdateSectionField(secId, field.key, e.target.checked)
                                  }
                                />
                              }
                              label={<Typography variant="body2">{field.label}</Typography>}
                            />
                          );
                        })}

                        {secId === 'footer' && (
                          <Stack spacing={1.5} sx={{ pt: 0.5 }}>
                            <TextField
                              fullWidth
                              multiline
                              rows={2}
                              label="Mensagem personalizada do rodapé"
                              placeholder="Ex.: Obrigado pela preferência! Volte sempre."
                              value={currentProfile.sections.footer.customMessage}
                              disabled={!canEdit || !secState.enabled}
                              onChange={(e) =>
                                handleUpdateSectionField('footer', 'customMessage', e.target.value)
                              }
                            />
                            {currentProfile.sections.footer.showWhatsappPromo && (
                              <TextField
                                fullWidth
                                label="Texto de divulgação WhatsApp / Cardápio"
                                value={currentProfile.sections.footer.whatsappPromoText}
                                disabled={!canEdit || !secState.enabled}
                                onChange={(e) =>
                                  handleUpdateSectionField(
                                    'footer',
                                    'whatsappPromoText',
                                    e.target.value
                                  )
                                }
                              />
                            )}
                          </Stack>
                        )}

                        {secId === 'qr' && (
                          <TextField
                            select
                            fullWidth
                            label="Destino do QR Code"
                            value={currentProfile.sections.qr.qrMode}
                            disabled={!canEdit || !secState.enabled}
                            onChange={(e) =>
                              handleUpdateSectionField('qr', 'qrMode', e.target.value)
                            }
                          >
                            <MenuItem value="tracking">
                              Link de acompanhamento do pedido (cliente)
                            </MenuItem>
                            <MenuItem value="maps">
                              Rota no Google Maps (motoboy / entrega)
                            </MenuItem>
                          </TextField>
                        )}
                      </Stack>
                    </Collapse>
                  </Box>
                );
              })}
            </Stack>

            <Stack direction="row" justifyContent="flex-end" spacing={1.5} flexWrap="wrap">
              <Button
                variant="outlined"
                color="inherit"
                startIcon={<Iconify icon="solar:printer-minimalistic-bold" />}
                onClick={printerSearch.onTrue}
              >
                {t('orderTicket.config.configurePrinter', { defaultValue: 'Configurar Impressora' })}
              </Button>
              {canEdit && (
                <LoadingButton
                  variant="contained"
                  loading={saving}
                  startIcon={<Iconify icon="solar:diskette-bold" />}
                  onClick={handleSave}
                >
                  {t('orderTicket.config.save', { defaultValue: 'Salvar Notinha' })}
                </LoadingButton>
              )}
            </Stack>
          </Stack>

          {/* Right Column: Live Preview */}
          <Stack
            spacing={1.5}
            sx={{
              position: { lg: 'sticky' },
              top: { lg: 88 },
              p: 2,
              borderRadius: 2,
              bgcolor: 'background.neutral',
              border: (theme) => `1px solid ${theme.vars.palette.divider}`,
            }}
          >
            <Stack direction="row" alignItems="center" justifyContent="space-between">
              <Typography variant="subtitle2">
                {t('orderTicket.preview.title', { defaultValue: 'Prévia da notinha' })} (
                {config.paperWidth})
              </Typography>
              <Button
                size="small"
                variant="soft"
                color="inherit"
                startIcon={<Iconify icon="solar:printer-minimalistic-bold" width={16} />}
                onClick={handlePrintTest}
              >
                {t('orderTicket.preview.printTest', { defaultValue: 'Testar' })}
              </Button>
            </Stack>

            <Tabs
              value={previewScenario}
              onChange={(_, val: PreviewScenario) => setPreviewScenario(val)}
              variant="fullWidth"
              sx={{
                minHeight: 34,
                bgcolor: 'background.paper',
                borderRadius: 1,
                p: 0.25,
                '& .MuiTab-root': { minHeight: 30, py: 0.5, fontSize: 12 },
              }}
            >
              <Tab value="delivery" label="Entrega" />
              <Tab value="pickup" label="Retirada" />
              <Tab value="table" label="Mesa" />
            </Tabs>

            <Box
              id="order-ticket-preview-print-area"
              sx={{
                maxHeight: 620,
                overflowY: 'auto',
                py: 1,
              }}
            >
              <OrderTicketRenderer
                order={SAMPLE_TICKET_ORDERS[previewScenario]}
                enterprise={enterprise}
                config={config}
                profile={activeProfile}
              />
            </Box>

            <Typography variant="caption" color="text.secondary" textAlign="center">
              {t('orderTicket.preview.hint', {
                defaultValue: 'Pedido de exemplo em papel térmico. Alterações refletem ao vivo.',
              })}
            </Typography>
          </Stack>
        </Box>
      </Collapse>

      <PrinterSearchDialog
        open={printerSearch.value}
        onClose={printerSearch.onFalse}
        onSelected={() => printerSearch.onFalse()}
      />
    </Card>
  );
}
