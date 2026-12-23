import type { PublicStorefrontProduct } from 'src/api/firestore/online-orders';

import { memo } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import ButtonBase from '@mui/material/ButtonBase';

import { fCurrency } from 'src/utils/format-number';
import { getHighlightParts } from 'src/utils/smart-product-search';
import { getEffectiveProductPrice } from 'src/utils/product-pricing';

import { varAlpha } from 'src/theme/styles';

import { ProductImageBadges } from 'src/components/product-badges/product-image-badges';

import { StorefrontLazyImage } from './storefront-lazy-image';

// ----------------------------------------------------------------------

type StorefrontProductCardProps = {
  product: PublicStorefrontProduct;
  inCartQty: number;
  hasComplements: boolean;
  searchQuery: string;
  onSelect: (product: PublicStorefrontProduct) => void;
};

function renderHighlighted(text: string, query: string) {
  const parts = getHighlightParts(text, query);
  return parts.map((part, i) =>
    part.highlight ? (
      <Box
        key={i}
        component="mark"
        sx={{
          bgcolor: (theme) => varAlpha(theme.vars.palette.warning.mainChannel, 0.35),
          color: 'inherit',
          px: 0.25,
          borderRadius: 0.5,
        }}
      >
        {part.text}
      </Box>
    ) : (
      <span key={i}>{part.text}</span>
    )
  );
}

export const StorefrontProductCard = memo(({
  product,
  inCartQty,
  hasComplements,
  searchQuery,
  onSelect,
}: StorefrontProductCardProps) => {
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
    <Card
      sx={{
        borderRadius: 2,
        overflow: 'hidden',
        transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
        border: (theme) =>
          inCartQty > 0
            ? `1.5px solid ${theme.vars.palette.primary.main}`
            : `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.16)}`,
        '&:hover': {
          borderColor: 'primary.main',
          boxShadow: (theme) => theme.customShadows.z4,
        },
      }}
    >
      <ButtonBase
        onClick={() => onSelect(product)}
        data-ai-action="open-product"
        data-product-id={product.id}
        sx={{
          width: '100%',
          p: 1.5,
          gap: 1.5,
          textAlign: 'left',
          alignItems: 'stretch',
          justifyContent: 'space-between',
        }}
      >
        <Stack justifyContent="space-between" spacing={0.75} sx={{ flex: 1, minWidth: 0 }}>
          <Box>
            <Stack direction="row" spacing={0.5} flexWrap="wrap" sx={{ mb: 0.5 }}>
              {product.featured && (
                <Box
                  component="span"
                  sx={{
                    bgcolor: 'rgba(253, 186, 116, 0.9)',
                    color: '#7C2D12',
                    fontSize: 10,
                    fontWeight: 700,
                    px: 0.85,
                    py: 0.2,
                    borderRadius: 1.25,
                    lineHeight: 1.2,
                  }}
                >
                  🔥 O favorito!
                </Box>
              )}

              {product.isCombo && (
                <Chip
                  size="small"
                  label="Combo"
                  color="info"
                  variant="soft"
                  sx={{ height: 18, fontSize: 10, fontWeight: 700 }}
                />
              )}
            </Stack>

            <Typography
              variant="subtitle2"
              sx={{
                fontWeight: 700,
                lineHeight: 1.35,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              {searchQuery ? renderHighlighted(product.name, searchQuery) : product.name}
            </Typography>

            {product.description && (
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{
                  mt: 0.5,
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                }}
              >
                {searchQuery
                  ? renderHighlighted(product.description, searchQuery)
                  : product.description}
              </Typography>
            )}
          </Box>

          <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
            <Stack direction="row" spacing={0.75} alignItems="baseline" flexWrap="wrap">
              <Typography
                variant="subtitle2"
                sx={{
                  fontWeight: 800,
                  color: hasPromo ? 'error.main' : 'primary.main',
                }}
              >
                {hasComplements
                  ? `A partir de ${fCurrency(product.salePrice)}`
                  : fCurrency(product.salePrice)}
              </Typography>

              {hasPromo && (
                <Typography
                  variant="caption"
                  sx={{ textDecoration: 'line-through', color: 'text.disabled' }}
                >
                  {fCurrency(product.originalPrice as number)}
                </Typography>
              )}
            </Stack>

            {inCartQty > 0 && (
              <Chip
                size="small"
                color="primary"
                label={`${inCartQty} na sacola`}
                sx={{ height: 22, fontSize: 11, fontWeight: 700 }}
              />
            )}
          </Stack>
        </Stack>

        <Box
          sx={{
            position: 'relative',
            width: { xs: 96, sm: 108 },
            height: { xs: 96, sm: 108 },
            flexShrink: 0,
            borderRadius: 1.5,
            overflow: 'hidden',
            bgcolor: 'background.neutral',
          }}
        >
          <StorefrontLazyImage src={product.imageUrl} alt={product.name} iconSize={30} />
          <ProductImageBadges
            compact
            servingTemperature={product.servingTemperature}
            isCombo={product.isCombo}
            discountBadge={pricing.discountBadge}
          />
        </Box>
      </ButtonBase>
    </Card>
  );
});
