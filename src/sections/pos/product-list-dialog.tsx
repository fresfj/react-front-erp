import type { Batch } from 'src/api/firestore/batches';
import type { Product } from 'src/api/firestore/products';
import type {
  ComplementGroup,
  SelectedProductComplement,
} from 'src/sections/inventory/product/complement-rules';

import { useMemo, useState, useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Stack from '@mui/material/Stack';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import Tooltip from '@mui/material/Tooltip';
import TextField from '@mui/material/TextField';
import { useTheme } from '@mui/material/styles';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import ButtonBase from '@mui/material/ButtonBase';
import useMediaQuery from '@mui/material/useMediaQuery';
import InputAdornment from '@mui/material/InputAdornment';

import { fNumber, fCurrency } from 'src/utils/format-number';
import { getEffectiveProductPrice } from 'src/utils/product-pricing';

import { useTranslate } from 'src/locales';
import { varAlpha } from 'src/theme/styles';

import { Label } from 'src/components/label';
import { Image } from 'src/components/image';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';
import { SearchNotFound } from 'src/components/search-not-found';
import { ProductImageBadges } from 'src/components/product-badges/product-image-badges';

import { pickFifoBatch } from './pos-calculator';
import { PosProductComplementsDialog } from './pos-product-complements-dialog';

// ----------------------------------------------------------------------

export type ProductSelectionOptions = {
  qty?: number;
  complements?: SelectedProductComplement[];
  notes?: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  products: Product[];
  batches: Batch[];
  complementGroups?: ComplementGroup[];
  categoryOrder?: string[];
  onSelectProduct: (product: Product, options?: ProductSelectionOptions) => void;
  /** productId → qty already in POS cart (highlight selected tiles). */
  cartQtyByProductId?: Record<string, number>;
  action?: React.ReactNode;
};

const UNCATEGORIZED_LABEL = 'Outros';

function getProductCategoryLabel(product: Product): string {
  const cat = product.category?.trim();
  return cat || UNCATEGORIZED_LABEL;
}

export function ProductListDialog({
  open,
  onClose,
  products,
  batches,
  complementGroups = [],
  categoryOrder = [],
  onSelectProduct,
  cartQtyByProductId = {},
  action,
}: Props) {
  const { t } = useTranslate('common');
  const muiTheme = useTheme();
  const isPhone = useMediaQuery(muiTheme.breakpoints.down('sm'));
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('');
  const [complementProduct, setComplementProduct] = useState<Product | null>(null);

  const categoryOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    categoryOrder.forEach((name, index) => {
      const key = name.trim().toLowerCase();
      if (key && !map.has(key)) map.set(key, index);
    });
    return map;
  }, [categoryOrder]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    products.forEach((prod) => {
      const label = getProductCategoryLabel(prod);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    });

    return Array.from(counts.entries())
      .sort(([a], [b]) => {
        const idxA = categoryOrderMap.get(a.toLowerCase());
        const idxB = categoryOrderMap.get(b.toLowerCase());
        if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
        if (idxA !== undefined) return -1;
        if (idxB !== undefined) return 1;
        if (a === UNCATEGORIZED_LABEL) return 1;
        if (b === UNCATEGORIZED_LABEL) return -1;
        return a.localeCompare(b, 'pt-BR');
      })
      .map(([name, count]) => ({ name, count }));
  }, [categoryOrderMap, products]);

  useEffect(() => {
    if (!categories.length) {
      setActiveCategory('');
      return;
    }
    const exists = categories.some((c) => c.name === activeCategory);
    if (!exists) {
      setActiveCategory(categories[0].name);
    }
  }, [activeCategory, categories]);

  const groupsByProductId = useMemo(() => {
    const map = new Map<string, ComplementGroup[]>();
    const activeGroups = complementGroups
      .filter((g) => g.active && g.options.some((opt) => opt.active))
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

    activeGroups.forEach((group) => {
      (group.productIds ?? []).forEach((pid) => {
        const list = map.get(pid);
        if (list) {
          list.push(group);
        } else {
          map.set(pid, [group]);
        }
      });
    });

    return map;
  }, [complementGroups]);

  const stockByProductId = useMemo(() => {
    const map = new Map<string, number>();
    batches.forEach((b) => {
      if (b.active && b.remainingQty > 0) {
        map.set(b.productId, (map.get(b.productId) ?? 0) + b.remainingQty);
      }
    });
    return map;
  }, [batches]);

  const fifoByProductId = useMemo(() => {
    const map = new Map<string, Batch | null>();
    products.forEach((prod) => {
      map.set(prod.id, pickFifoBatch(batches, prod.id));
    });
    return map;
  }, [batches, products]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const dataFiltered = useMemo(() => {
    if (normalizedQuery) {
      return products.filter(
        (p) =>
          p.name.toLowerCase().includes(normalizedQuery) ||
          p.sku.toLowerCase().includes(normalizedQuery) ||
          (p.ean && p.ean.toLowerCase().includes(normalizedQuery)) ||
          (p.category && p.category.toLowerCase().includes(normalizedQuery)) ||
          (p.variant && p.variant.toLowerCase().includes(normalizedQuery))
      );
    }

    if (!activeCategory) return products;
    return products.filter((p) => getProductCategoryLabel(p) === activeCategory);
  }, [activeCategory, normalizedQuery, products]);

  const notFound = !dataFiltered.length && Boolean(normalizedQuery);

  const handleSelect = useCallback(
    (product: Product) => {
      const linkedGroups = groupsByProductId.get(product.id) ?? [];
      if (linkedGroups.length > 0) {
        setComplementProduct(product);
        return;
      }
      onSelectProduct(product);
    },
    [groupsByProductId, onSelectProduct]
  );

  const selectedProductGroups = useMemo(
    () => (complementProduct ? groupsByProductId.get(complementProduct.id) ?? [] : []),
    [complementProduct, groupsByProductId]
  );

  return (
    <>
      <Dialog
        fullWidth
        maxWidth="lg"
        fullScreen={isPhone}
        open={open}
        onClose={onClose}
        keepMounted
        PaperProps={
          isPhone
            ? { sx: { display: 'flex', flexDirection: 'column', height: '100%' } }
            : undefined
        }
      >
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{ p: 3, pr: 2, pb: 2 }}
        >
          <Box>
            <Typography variant="h6">{t('pos.catalogTitle')}</Typography>
            <Typography variant="caption" color="text.secondary">
              {t('pos.catalogHint')}
            </Typography>
          </Box>

          <Stack direction="row" spacing={1}>
            {action}
            <Tooltip title={t('pos.closeCatalog')}>
              <IconButton onClick={onClose} aria-label={t('pos.closeCatalog')}>
                <Iconify icon="solar:close-bold" />
              </IconButton>
            </Tooltip>
          </Stack>
        </Stack>

        <Stack sx={{ px: 3, pb: 1.5 }}>
          <TextField
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('pos.catalogSearchPlaceholder')}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <Iconify icon="eva:search-fill" sx={{ color: 'text.disabled' }} />
                </InputAdornment>
              ),
              endAdornment: searchQuery ? (
                <InputAdornment position="end">
                  <IconButton size="small" onClick={() => setSearchQuery('')} aria-label="Limpar">
                    <Iconify icon="mingcute:close-line" width={16} />
                  </IconButton>
                </InputAdornment>
              ) : undefined,
            }}
          />
        </Stack>

        {!normalizedQuery && categories.length > 0 && (
          <Box sx={{ px: 3 }}>
            <Tabs
              value={activeCategory}
              onChange={(_, value: string) => setActiveCategory(value)}
              variant="scrollable"
              scrollButtons="auto"
              allowScrollButtonsMobile
              sx={{
                minHeight: 44,
                '& .MuiTab-root': {
                  minHeight: 44,
                  fontWeight: 700,
                  textTransform: 'none',
                },
              }}
            >
              {categories.map((cat) => (
                <Tab
                  key={cat.name}
                  value={cat.name}
                  label={
                    <Stack direction="row" alignItems="center" spacing={0.75}>
                      <span>{cat.name}</span>
                      <Label
                        variant={activeCategory === cat.name ? 'filled' : 'soft'}
                        color="default"
                        sx={{ height: 20, px: 0.75, fontSize: 11 }}
                      >
                        {cat.count}
                      </Label>
                    </Stack>
                  }
                />
              ))}
            </Tabs>
            <Divider />
          </Box>
        )}

        {notFound ? (
          <SearchNotFound query={searchQuery} sx={{ px: 3, pt: 5, pb: 10 }} />
        ) : (
          <Scrollbar
            sx={{
              px: 3,
              pt: 2.5,
              pb: 3,
              ...(isPhone ? { flex: '1 1 auto', minHeight: 0 } : { maxHeight: { xs: 480, md: 600 } }),
            }}
          >
            <Box
              sx={{
                display: 'grid',
                gap: 2,
                gridTemplateColumns: {
                  xs: 'repeat(2, minmax(0, 1fr))',
                  sm: 'repeat(3, minmax(0, 1fr))',
                  md: 'repeat(4, minmax(0, 1fr))',
                  lg: 'repeat(5, minmax(0, 1fr))',
                },
              }}
            >
              {dataFiltered.map((prod) => {
                const fifo = fifoByProductId.get(prod.id) ?? null;
                const totalStock = stockByProductId.get(prod.id) ?? 0;
                const pricing = getEffectiveProductPrice(prod);
                const cartQty = cartQtyByProductId[prod.id] ?? 0;
                const inCart = cartQty > 0;
                const hasComplements = (groupsByProductId.get(prod.id)?.length ?? 0) > 0;

                return (
                  <ButtonBase
                    key={prod.id}
                    onClick={() => handleSelect(prod)}
                    sx={{
                      p: 1.5,
                      width: 1,
                      minHeight: 220,
                      borderRadius: 2,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'stretch',
                      textAlign: 'left',
                      color: 'text.primary',
                      bgcolor: 'background.paper',
                      border: (theme) =>
                        `1px solid ${
                          inCart
                            ? theme.vars.palette.primary.main
                            : theme.vars.palette.divider
                        }`,
                      ...(inCart && {
                        bgcolor: 'action.selected',
                        boxShadow: (theme) =>
                          `inset 0 0 0 1px ${varAlpha(theme.vars.palette.primary.mainChannel, 0.48)}`,
                      }),
                      transition: (theme) =>
                        theme.transitions.create(
                          ['border-color', 'background-color', 'box-shadow', 'transform'],
                          { duration: 150 }
                        ),
                      '&:hover': {
                        bgcolor: (theme) =>
                          inCart
                            ? varAlpha(theme.vars.palette.primary.mainChannel, 0.16)
                            : 'action.hover',
                        borderColor: 'primary.main',
                      },
                      '&:active': {
                        transform: 'translateY(3px) scale(0.97)',
                        boxShadow: (theme) =>
                          `inset 0 3px 8px ${varAlpha(theme.vars.palette.grey['500Channel'], 0.32)}`,
                      },
                    }}
                  >
                    <Box
                      sx={{
                        position: 'relative',
                        width: 1,
                        aspectRatio: '1 / 1',
                        mb: 1.25,
                        borderRadius: 1.5,
                        overflow: 'hidden',
                        bgcolor: 'background.neutral',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {prod.imageUrl ? (
                        <Image
                          src={prod.imageUrl}
                          alt={prod.name}
                          effect="blur"
                          sx={{ width: 1, height: 1 }}
                        />
                      ) : (
                        <Iconify
                          icon="solar:box-minimalistic-bold"
                          width={40}
                          sx={{ color: 'text.disabled' }}
                        />
                      )}

                      {/* Temp left · discount right (ProductImageBadges) — no overlap */}
                      <ProductImageBadges
                        compact
                        isCombo={prod.isCombo}
                        discountBadge={pricing.discountBadge}
                        servingTemperature={prod.servingTemperature}
                      />

                      {inCart && (
                        <Label
                          color="primary"
                          variant="soft"
                          sx={{
                            position: 'absolute',
                            bottom: 8,
                            right: 8,
                            zIndex: 2,
                            height: 24,
                            px: 0.75,
                          }}
                        >
                          <Iconify icon="eva:checkmark-fill" width={14} sx={{ mr: 0.25 }} />
                          {t('pos.inCartQty', {
                            defaultValue: '{{qty}} no carrinho',
                            qty: cartQty,
                          })}
                        </Label>
                      )}
                    </Box>

                    <Typography
                      variant="subtitle2"
                      sx={{
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                        minHeight: 40,
                        lineHeight: 1.25,
                      }}
                    >
                      {prod.name}
                      {prod.variant ? ` (${prod.variant})` : ''}
                    </Typography>

                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ mt: 0.5, display: 'block' }}
                    >
                      {prod.sku}
                      {totalStock > 0 ? ` · ${fNumber(totalStock)} ${prod.unit}` : ''}
                    </Typography>

                    {!fifo && (
                      <Typography variant="caption" color="warning.main" sx={{ display: 'block' }}>
                        {t('pos.noBatchAvailable')}
                      </Typography>
                    )}

                    <Box sx={{ flexGrow: 1 }} />

                    <Stack
                      direction="row"
                      alignItems="center"
                      justifyContent="space-between"
                      spacing={0.75}
                      sx={{ mt: 1 }}
                    >
                      <Stack direction="row" alignItems="baseline" spacing={0.75}>
                        {pricing.hasDiscount ? (
                          <>
                            <Typography
                              variant="caption"
                              sx={{ textDecoration: 'line-through', color: 'text.disabled' }}
                            >
                              {fCurrency(pricing.basePrice)}
                            </Typography>
                            <Typography
                              variant="subtitle1"
                              color="success.main"
                              sx={{ fontWeight: 700 }}
                            >
                              {fCurrency(pricing.effectivePrice)}
                            </Typography>
                          </>
                        ) : (
                          <Typography
                            variant="subtitle1"
                            color="primary.main"
                            sx={{ fontWeight: 700 }}
                          >
                            {hasComplements ? 'A partir de ' : ''}
                            {fCurrency(prod.salePrice ?? 0)}
                          </Typography>
                        )}
                      </Stack>

                      {hasComplements && (
                        <Label color="info" variant="soft" sx={{ fontSize: 10, height: 20 }}>
                          + Opções
                        </Label>
                      )}
                    </Stack>
                  </ButtonBase>
                );
              })}
            </Box>
          </Scrollbar>
        )}
      </Dialog>

      <PosProductComplementsDialog
        open={Boolean(complementProduct)}
        product={complementProduct}
        groups={selectedProductGroups}
        onClose={() => setComplementProduct(null)}
        onConfirm={({ product, qty, complements, notes }) => {
          onSelectProduct(product, { qty, complements, notes });
        }}
      />
    </>
  );
}
