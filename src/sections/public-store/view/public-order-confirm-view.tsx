import type { PublicOrderTracking } from 'src/api/firestore/online-orders';
import type { CustomerLoyaltyCardResponse } from 'src/api/firestore/loyalty';

import { QRCodeSVG } from 'qrcode.react';
import { useState, useEffect, useCallback } from 'react';
import { useParams, useLocation, Link as RouterLink } from 'react-router-dom';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Avatar from '@mui/material/Avatar';
import Divider from '@mui/material/Divider';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import CircularProgress from '@mui/material/CircularProgress';

import { paths } from 'src/routes/paths';

import { fCurrency } from 'src/utils/format-number';
import { buildPixBrCode } from 'src/utils/pix-brcode';

import { varAlpha } from 'src/theme/styles';
import { getCustomerLoyaltyCardCf } from 'src/api/firestore/loyalty';
import { getPublicOrderStatusCf } from 'src/api/firestore/online-orders';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

import { OrderProgressSkeleton } from '../public-store-skeletons';
import { PublicWalletPassButtons } from '../public-wallet-pass-buttons';
import { getVerifiedPublicCustomer } from '../public-customer-phone-auth';
import { getFulfillmentLabel, OrderProgressStepper } from '../order-progress-stepper';

// ----------------------------------------------------------------------

