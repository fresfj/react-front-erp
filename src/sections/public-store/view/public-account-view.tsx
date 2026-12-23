import type { LoyaltyCard } from 'src/api/firestore/loyalty';
import type { PublicOrderTracking, OnlineStoreLoyaltyConfig } from 'src/api/firestore/online-orders';

import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Skeleton from '@mui/material/Skeleton';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import InputAdornment from '@mui/material/InputAdornment';
import LinearProgress from '@mui/material/LinearProgress';
import CircularProgress from '@mui/material/CircularProgress';

import { paths } from 'src/routes/paths';

import { useCepLookup } from 'src/hooks/use-cep-lookup';

import { fCurrency } from 'src/utils/format-number';
import {
  formatCep,
  digitsOnly,
  formatPhoneBr,
  isCompletePhoneBr,
} from 'src/utils/br-docs';

import { varAlpha } from 'src/theme/styles';
import { getCustomerLoyaltyCardCf } from 'src/api/firestore/loyalty';
import { listPublicOrdersByPhoneCf } from 'src/api/firestore/online-orders';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

import { PUBLIC_STORE_MAX_WIDTH } from '../public-store-helpers';
import { usePublicStorefront } from '../public-storefront-context';
import { PublicPhoneVerifyDialog } from '../public-phone-verify-dialog';
import { PublicWalletPassButtons } from '../public-wallet-pass-buttons';
import {
  formatSavedAddressLine,
  loadPublicCustomerProfile,
  savePublicCustomerProfile,
} from '../public-customer-profile';
import {
  signOutPublicCustomer,
  getVerifiedPublicCustomer,
  saveVerifiedPublicCustomer,
} from '../public-customer-phone-auth';

import type { VerifiedPublicCustomer } from '../public-customer-phone-auth';
import type { SavedCustomerAddress, PublicCustomerProfile } from '../public-customer-profile';

// ----------------------------------------------------------------------

function formatLoyaltyRewardSummary(loyalty: OnlineStoreLoyaltyConfig): string {
  if (loyalty.rewardDescription?.trim()) {
    return loyalty.rewardDescription.trim();
  }
  if (loyalty.rewardType === 'free_product') {
    return '1 produto ou brinde grátis';
  }
  if (loyalty.rewardType === 'discount_percent' && Number(loyalty.rewardValue || 0) > 0) {
    return `${Number(loyalty.rewardValue)}% de desconto no próximo pedido`;
  }
  if (loyalty.rewardType === 'discount_fixed' && Number(loyalty.rewardValue || 0) > 0) {
    return `${fCurrency(Number(loyalty.rewardValue))} de desconto no próximo pedido`;
  }
  return 'desconto ou produto grátis';
}

function readLegacyAddress(slug: string): string {
  try {
    return window.localStorage.getItem(`onlineStore:customerAddress:${slug}`) || '';
  } catch {
    return '';
  }
}

