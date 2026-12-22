import type { PublicStorefrontComplementGroup } from 'src/api/firestore/online-orders';
import type { SelectedProductComplement } from 'src/sections/inventory/product/complement-rules';

import { useRef, useMemo, useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';

import { paths } from 'src/routes/paths';

import { fCurrency } from 'src/utils/format-number';
import { getEffectiveProductPrice } from 'src/utils/product-pricing';

import { useTranslate } from 'src/locales';
import { varAlpha } from 'src/theme/styles';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { Lightbox, useLightBox } from 'src/components/lightbox';
import { ProductImageBadges } from 'src/components/product-badges/product-image-badges';

import { IncrementerButton } from 'src/sections/product/components/incrementer-button';
import {
  validateGroupSelection,
  getEffectiveOptionPrice,
} from 'src/sections/inventory/product/complement-rules';

import { usePublicCart } from '../public-cart-context';
import { PublicStoreSeoHead } from '../public-store-seo-head';
import { findProductBySlugOrId } from '../public-product-slug';
import { StorefrontLazyImage } from '../storefront-lazy-image';
import { ProductDetailSkeleton } from '../public-store-skeletons';
import { usePublicStorefront } from '../public-storefront-context';
import { ProductComplementsSelector } from '../product-complements-selector';
import {
  CLOSED_REASON_KEY,
  getStoreOpenStatus,
  PUBLIC_STORE_MAX_WIDTH,
} from '../public-store-helpers';

// ----------------------------------------------------------------------

export function PublicProductDetailView() {
  const { slug = '', tableCode = '', productSlug = '' } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { t } = useTranslate('common');
  const cart = usePublicCart();

  const isTableMode = Boolean(tableCode);
  const tableDisplayNumber = tableCode.replace(/^mesa-/i, '') || tableCode;
  const fromCheckout = searchParams.get('from') === 'checkout';

  const { store, loading } = usePublicStorefront(slug);

  const product = useMemo(
    () => findProductBySlugOrId(store?.products || [], productSlug),
    [store?.products, productSlug]
  );

  const productGroups = useMemo<PublicStorefrontComplementGroup[]>(() => {
    if (!product || !store?.complementGroups?.length) return [];
    return store.complementGroups
      .filter(
        (group) =>
          group.active !== false &&
          group.productIds.includes(product.id) &&
          group.options.some((opt) => opt.active)
      )
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [product, store?.complementGroups]);

  const existingInCart = useMemo(
    () =>
      product && productGroups.length === 0
        ? cart.lines.find((line) => line.productId === product.id)
        : undefined,
    [cart.lines, product, productGroups.length]
  );

  const [qty, setQty] = useState(1);
  const [itemNotes, setItemNotes] = useState('');
  const [complementSelections, setComplementSelections] = useState<
    Record<string, Record<string, number>>
  >({});

  const initializedProductIdRef = useRef<string | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [productSlug]);

  useEffect(() => {
    if (!product) return;
    if (initializedProductIdRef.current === product.id) return;
    initializedProductIdRef.current = product.id;

    if (productGroups.length === 0 && existingInCart) {
      setQty(existingInCart.qty);
      setItemNotes(existingInCart.notes || '');
    } else {
      setQty(1);
      setItemNotes('');
    }
    setComplementSelections({});
  }, [existingInCart, product, productGroups.length]);

  const lightboxSlides = useMemo(
    () => (product?.imageUrl ? [{ src: product.imageUrl, alt: product.name }] : []),
    [product?.imageUrl, product?.name]
  );
  const lightbox = useLightBox(lightboxSlides);

  const complementValidationSummary = useMemo(() => {
    let valid = true;
    let firstInvalidGroupName = '';
    let complementsUnitTotal = 0;
    const selectedItems: SelectedProductComplement[] = [];

    productGroups.forEach((group) => {
      const groupSel = complementSelections[group.id] || {};
      const validation = validateGroupSelection(group, groupSel);
      if (!validation.valid && valid) {
        valid = false;
        firstInvalidGroupName = group.name;
      }

      group.options.forEach((opt) => {
        if (!opt.active) return;
        const optQty = groupSel[opt.id] || 0;
        if (optQty <= 0) return;
        const unitPrice = getEffectiveOptionPrice(group, opt);
        complementsUnitTotal += unitPrice * optQty;
        selectedItems.push({
          groupId: group.id,
          groupName: group.name,
          optionId: opt.id,
          optionName: opt.name,
          qty: optQty,
          unitPrice,
        });
      });
    });

    return {
      valid,
      firstInvalidGroupName,
      complementsUnitTotal: Math.round(complementsUnitTotal * 100) / 100,
      selectedItems,
    };
  }, [complementSelections, productGroups]);

  const totalPrice = useMemo(() => {
    if (!product) return 0;
    return (
      Math.round((product.salePrice + complementValidationSummary.complementsUnitTotal) * qty * 100) /
      100
    );
  }, [product, complementValidationSummary.complementsUnitTotal, qty]);

  const openStatus = useMemo(() => getStoreOpenStatus(store), [store]);
  const isBlockedClosed = !isTableMode && !openStatus.isOpen;

  const fallbackHomePath = isTableMode
    ? paths.publicStore.table(slug, tableCode)
    : paths.publicStore.root(slug);

  const handleGoBack = useCallback(() => {
    if (fromCheckout) {
      navigate(isTableMode ? `${paths.publicStore.table(slug, tableCode)}/checkout` : paths.publicStore.checkout(slug));
      return;
    }
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate(fallbackHomePath);
    }
  }, [fallbackHomePath, fromCheckout, isTableMode, navigate, slug, tableCode]);

  const handleShare = useCallback(async () => {
    if (!product) return;
    const shareUrl = window.location.href;
    const title = `${product.name} | ${store?.storeName || ''}`;
    try {
      if (navigator.share) {
        await navigator.share({ title, text: product.description || product.name, url: shareUrl });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
        toast.success('Link do produto copiado!');
      }
    } catch {
      // user cancelled share
    }
  }, [product, store?.storeName]);

  const handleChangeSelection = useCallback(
    (groupId: string, optionId: string, nextQty: number) => {
      setComplementSelections((prev) => {
        const currentGroup = { ...(prev[groupId] || {}) };
        const clampedQty = Math.max(0, Math.floor(nextQty));
        if (clampedQty <= 0) {
          delete currentGroup[optionId];
        } else {
          currentGroup[optionId] = clampedQty;
        }
        return { ...prev, [groupId]: currentGroup };
      });
    },
    []
  );

  const handleSelectSingle = useCallback(
    (groupId: string, optionId: string) => {
      const group = productGroups.find((g) => g.id === groupId);
      setComplementSelections((prev) => {
        const currentQty = prev[groupId]?.[optionId] || 0;
        if (currentQty > 0 && group && !group.required) {
          return { ...prev, [groupId]: {} };
        }
        return { ...prev, [groupId]: { [optionId]: 1 } };
      });
    },
    [productGroups]
  );

  const handleAddToCart = () => {
    if (!product) return;
    if (isBlockedClosed) {
      toast.warning('A loja está fechada no momento.');
      return;
    }
    if (!complementValidationSummary.valid) {
      toast.warning(`Conclua a seleção obrigatória em "${complementValidationSummary.firstInvalidGroupName}".`);
      return;
    }

    if (productGroups.length === 0 && existingInCart) {
      cart.updateLine(existingInCart.lineKey || product.id, qty, itemNotes);
      toast.success(`${product.name} atualizado na sacola!`);
    } else {
      cart.addLine(
        product,
        qty,
        itemNotes,
        complementValidationSummary.selectedItems.length > 0
          ? complementValidationSummary.selectedItems
          : undefined
      );
      toast.success(`${product.name} adicionado à sacola!`);
    }

    handleGoBack();
  };

  const handleRemoveFromCart = () => {
    if (!product || !existingInCart) return;
    cart.removeLine(existingInCart.lineKey || product.id);
    toast.info(`${product.name} removido da sacola.`);
    handleGoBack();
  };

  if (loading && !store) {
    return <ProductDetailSkeleton />;
  }

  if (!product) {
    return (
      <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', py: 6, px: 2 }}>
        <Card sx={{ maxWidth: 460, mx: 'auto', p: 4, textAlign: 'center', borderRadius: 2.5 }}>
          <Iconify
            icon="solar:bag-cross-bold-duotone"
            width={56}
            sx={{ color: 'text.disabled', mb: 1.5 }}
          />
          <Typography variant="h6" sx={{ mb: 1 }}>
            Produto não encontrado
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            Este item pode ter sido pausado ou removido do cardápio.
          </Typography>
          <Button
            variant="contained"
            startIcon={<Iconify icon="eva:arrow-back-fill" />}
            onClick={() => navigate(fallbackHomePath)}
          >
            Voltar ao cardápio
          </Button>
        </Card>
      </Box>
    );
  }

  const pricing = getEffectiveProductPrice({
    salePrice: product.originalPrice ?? product.salePrice,
    promoActive: product.promoActive,
    discountType: product.discountType,
    discountValue: product.discountValue,
  });

  const hasPromo =
    Boolean(product.promoActive) &&
    Boolean(product.originalPrice) &&
    (product.originalPrice as number) > product.salePrice;

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', pb: 14 }}>
      {store && (
        <PublicStoreSeoHead
          slug={slug}
          store={{
            ...store,
            storeName: `${product.name} - ${store.storeName}`,
            description: product.description || store.description,
            bannerUrl: product.imageUrl || store.bannerUrl,
          }}
        />
      )}

      {/* Header sticky leve */}
      <Paper
        elevation={0}
        sx={{
          position: 'sticky',
          top: 0,
          zIndex: 20,
          borderRadius: 0,
          borderBottom: (theme) =>
            `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.16)}`,
          bgcolor: (theme) => varAlpha(theme.vars.palette.background.paperChannel, 0.92),
          backdropFilter: 'blur(8px)',
        }}
      >
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{ maxWidth: PUBLIC_STORE_MAX_WIDTH, mx: 'auto', px: { xs: 1.5, sm: 3 }, height: 56 }}
        >
          <IconButton aria-label="Voltar ao cardápio" onClick={handleGoBack}>
            <Iconify icon="eva:arrow-ios-back-fill" width={22} />
          </IconButton>

          <Stack alignItems="center" sx={{ minWidth: 0, px: 1 }}>
            <Typography variant="subtitle2" noWrap sx={{ fontWeight: 700, maxWidth: 220 }}>
              {store?.storeName || 'Cardápio'}
            </Typography>
            {isTableMode && (
              <Typography variant="caption" color="primary.main" sx={{ fontWeight: 700, lineHeight: 1 }}>
                Mesa {tableDisplayNumber}
              </Typography>
            )}
          </Stack>

          <IconButton aria-label="Compartilhar produto" onClick={handleShare}>
            <Iconify icon="solar:share-bold" width={20} />
          </IconButton>
        </Stack>
      </Paper>

      <Box sx={{ maxWidth: PUBLIC_STORE_MAX_WIDTH, mx: 'auto', px: { xs: 2, sm: 3 }, pt: { xs: 2, sm: 3 } }}>
        {isBlockedClosed && (
          <Alert severity="warning" sx={{ mb: 2.5, borderRadius: 2 }}>
            <strong>Estamos fechados :(</strong>{' '}
            {store?.closedReason && CLOSED_REASON_KEY[store.closedReason]
              ? t(CLOSED_REASON_KEY[store.closedReason])
              : openStatus.text}
          </Alert>
        )}

        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '5fr 7fr' },
            gap: { xs: 2.5, md: 4 },
            alignItems: 'start',
          }}
        >
          {/* Coluna Esquerda: Foto com Zoom Lightbox + Badges */}
          <Box sx={{ position: { md: 'sticky' }, top: { md: 76 } }}>
            <Box
              role={product.imageUrl ? 'button' : undefined}
              tabIndex={product.imageUrl ? 0 : undefined}
              aria-label={product.imageUrl ? `Ampliar foto de ${product.name}` : undefined}
              onClick={() => {
                if (product.imageUrl) lightbox.onOpen(product.imageUrl);
              }}
              onKeyDown={(e) => {
                if (product.imageUrl && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  lightbox.onOpen(product.imageUrl);
                }
              }}
              sx={{
                position: 'relative',
                width: '100%',
                aspectRatio: { xs: '4 / 3', sm: '1 / 1' },
                borderRadius: 2.5,
                overflow: 'hidden',
                bgcolor: 'background.neutral',
                cursor: product.imageUrl ? 'zoom-in' : 'default',
                border: (theme) =>
                  `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.16)}`,
              }}
            >
              <StorefrontLazyImage src={product.imageUrl} alt={product.name} eager iconSize={52} />

              {product.featured && (
                <Box
                  sx={{
                    position: 'absolute',
                    top: 12,
                    left: 12,
                    zIndex: 2,
                    bgcolor: 'rgba(253, 186, 116, 0.94)',
                    color: '#7C2D12',
                    fontSize: 11,
                    fontWeight: 700,
                    px: 1.25,
                    py: 0.45,
                    borderRadius: 1.5,
                    boxShadow: '0 2px 8px rgba(0,0,0,0.14)',
                  }}
                >
                  🔥 O favorito!
                </Box>
              )}

              <ProductImageBadges
                servingTemperature={product.servingTemperature}
                isCombo={product.isCombo}
                discountBadge={pricing.discountBadge}
              />
            </Box>
          </Box>

          {/* Coluna Direita: Informações, Complementos e Observações */}
          <Stack spacing={2.5}>
            <Box>
              <Typography variant="h5" sx={{ fontWeight: 800, mb: 1, lineHeight: 1.25 }}>
                {product.name}
              </Typography>

              {product.servesCount && product.servesCount > 0 && (
                <Chip
                  size="small"
                  icon={<Iconify icon="solar:users-group-rounded-bold" width={15} />}
                  label={`Serve ${product.servesCount} ${product.servesCount === 1 ? 'pessoa' : 'pessoas'}`}
                  variant="soft"
                  sx={{ mb: 1.25, fontWeight: 600 }}
                />
              )}

              {product.description && (
                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{ whiteSpace: 'pre-line', lineHeight: 1.6, mb: 1.5 }}
                >
                  {product.description}
                </Typography>
              )}

              {product.isCombo && product.comboItems && product.comboItems.length > 0 && (
                <Card
                  variant="outlined"
                  sx={{ p: 1.5, mb: 1.5, borderRadius: 1.5, bgcolor: 'background.neutral' }}
                >
                  <Typography variant="caption" sx={{ fontWeight: 700, display: 'block', mb: 0.5 }}>
                    Itens incluídos no combo:
                  </Typography>
                  <Stack spacing={0.25}>
                    {product.comboItems.map((ci) => (
                      <Typography key={ci.productId} variant="caption" color="text.secondary">
                        • {ci.qty}x {ci.productName}
                      </Typography>
                    ))}
                  </Stack>
                </Card>
              )}

              <Stack direction="row" spacing={1} alignItems="baseline">
                <Typography
                  variant="h5"
                  sx={{ fontWeight: 800, color: hasPromo ? 'error.main' : 'primary.main' }}
                >
                  {productGroups.length > 0
                    ? `A partir de ${fCurrency(product.salePrice)}`
                    : fCurrency(product.salePrice)}
                </Typography>

                {hasPromo && (
                  <Typography
                    variant="body2"
                    sx={{ textDecoration: 'line-through', color: 'text.disabled' }}
                  >
                    {fCurrency(product.originalPrice as number)}
                  </Typography>
                )}
              </Stack>
            </Box>

            {productGroups.length > 0 && (
              <>
                <Divider sx={{ borderStyle: 'dashed' }} />
                <ProductComplementsSelector
                  groups={productGroups}
                  selections={complementSelections}
                  onChangeSelection={handleChangeSelection}
                  onSelectSingle={handleSelectSingle}
                />
              </>
            )}

            <Divider sx={{ borderStyle: 'dashed' }} />

            <Box>
              <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
                Observações?
              </Typography>
              <TextField
                fullWidth
                multiline
                minRows={2}
                placeholder="Ex: sem granola, leite condensado à parte, ponto da carne..."
                value={itemNotes}
                onChange={(e) => setItemNotes(e.target.value)}
              />
            </Box>
          </Stack>
        </Box>
      </Box>

      {/* Barra fixa inferior de ação */}
      <Paper
        elevation={8}
        sx={{
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 25,
          borderRadius: 0,
          borderTop: (theme) =>
            `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.16)}`,
          bgcolor: 'background.paper',
          py: 1.5,
          px: { xs: 2, sm: 3 },
        }}
      >
        <Stack
          direction="row"
          alignItems="center"
          spacing={1.5}
          sx={{ maxWidth: PUBLIC_STORE_MAX_WIDTH, mx: 'auto' }}
        >
          <IncrementerButton
            quantity={qty}
            disabledDecrease={qty <= 1}
            disabledIncrease={qty >= 99}
            onDecrease={() => setQty((prev) => Math.max(1, prev - 1))}
            onIncrease={() => setQty((prev) => Math.min(99, prev + 1))}
          />

          <Button
            fullWidth
            size="large"
            variant="contained"
            disabled={isBlockedClosed || !complementValidationSummary.valid}
            onClick={handleAddToCart}
            sx={{
              height: 46,
              fontWeight: 700,
              justifyContent: 'space-between',
              px: 2,
              borderRadius: 1.5,
            }}
          >
            <span>
              {productGroups.length === 0 && existingInCart ? 'Atualizar' : 'Adicionar'}
            </span>
            <span>{fCurrency(totalPrice)}</span>
          </Button>

          {productGroups.length === 0 && existingInCart && (
            <IconButton
              color="error"
              aria-label="Remover item da sacola"
              onClick={handleRemoveFromCart}
              sx={{
                width: 46,
                height: 46,
                border: (theme) =>
                  `1px solid ${varAlpha(theme.vars.palette.error.mainChannel, 0.32)}`,
                borderRadius: 1.5,
              }}
            >
              <Iconify icon="solar:trash-bin-trash-bold" width={20} />
            </IconButton>
          )}
        </Stack>
      </Paper>

      <Lightbox
        open={lightbox.open}
        close={lightbox.onClose}
        slides={lightboxSlides}
        index={lightbox.selected}
        disableZoom={false}
      />
    </Box>
  );
}