export function PublicOrderConfirmView() {
  const { slug = '', orderId = '' } = useParams();
  const location = useLocation();
  const state = (location.state || {}) as {
    code?: string;
    whatsapp?: string;
    googleReviewUrl?: string;
  };

  const [order, setOrder] = useState<PublicOrderTracking | null>(null);
  const [loading, setLoading] = useState(Boolean(orderId));
  const [refreshing, setRefreshing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pixCopied, setPixCopied] = useState(false);
  const [loyaltyData, setLoyaltyData] = useState<CustomerLoyaltyCardResponse | null>(null);

  const fetchOrder = useCallback(
    async (silent = false) => {
      if (!slug || !orderId) return;
      if (!silent) setRefreshing(true);
      try {
        const res = await getPublicOrderStatusCf(slug, orderId);
        if (res.order) setOrder(res.order);
      } catch {
        // fallback gracefully to location.state
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [slug, orderId]
  );

  useEffect(() => {
    fetchOrder(true);
    const interval = setInterval(() => {
      fetchOrder(true);
    }, 15000);
    return () => clearInterval(interval);
  }, [fetchOrder]);

  useEffect(() => {
    if (!slug) return undefined;
    const verified = getVerifiedPublicCustomer(slug);
    if (!verified) return undefined;

    let active = true;
    getCustomerLoyaltyCardCf(slug)
      .then((res) => {
        if (active) setLoyaltyData(res);
      })
      .catch(() => {
        // ignore when unauthenticated or offline
      });

    return () => {
      active = false;
    };
  }, [slug]);

  const code = order?.code || state.code || '';
  const whatsapp = (order?.whatsapp || state.whatsapp || '').replace(/\D/g, '');
  const googleReviewUrl = order?.googleReviewUrl || state.googleReviewUrl || '';
  const currentStatus = order?.fulfillmentStatus || 'pending';
  const deliveryType = order?.deliveryType || 'delivery';
  const statusBadge = getFulfillmentLabel(currentStatus, deliveryType);

  const handleCopyCode = () => {
    if (!code) return;
    navigator.clipboard.writeText(code);
    setCopied(true);
    toast.success('Código do pedido copiado!');
    setTimeout(() => setCopied(false), 2500);
  };

  const isOnlinePix = order?.paymentChannel === 'online' || order?.paymentMethod === 'pix';
  const isAwaitingPix =
    isOnlinePix &&
    order?.paymentStatus === 'awaiting_confirmation' &&
    currentStatus !== 'rejected' &&
    currentStatus !== 'cancelled';

  const pixBrCode =
    isAwaitingPix && order?.pixKey
      ? buildPixBrCode({
          pixKey: order.pixKey,
          merchantName: order.pixMerchantName || order.storeName || 'LOJA',
          merchantCity: order.pixMerchantCity || 'BRASIL',
          amount: order.total,
          txid: order.code,
        })
      : '';

  const handleCopyPix = () => {
    const textToCopy = pixBrCode || order?.pixKey || '';
    if (!textToCopy) return;
    navigator.clipboard.writeText(textToCopy);
    setPixCopied(true);
    toast.success('Código PIX copiado! Cole no app do seu banco.');
    setTimeout(() => setPixCopied(false), 3000);
  };

  const whatsappMessage = encodeURIComponent(
    `Olá! Gostaria de acompanhar o pedido *${code}* feito pelo cardápio online.`
  );

  const whatsappPixMessage = encodeURIComponent(
    `Olá! Segue o comprovante do PIX do pedido *${code}* (${fCurrency(order?.total || 0)}).`
  );

  return (
    <Box
      sx={{
        minHeight: '100vh',
        bgcolor: 'background.default',
        py: { xs: 4, sm: 6 },
        px: 2,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Card
        sx={{
          p: { xs: 3, sm: 4 },
          maxWidth: 580,
          width: '100%',
          textAlign: 'center',
          borderRadius: 2.5,
          boxShadow: (theme) => theme.customShadows.z16,
          border: (theme) => `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.12)}`,
        }}
      >
        {/* Ícone de Status */}
        <Avatar
          sx={{
            width: 72,
            height: 72,
            bgcolor: (theme) =>
              varAlpha(
                currentStatus === 'rejected' || currentStatus === 'cancelled'
                  ? theme.vars.palette.error.mainChannel
                  : theme.vars.palette.success.mainChannel,
                0.12
              ),
            color:
              currentStatus === 'rejected' || currentStatus === 'cancelled'
                ? 'error.main'
                : 'success.main',
            mx: 'auto',
            mb: 2,
          }}
        >
          <Iconify
            icon={
              currentStatus === 'rejected' || currentStatus === 'cancelled'
                ? 'solar:close-circle-bold'
                : 'solar:check-circle-bold'
            }
            width={44}
          />
        </Avatar>

        <Label variant="soft" color={statusBadge.color} sx={{ mb: 1.5, py: 0.5, px: 1.5 }}>
          {statusBadge.label}
        </Label>

        <Typography variant="h4" sx={{ mb: 0.75, fontWeight: 700 }}>
          {currentStatus === 'delivered'
            ? 'Pedido Finalizado!'
            : currentStatus === 'rejected'
              ? 'Pedido Recusado'
              : 'Pedido Recebido!'}
        </Typography>

        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          {currentStatus === 'pending'
            ? 'O estabelecimento já foi notificado e está analisando o seu pedido.'
            : currentStatus === 'delivered'
              ? 'Obrigado pela preferência! Esperamos vê-lo novamente em breve.'
              : 'Acompanhe o progresso do seu pedido abaixo em tempo real.'}
        </Typography>

        {/* Barra de Progresso do Pedido (com Skeleton no carregamento inicial) */}
        {loading ? (
          <Box sx={{ mb: 3 }}>
            <OrderProgressSkeleton />
          </Box>
        ) : (
          <Box sx={{ mb: 3 }}>
            <OrderProgressStepper
              status={currentStatus}
              deliveryType={deliveryType}
              rejectedReason={order?.rejectedReason}
            />
          </Box>
        )}

        {/* Bloco PIX Online — QR Code + Copia e Cola + Confirmação pela loja */}
        {isAwaitingPix && (
          <Box
            sx={{
              p: 2.5,
              mb: 3,
              borderRadius: 2,
              bgcolor: (theme) => varAlpha(theme.vars.palette.warning.mainChannel, 0.08),
              border: (theme) =>
                `1.5px solid ${varAlpha(theme.vars.palette.warning.mainChannel, 0.36)}`,
            }}
          >
            <Stack spacing={1.5} alignItems="center">
              <Label variant="filled" color="warning">
                PIX Online · Aguardando confirmação da loja
              </Label>

              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                Pague {fCurrency(order?.total || 0)} via PIX para agilizar seu pedido
              </Typography>

              {pixBrCode ? (
                <>
                  <Box
                    sx={{
                      p: 1.5,
                      borderRadius: 1.5,
                      bgcolor: 'common.white',
                      boxShadow: (theme) => theme.customShadows.z4,
                    }}
                  >
                    <QRCodeSVG value={pixBrCode} size={184} includeMargin={false} />
                  </Box>

                  <Button
                    fullWidth
                    variant="contained"
                    color="primary"
                    onClick={handleCopyPix}
                    startIcon={
                      <Iconify
                        icon={pixCopied ? 'solar:check-read-bold' : 'solar:copy-bold'}
                        width={20}
                      />
                    }
                  >
                    {pixCopied ? 'Código PIX Copiado!' : 'Copiar código PIX (Copia e Cola)'}
                  </Button>
                </>
              ) : (
                <Alert severity="info" sx={{ width: '100%', textAlign: 'left' }}>
                  A loja ainda não configurou a chave PIX automática. Entre em contato pelo WhatsApp
                  para receber a chave PIX.
                </Alert>
              )}

              {whatsapp && (
                <Button
                  fullWidth
                  variant="soft"
                  color="success"
                  component="a"
                  href={`https://wa.me/55${whatsapp}?text=${whatsappPixMessage}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  startIcon={<Iconify icon="ic:baseline-whatsapp" width={20} />}
                >
                  Enviar comprovante no WhatsApp
                </Button>
              )}
            </Stack>
          </Box>
        )}

        {isOnlinePix && order?.paymentStatus === 'confirmed' && (
          <Alert severity="success" sx={{ mb: 2.5, textAlign: 'left', borderRadius: 1.5 }}>
            <strong>PIX Online confirmado pela loja!</strong> Seu pedido está em andamento.
          </Alert>
        )}

        {/* Caixa com o Código do Pedido e botão Atualizar */}
        {code && (
          <Box
            sx={{
              p: 2,
              mb: 2.5,
              borderRadius: 1.5,
              bgcolor: 'background.neutral',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              border: (theme) => `1px dashed ${theme.vars.palette.divider}`,
            }}
          >
            <Box sx={{ textAlign: 'left' }}>
              <Typography variant="caption" color="text.secondary">
                Código do seu pedido:
              </Typography>
              <Typography variant="subtitle1" color="primary.main" sx={{ fontWeight: 800 }}>
                {code}
              </Typography>
            </Box>

            <Stack direction="row" spacing={0.5}>
              <IconButton
                color="inherit"
                onClick={() => fetchOrder(false)}
                disabled={refreshing}
                title="Atualizar status"
              >
                {refreshing ? (
                  <CircularProgress size={18} />
                ) : (
                  <Iconify icon="solar:refresh-bold" width={20} />
                )}
              </IconButton>
              <IconButton color="primary" onClick={handleCopyCode} title="Copiar código">
                <Iconify icon={copied ? 'solar:check-read-bold' : 'solar:copy-bold'} width={22} />
              </IconButton>
            </Stack>
          </Box>
        )}

        {/* Resumo dos itens se carregado */}
        {order && order.items.length > 0 && (
          <Box sx={{ textAlign: 'left', mb: 3 }}>
            <Divider sx={{ mb: 2, borderStyle: 'dashed' }} />
            <Stack spacing={0.75} sx={{ mb: 1.5 }}>
              {order.items.map((item, idx) => (
                <Stack
                  key={`${item.productId}-${idx}`}
                  direction="row"
                  justifyContent="space-between"
                  sx={{ typography: 'body2' }}
                >
                  <Box sx={{ color: 'text.secondary' }}>
                    <strong>{item.qty}x</strong> {item.productName}
                  </Box>
                  <Box sx={{ fontWeight: 600 }}>{fCurrency(item.lineTotal)}</Box>
                </Stack>
              ))}
            </Stack>
            <Stack
              direction="row"
              justifyContent="space-between"
              sx={{ typography: 'subtitle1', fontWeight: 800, pt: 1 }}
            >
              <span>Total</span>
              <Box component="span" sx={{ color: 'primary.main' }}>
                {fCurrency(order.total)}
              </Box>
            </Stack>
          </Box>
        )}

        {/* Convite compacto para salvar Cartão Fidelidade na Carteira */}
        {loyaltyData?.loyaltyConfig?.enabled &&
          loyaltyData.loyaltyConfig.walletPassEnabled !== false &&
          (loyaltyData.walletStatus?.appleEnabled || loyaltyData.walletStatus?.googleEnabled) && (
            <Box
              sx={{
                p: 2,
                mb: 2.5,
                textAlign: 'left',
                borderRadius: 2,
                background: (theme) =>
                  `linear-gradient(135deg, ${varAlpha(theme.vars.palette.primary.mainChannel, 0.1)} 0%, ${varAlpha(theme.vars.palette.warning.mainChannel, 0.08)} 100%)`,
                border: (theme) =>
                  `1px solid ${varAlpha(theme.vars.palette.primary.mainChannel, 0.22)}`,
              }}
            >
              <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 1 }}>
                <Iconify
                  icon="solar:cup-star-bold-duotone"
                  width={24}
                  sx={{ color: 'warning.main', flexShrink: 0 }}
                />
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                    Salve seu Cartão Fidelidade na carteira
                  </Typography>
                  <Typography variant="caption" color="text.secondary" display="block">
                    Acompanhe seus selos ({loyaltyData.card?.stampsCount ?? 0}/
                    {loyaltyData.loyaltyConfig.stampsGoal}) e receba alertas de prêmios no celular.
                  </Typography>
                </Box>
              </Stack>

              <PublicWalletPassButtons
                slug={slug}
                storeName={order?.storeName}
                walletStatus={loyaltyData.walletStatus}
                compact
              />
            </Box>
          )}

        {/* Ações: WhatsApp + Meus Pedidos + Voltar ao Cardápio */}
        <Stack spacing={1.5}>
          {whatsapp && (
            <Button
              fullWidth
              size="large"
              variant="contained"
              color="success"
              href={`https://wa.me/${whatsapp}?text=${whatsappMessage}`}
              target="_blank"
              rel="noopener noreferrer"
              startIcon={<Iconify icon="ic:baseline-whatsapp" />}
              sx={{ py: 1.5, borderRadius: 1.5, fontWeight: 700 }}
            >
              Acompanhar no WhatsApp
            </Button>
          )}

          {googleReviewUrl && (
            <Button
              fullWidth
              size="large"
              variant="soft"
              color="warning"
              href={googleReviewUrl}
              target="_blank"
              rel="noopener noreferrer"
              startIcon={<Iconify icon="solar:star-bold" />}
              sx={{ py: 1.4, borderRadius: 1.5, fontWeight: 700 }}
            >
              Avaliar a loja no Google
            </Button>
          )}

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <Button
              component={RouterLink}
              to={paths.publicStore.orders(slug)}
              variant="soft"
              color="primary"
              size="large"
              fullWidth
              startIcon={<Iconify icon="solar:clipboard-list-bold" />}
              sx={{ py: 1.25, borderRadius: 1.5, fontWeight: 700 }}
            >
              Meus Pedidos
            </Button>

            <Button
              component={RouterLink}
              to={paths.publicStore.root(slug)}
              variant="outlined"
              size="large"
              fullWidth
              sx={{ py: 1.25, borderRadius: 1.5 }}
            >
              Voltar ao Cardápio
            </Button>
          </Stack>
        </Stack>
      </Card>
    </Box>
  );
}