export function PublicAccountView() {
  const { slug = '' } = useParams();
  const navigate = useNavigate();

  const { store, loading: storeLoading } = usePublicStorefront(slug);

  const [customer, setCustomer] = useState<VerifiedPublicCustomer | null>(() =>
    slug ? getVerifiedPublicCustomer(slug) : null
  );

  // Fluxo de login por telefone caso o cliente acesse /p/:slug/conta deslogado
  const [loginPhone, setLoginPhone] = useState('');
  const [loginName, setLoginName] = useState('');
  const [verifyDialogOpen, setVerifyDialogOpen] = useState(false);

  const [ordersLoading, setOrdersLoading] = useState(false);
  const [loyaltyLoading, setLoyaltyLoading] = useState(false);
  const [loyaltyCard, setLoyaltyCard] = useState<LoyaltyCard | null>(null);
  const [walletStatus, setWalletStatus] = useState<{
    appleEnabled?: boolean;
    googleEnabled?: boolean;
  }>({});
  const [orders, setOrders] = useState<PublicOrderTracking[]>([]);
  const [profile, setProfile] = useState<PublicCustomerProfile | null>(null);
  const [legacyAddress, setLegacyAddress] = useState('');

  // Edição inline de nome e endereços (sem modal/drawer apertado)
  const [editName, setEditName] = useState('');
  const [editingName, setEditingName] = useState(false);
  const [addresses, setAddresses] = useState<SavedCustomerAddress[]>([]);
  const [addingAddress, setAddingAddress] = useState(false);
  const [addrLabel, setAddrLabel] = useState('Casa');
  const [addrCep, setAddrCep] = useState('');
  const [addrStreet, setAddrStreet] = useState('');
  const [addrNumber, setAddrNumber] = useState('');
  const [addrComplement, setAddrComplement] = useState('');
  const [addrNeighborhood, setAddrNeighborhood] = useState('');
  const [addrCity, setAddrCity] = useState('');
  const [addrState, setAddrState] = useState('');

  const { loading: cepLoading, handleBlur: handleCepBlur } = useCepLookup({
    cep: addrCep,
    onSuccess: (fields) => {
      if (fields.address) setAddrStreet(fields.address);
      if (fields.neighborhood) setAddrNeighborhood(fields.neighborhood);
      if (fields.city) setAddrCity(fields.city);
      if (fields.state) setAddrState(fields.state);
    },
    onError: () => {
      toast.error('CEP não encontrado. Preencha manualmente.');
    },
  });

  useEffect(() => {
    setCustomer(slug ? getVerifiedPublicCustomer(slug) : null);
  }, [slug]);

  const loadAccountData = useCallback(async () => {
    if (!customer || !slug) return;
    setOrdersLoading(true);
    const loadedProfile = loadPublicCustomerProfile(slug, customer.phoneDigits);
    setProfile(loadedProfile);
    setAddresses(loadedProfile?.addresses ?? []);
    setLegacyAddress(readLegacyAddress(slug));

    const loyaltyPromise =
      store?.loyalty?.enabled === true
        ? (async () => {
            setLoyaltyLoading(true);
            try {
              const cardRes = await getCustomerLoyaltyCardCf(slug);
              setLoyaltyCard(cardRes.card ?? null);
              setWalletStatus(cardRes.walletStatus ?? {});
            } catch {
              setLoyaltyCard(null);
              setWalletStatus({});
            } finally {
              setLoyaltyLoading(false);
            }
          })()
        : Promise.resolve();

    try {
      const firstName =
        customer.firstName || customer.fullName?.split(/\s+/)[0] || undefined;
      const [res] = await Promise.all([
        listPublicOrdersByPhoneCf(slug, customer.phoneFormatted, firstName),
        loyaltyPromise,
      ]);
      setOrders(res.orders || []);
    } catch {
      setOrders([]);
    } finally {
      setOrdersLoading(false);
    }
  }, [customer, slug, store?.loyalty?.enabled]);

  useEffect(() => {
    if (customer) {
      loadAccountData();
    }
  }, [customer, loadAccountData]);

  const loyalty = store?.loyalty;
  const storeName = store?.storeName || 'Loja';
  const loyaltyEnabled = loyalty?.enabled === true;
  const stampsGoal = Math.min(20, Math.max(2, Math.round(Number(loyalty?.stampsGoal) || 10)));
  const reaisPerPoint = Math.max(1, Number(loyalty?.reaisPerPoint) || 10);
  const minOrderForLoyalty = Math.max(0, Number(loyalty?.minOrderValue) || 0);

  const validOrders = orders.filter(
    (o) => o.fulfillmentStatus !== 'rejected' && o.fulfillmentStatus !== 'cancelled'
  );
  const eligibleOrders =
    minOrderForLoyalty > 0
      ? validOrders.filter((o) => Number(o.total || 0) >= minOrderForLoyalty)
      : validOrders;
  const totalEligibleSpent = eligibleOrders.reduce((acc, o) => acc + Number(o.total || 0), 0);
  const stampsInCycle = loyaltyCard
    ? Math.min(stampsGoal, Math.max(0, loyaltyCard.stampsCount))
    : eligibleOrders.length % stampsGoal;
  const completedCycles = loyaltyCard
    ? Math.max(0, loyaltyCard.completedCycles)
    : Math.floor(eligibleOrders.length / stampsGoal);
  const loyaltyPoints = loyaltyCard
    ? Math.max(0, loyaltyCard.pointsBalance)
    : Math.floor(totalEligibleSpent / reaisPerPoint);
  const rewardsAvailable = loyaltyCard ? Math.max(0, loyaltyCard.rewardsAvailable) : 0;
  const eligibleOrdersCount = loyaltyCard
    ? Math.max(0, loyaltyCard.totalOrdersCount)
    : eligibleOrders.length;
  const progressPercent = Math.min(100, Math.round((stampsInCycle / stampsGoal) * 100));
  const remainingForReward = Math.max(1, stampsGoal - stampsInCycle);
  const rewardSummary = loyalty ? formatLoyaltyRewardSummary(loyalty) : 'desconto ou produto grátis';

  const displayName =
    profile?.fullName ||
    customer?.fullName ||
    customer?.firstName ||
    validOrders[0]?.customerName ||
    'Cliente verificado';

  const fallbackOrderAddress =
    legacyAddress || validOrders.find((o) => Boolean(o.customerAddress))?.customerAddress || '';

  const persistProfile = (nextFullName: string, nextAddresses: SavedCustomerAddress[]) => {
    if (!customer) return;
    const saved = savePublicCustomerProfile(slug, customer.phoneDigits, {
      fullName: nextFullName,
      addresses: nextAddresses,
    });
    setProfile(saved);
    setAddresses(saved.addresses);

    const updatedCustomer: VerifiedPublicCustomer = {
      ...customer,
      fullName: nextFullName,
      firstName: nextFullName.split(/\s+/)[0] || customer.firstName,
    };
    saveVerifiedPublicCustomer(slug, updatedCustomer);
    setCustomer(updatedCustomer);
  };

  const handleStartEditName = () => {
    setEditName(displayName === 'Cliente verificado' ? '' : displayName);
    setEditingName(true);
  };

  const handleSaveName = () => {
    const trimmed = editName.trim();
    if (!trimmed) {
      toast.error('Informe seu nome completo.');
      return;
    }
    persistProfile(trimmed, addresses);
    setEditingName(false);
    toast.success('Nome atualizado com sucesso!');
  };

  const handleSetDefaultAddress = (addrId: string) => {
    const next = addresses.map((a) => ({ ...a, isDefault: a.id === addrId }));
    persistProfile(displayName === 'Cliente verificado' ? '' : displayName, next);
    toast.success('Endereço padrão atualizado!');
  };

  const handleDeleteAddress = (addrId: string) => {
    const next = addresses.filter((a) => a.id !== addrId);
    if (next.length > 0 && !next.some((a) => a.isDefault)) {
      next[0] = { ...next[0], isDefault: true };
    }
    persistProfile(displayName === 'Cliente verificado' ? '' : displayName, next);
    toast.success('Endereço removido.');
  };

  const handleAddNewAddress = () => {
    if (!addrStreet.trim() || !addrNumber.trim() || !addrNeighborhood.trim()) {
      toast.error('Preencha rua, número e bairro para adicionar o endereço.');
      return;
    }
    const newAddr: SavedCustomerAddress = {
      id: `addr-${Date.now()}`,
      label: addrLabel.trim() || 'Endereço',
      cep: digitsOnly(addrCep),
      street: addrStreet.trim(),
      number: addrNumber.trim(),
      complement: addrComplement.trim() || undefined,
      neighborhood: addrNeighborhood.trim(),
      city: addrCity.trim(),
      state: addrState.trim().toUpperCase(),
      isDefault: true,
    };
    const next = [newAddr, ...addresses.map((a) => ({ ...a, isDefault: false }))];
    persistProfile(displayName === 'Cliente verificado' ? '' : displayName, next);
    setAddingAddress(false);
    setAddrLabel('Casa');
    setAddrCep('');
    setAddrStreet('');
    setAddrNumber('');
    setAddrComplement('');
    setAddrNeighborhood('');
    setAddrCity('');
    setAddrState('');
    toast.success('Novo endereço salvo como padrão!');
  };

  const handleSignOut = async () => {
    await signOutPublicCustomer(slug);
    setCustomer(null);
    setOrders([]);
    setLoyaltyCard(null);
    toast.success('Você saiu da sua conta.');
    navigate(paths.publicStore.root(slug));
  };

  const handleStartPhoneLogin = () => {
    if (!isCompletePhoneBr(loginPhone)) {
      toast.error('Informe um celular válido com DDD.');
      return;
    }
    setVerifyDialogOpen(true);
  };

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', pb: 8 }}>
      {/* Barra superior fixa igual ao Checkout / Meus Pedidos */}
      <Box
        sx={{
          position: 'sticky',
          top: 0,
          zIndex: 20,
          bgcolor: 'background.paper',
          borderBottom: (theme) => `1px solid ${theme.vars.palette.divider}`,
        }}
      >
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{
            maxWidth: PUBLIC_STORE_MAX_WIDTH,
            mx: 'auto',
            px: { xs: 2, sm: 3 },
            py: 1.75,
          }}
        >
          <Button
            color="inherit"
            startIcon={<Iconify icon="eva:arrow-back-fill" />}
            onClick={() => navigate(paths.publicStore.root(slug))}
            sx={{ fontWeight: 700 }}
          >
            Voltar ao cardápio
          </Button>

          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
            Minha Conta
          </Typography>
        </Stack>
      </Box>

      {/* Conteúdo principal */}
      <Box sx={{ maxWidth: PUBLIC_STORE_MAX_WIDTH, mx: 'auto', px: { xs: 2, sm: 3 }, pt: 3 }}>
        {storeLoading && !store ? (
          <Stack spacing={2.5}>
            <Skeleton animation="wave" variant="rounded" height={116} sx={{ borderRadius: 2 }} />
            <Box
              display="grid"
              gridTemplateColumns={{ xs: '1fr', md: '1fr 1fr' }}
              gap={2.5}
            >
              <Skeleton animation="wave" variant="rounded" height={300} sx={{ borderRadius: 2 }} />
              <Skeleton animation="wave" variant="rounded" height={300} sx={{ borderRadius: 2 }} />
            </Box>
          </Stack>
        ) : !customer ? (
          <Card sx={{ p: { xs: 2.5, sm: 4 }, maxWidth: 480, mx: 'auto', borderRadius: 2 }}>
            <Stack spacing={2.5} alignItems="center" textAlign="center">
              <Avatar
                sx={{
                  width: 60,
                  height: 60,
                  bgcolor: (theme) => varAlpha(theme.vars.palette.primary.mainChannel, 0.14),
                  color: 'primary.main',
                }}
              >
                <Iconify icon="solar:user-id-bold-duotone" width={32} />
              </Avatar>

              <Box>
                <Typography variant="h6" sx={{ fontWeight: 800, mb: 0.5 }}>
                  Acesse sua conta na {storeName}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Verifique seu celular para acompanhar seu cartão fidelidade, salvar na Apple ou
                  Google Wallet, gerenciar endereços e ver seus pedidos.
                </Typography>
              </Box>

              <Stack spacing={1.5} sx={{ width: '100%' }}>
                <TextField
                  fullWidth
                  label="Seu celular (WhatsApp)"
                  placeholder="(00) 00000-0000"
                  value={loginPhone}
                  onChange={(e) => setLoginPhone(formatPhoneBr(e.target.value))}
                />
                <TextField
                  fullWidth
                  label="Seu nome (opcional)"
                  placeholder="Ex.: Francisco"
                  value={loginName}
                  onChange={(e) => setLoginName(e.target.value)}
                />
                <Button
                  fullWidth
                  size="large"
                  variant="contained"
                  startIcon={<Iconify icon="solar:shield-check-bold" />}
                  onClick={handleStartPhoneLogin}
                >
                  Verificar celular e entrar
                </Button>
              </Stack>
            </Stack>
          </Card>
        ) : (
          <Stack spacing={3}>
            {/* 1. Cartão Hero do Perfil + Ações Rápidas */}
            <Card
              sx={{
                p: { xs: 2.5, sm: 3 },
                borderRadius: 2,
                border: (theme) =>
                  `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.16)}`,
              }}
            >
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                alignItems={{ xs: 'flex-start', sm: 'center' }}
                justifyContent="space-between"
                spacing={2.5}
              >
                <Stack direction="row" spacing={2} alignItems="center" sx={{ minWidth: 0 }}>
                  <Avatar
                    sx={{
                      width: 64,
                      height: 64,
                      fontSize: 24,
                      fontWeight: 800,
                      bgcolor: 'primary.main',
                      color: 'common.white',
                    }}
                  >
                    {displayName.charAt(0).toUpperCase()}
                  </Avatar>

                  <Box sx={{ minWidth: 0 }}>
                    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                      <Typography variant="h6" noWrap sx={{ fontWeight: 800 }}>
                        {displayName}
                      </Typography>
                      <Label
                        variant="soft"
                        color="success"
                        startIcon={<Iconify icon="solar:verified-check-bold" width={14} />}
                      >
                        Celular verificado
                      </Label>
                    </Stack>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                      {customer.phoneFormatted} • {storeName}
                    </Typography>
                  </Box>
                </Stack>

                <Stack direction="row" spacing={1.25} flexWrap="wrap" useFlexGap>
                  <Button
                    variant="soft"
                    color="primary"
                    startIcon={<Iconify icon="solar:bag-check-bold-duotone" />}
                    onClick={() => navigate(paths.publicStore.orders(slug))}
                  >
                    Meus Pedidos ({orders.length})
                  </Button>
                  <Button
                    variant="outlined"
                    color="error"
                    startIcon={<Iconify icon="solar:logout-2-bold" />}
                    onClick={handleSignOut}
                  >
                    Sair da conta
                  </Button>
                </Stack>
              </Stack>
            </Card>

            {/* 2. Grade Principal: Fidelidade/Wallet + Dados Pessoais & Endereços */}
            <Box
              display="grid"
              gridTemplateColumns={{
                xs: '1fr',
                md: loyaltyEnabled ? 'minmax(0, 5fr) minmax(0, 7fr)' : '1fr',
              }}
              gap={3}
              alignItems="start"
            >
              {/* Coluna Esquerda: Programa de Fidelidade & Carteira Digital */}
              {loyaltyEnabled && (
                <Card
                  sx={{
                    p: { xs: 2.5, sm: 3 },
                    borderRadius: 2,
                    background: (theme) =>
                      `linear-gradient(135deg, ${varAlpha(theme.vars.palette.primary.mainChannel, 0.12)} 0%, ${varAlpha(theme.vars.palette.warning.mainChannel, 0.08)} 100%)`,
                    border: (theme) =>
                      `1px solid ${varAlpha(theme.vars.palette.primary.mainChannel, 0.24)}`,
                  }}
                >
                  <Stack
                    direction="row"
                    alignItems="center"
                    justifyContent="space-between"
                    sx={{ mb: 2 }}
                  >
                    <Stack direction="row" spacing={1.25} alignItems="center">
                      <Iconify
                        icon="solar:cup-star-bold-duotone"
                        width={28}
                        sx={{ color: 'warning.main' }}
                      />
                      <Box>
                        <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
                          Programa de Fidelidade
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {storeName}
                        </Typography>
                      </Box>
                    </Stack>
                    <Label variant="filled" color="warning">
                      {loyaltyPoints} pts
                    </Label>
                  </Stack>

                  {ordersLoading || loyaltyLoading ? (
                    <Stack spacing={1.25}>
                      <Skeleton animation="wave" variant="rounded" height={52} />
                      <Skeleton animation="wave" variant="text" width="75%" />
                      <Skeleton animation="wave" variant="rounded" height={42} />
                    </Stack>
                  ) : (
                    <>
                      {rewardsAvailable >= 1 && (
                        <Box
                          sx={{
                            mb: 2,
                            px: 1.75,
                            py: 1.25,
                            borderRadius: 1.5,
                            bgcolor: (theme) =>
                              varAlpha(theme.vars.palette.success.mainChannel, 0.14),
                            color: 'success.darker',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 1,
                          }}
                        >
                          <Iconify icon="solar:gift-bold" width={20} sx={{ color: 'success.main' }} />
                          <Typography variant="body2" sx={{ fontWeight: 700 }}>
                            {rewardsAvailable === 1
                              ? '1 recompensa disponível para resgate!'
                              : `${rewardsAvailable} recompensas disponíveis para resgate!`}
                          </Typography>
                        </Box>
                      )}

                      {/* Grade de selos */}
                      <Box
                        display="grid"
                        gridTemplateColumns={`repeat(${Math.min(5, stampsGoal)}, 1fr)`}
                        gap={1}
                        sx={{ my: 2 }}
                      >
                        {[...Array(stampsGoal)].map((_, idx) => {
                          const earned = idx < stampsInCycle;
                          return (
                            <Box
                              key={idx}
                              sx={{
                                height: 42,
                                borderRadius: 1.25,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                bgcolor: earned ? 'primary.main' : 'background.paper',
                                color: earned ? 'common.white' : 'text.disabled',
                                border: (theme) =>
                                  `1px dashed ${
                                    earned
                                      ? theme.vars.palette.primary.main
                                      : varAlpha(theme.vars.palette.grey['500Channel'], 0.32)
                                  }`,
                              }}
                            >
                              <Iconify
                                icon={earned ? 'solar:star-bold' : 'solar:star-linear'}
                                width={20}
                              />
                            </Box>
                          );
                        })}
                      </Box>

                      <LinearProgress
                        variant="determinate"
                        value={progressPercent}
                        color="primary"
                        sx={{ height: 8, borderRadius: 1, mb: 1.5 }}
                      />

                      <Typography variant="body2" color="text.secondary" sx={{ mb: 0.75 }}>
                        {completedCycles > 0
                          ? `Parabéns! Você já completou ${completedCycles} cartão(ões) fidelidade. `
                          : ''}
                        Faltam <strong>{remainingForReward} pedido(s)</strong> para desbloquear sua
                        próxima recompensa: <strong>{rewardSummary}</strong>.
                      </Typography>

                      {minOrderForLoyalty > 0 && (
                        <Typography variant="caption" color="text.disabled" display="block">
                          Válido para pedidos a partir de {fCurrency(minOrderForLoyalty)}.
                        </Typography>
                      )}

                      <Stack
                        direction="row"
                        justifyContent="space-between"
                        sx={{
                          mt: 2,
                          pt: 1.5,
                          borderTop: (t) => `1px dashed ${t.vars.palette.divider}`,
                        }}
                      >
                        <Typography variant="caption" color="text.secondary">
                          Pedidos contabilizados: <strong>{eligibleOrdersCount}</strong>
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          Selos no cartão: <strong>{stampsInCycle}/{stampsGoal}</strong>
                        </Typography>
                      </Stack>

                      {loyaltyCard?.cardCode && (
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          display="block"
                          sx={{ mt: 1, fontFamily: 'monospace' }}
                        >
                          Cartão: <strong>{loyaltyCard.cardCode}</strong>
                        </Typography>
                      )}

                      {loyalty?.walletPassEnabled !== false && (
                        <Box sx={{ mt: 2 }}>
                          <PublicWalletPassButtons
                            slug={slug}
                            storeName={storeName}
                            walletStatus={walletStatus}
                          />
                        </Box>
                      )}
                    </>
                  )}
                </Card>
              )}

              {/* Coluna Direita: Dados Pessoais & Meus Endereços (inline, fácil de usar) */}
              <Stack spacing={3}>
                {/* Card: Dados Pessoais */}
                <Card
                  sx={{
                    p: { xs: 2.5, sm: 3 },
                    borderRadius: 2,
                    border: (theme) =>
                      `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.16)}`,
                  }}
                >
                  <Stack
                    direction="row"
                    alignItems="center"
                    justifyContent="space-between"
                    spacing={1.5}
                    sx={{ mb: 2 }}
                  >
                    <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
                      Dados Pessoais
                    </Typography>
                    {editingName ? (
                      <IconButton
                        size="small"
                        aria-label="Fechar edição"
                        onClick={() => setEditingName(false)}
                      >
                        <Iconify icon="mingcute:close-line" />
                      </IconButton>
                    ) : (
                      <Button
                        size="small"
                        variant="soft"
                        color="primary"
                        startIcon={<Iconify icon="solar:pen-bold" width={15} />}
                        onClick={handleStartEditName}
                        sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                      >
                        Editar
                      </Button>
                    )}
                  </Stack>

                  {editingName ? (
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
                      <TextField
                        fullWidth
                        label="Nome completo"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder="Ex.: Francisco Silva"
                        autoFocus
                      />
                      <Button
                        variant="contained"
                        onClick={handleSaveName}
                        sx={{ flexShrink: 0, minHeight: { sm: 54 }, px: 3 }}
                      >
                        Salvar
                      </Button>
                    </Stack>
                  ) : (
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2.5}>
                      <Stack direction="row" spacing={1.25} alignItems="flex-start" sx={{ flex: 1 }}>
                        <Iconify
                          icon="solar:user-bold-duotone"
                          width={20}
                          sx={{ color: 'text.secondary', mt: 0.2 }}
                        />
                        <Box>
                          <Typography variant="caption" color="text.secondary" display="block">
                            Nome
                          </Typography>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {displayName}
                          </Typography>
                        </Box>
                      </Stack>

                      <Stack direction="row" spacing={1.25} alignItems="flex-start" sx={{ flex: 1 }}>
                        <Iconify
                          icon="solar:phone-calling-bold-duotone"
                          width={20}
                          sx={{ color: 'text.secondary', mt: 0.2 }}
                        />
                        <Box>
                          <Typography variant="caption" color="text.secondary" display="block">
                            WhatsApp / Celular
                          </Typography>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {customer.phoneFormatted}
                          </Typography>
                        </Box>
                      </Stack>
                    </Stack>
                  )}
                </Card>

                {/* Card: Meus Endereços */}
                <Card
                  sx={{
                    p: { xs: 2.5, sm: 3 },
                    borderRadius: 2,
                    border: (theme) =>
                      `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.16)}`,
                  }}
                >
                  <Stack
                    direction="row"
                    alignItems="flex-start"
                    justifyContent="space-between"
                    spacing={1.5}
                    sx={{ mb: 2 }}
                  >
                    <Box sx={{ minWidth: 0 }}>
                      <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
                        Meus Endereços ({addresses.length})
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        O endereço padrão é preenchido automaticamente no checkout.
                      </Typography>
                    </Box>

                    {addingAddress ? (
                      <IconButton
                        size="small"
                        aria-label="Fechar formulário de endereço"
                        onClick={() => setAddingAddress(false)}
                        sx={{ flexShrink: 0 }}
                      >
                        <Iconify icon="mingcute:close-line" />
                      </IconButton>
                    ) : (
                      <Button
                        size="small"
                        variant="soft"
                        color="primary"
                        startIcon={<Iconify icon="mingcute:add-line" width={16} />}
                        onClick={() => setAddingAddress(true)}
                        sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                      >
                        Novo
                      </Button>
                    )}
                  </Stack>

                  {addingAddress && (
                    <Stack
                      spacing={2}
                      sx={{
                        p: 2.5,
                        mb: 2.5,
                        borderRadius: 1.5,
                        bgcolor: 'background.neutral',
                      }}
                    >
                      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                        {['Casa', 'Trabalho', 'Outro'].map((presetLabel) => (
                          <Chip
                            key={presetLabel}
                            size="small"
                            label={presetLabel}
                            color={addrLabel === presetLabel ? 'primary' : 'default'}
                            variant={addrLabel === presetLabel ? 'filled' : 'outlined'}
                            onClick={() => setAddrLabel(presetLabel)}
                          />
                        ))}
                      </Stack>

                      <TextField
                        fullWidth
                        label="CEP"
                        placeholder="00000-000"
                        value={addrCep}
                        onChange={(e) => setAddrCep(formatCep(e.target.value))}
                        onBlur={handleCepBlur}
                        InputProps={{
                          endAdornment: cepLoading ? (
                            <InputAdornment position="end">
                              <CircularProgress size={18} />
                            </InputAdornment>
                          ) : null,
                        }}
                      />

                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                        <TextField
                          fullWidth
                          label="Rua / Logradouro"
                          value={addrStreet}
                          onChange={(e) => setAddrStreet(e.target.value)}
                        />
                        <TextField
                          label="Número"
                          value={addrNumber}
                          onChange={(e) => setAddrNumber(e.target.value)}
                          sx={{ width: { xs: '100%', sm: 140 } }}
                        />
                      </Stack>

                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                        <TextField
                          fullWidth
                          label="Bairro"
                          value={addrNeighborhood}
                          onChange={(e) => setAddrNeighborhood(e.target.value)}
                        />
                        <TextField
                          fullWidth
                          label="Complemento (opcional)"
                          value={addrComplement}
                          onChange={(e) => setAddrComplement(e.target.value)}
                        />
                      </Stack>

                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                        <TextField
                          fullWidth
                          label="Cidade"
                          value={addrCity}
                          onChange={(e) => setAddrCity(e.target.value)}
                        />
                        <TextField
                          label="UF"
                          value={addrState}
                          onChange={(e) => setAddrState(e.target.value.toUpperCase().slice(0, 2))}
                          sx={{ width: { xs: '100%', sm: 100 } }}
                        />
                      </Stack>

                      <Divider sx={{ borderStyle: 'dashed' }} />

                      <Stack direction="row" justifyContent="flex-end">
                        <Button variant="contained" onClick={handleAddNewAddress}>
                          Salvar como padrão
                        </Button>
                      </Stack>
                    </Stack>
                  )}

                  {addresses.length === 0 ? (
                    <Box
                      sx={{
                        p: 2,
                        borderRadius: 1.5,
                        border: (theme) => `1px dashed ${theme.vars.palette.divider}`,
                      }}
                    >
                      <Typography variant="body2" color="text.secondary">
                        {fallbackOrderAddress
                          ? `Último endereço usado: ${fallbackOrderAddress}`
                          : 'Nenhum endereço salvo ainda. Clique em "Novo endereço" para cadastrar.'}
                      </Typography>
                    </Box>
                  ) : (
                    <Stack spacing={1.25}>
                      {addresses.map((addr) => (
                        <Box
                          key={addr.id}
                          sx={{
                            p: 1.75,
                            borderRadius: 1.5,
                            border: (theme) =>
                              `1.5px solid ${
                                addr.isDefault
                                  ? theme.vars.palette.primary.main
                                  : varAlpha(theme.vars.palette.grey['500Channel'], 0.2)
                              }`,
                            bgcolor: (theme) =>
                              addr.isDefault
                                ? varAlpha(theme.vars.palette.primary.mainChannel, 0.06)
                                : 'transparent',
                          }}
                        >
                          <Stack
                            direction="row"
                            alignItems="flex-start"
                            justifyContent="space-between"
                            spacing={1.5}
                          >
                            <Box sx={{ minWidth: 0 }}>
                              <Stack
                                direction="row"
                                spacing={0.75}
                                alignItems="center"
                                sx={{ mb: 0.25 }}
                              >
                                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                                  {addr.label}
                                </Typography>
                                {addr.isDefault && (
                                  <Label
                                    variant="filled"
                                    color="primary"
                                    sx={{ height: 18, fontSize: 10 }}
                                  >
                                    Padrão
                                  </Label>
                                )}
                              </Stack>
                              <Typography variant="body2" color="text.secondary">
                                {formatSavedAddressLine(addr)}
                              </Typography>
                            </Box>

                            <Stack
                              direction="row"
                              spacing={0.5}
                              alignItems="center"
                              sx={{ flexShrink: 0 }}
                            >
                              {!addr.isDefault && (
                                <Button
                                  size="small"
                                  variant="soft"
                                  color="primary"
                                  onClick={() => handleSetDefaultAddress(addr.id)}
                                >
                                  Usar padrão
                                </Button>
                              )}
                              <IconButton
                                size="small"
                                color="error"
                                aria-label="Remover endereço"
                                onClick={() => handleDeleteAddress(addr.id)}
                              >
                                <Iconify icon="solar:trash-bin-trash-bold" width={16} />
                              </IconButton>
                            </Stack>
                          </Stack>
                        </Box>
                      ))}
                    </Stack>
                  )}
                </Card>
              </Stack>
            </Box>
          </Stack>
        )}
      </Box>

      <PublicPhoneVerifyDialog
        open={verifyDialogOpen}
        slug={slug}
        phone={loginPhone}
        customerName={loginName.trim() || undefined}
        onClose={() => setVerifyDialogOpen(false)}
        onVerified={(verified) => {
          setCustomer(verified);
          setVerifyDialogOpen(false);
        }}
      />
    </Box>
  );
}
