import type { PublicStorefrontProduct } from 'src/api/firestore/online-orders';

import { memo } from 'react';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import ButtonBase from '@mui/material/ButtonBase';

import { fCurrency } from 'src/utils/format-number';

import { varAlpha } from 'src/theme/styles';

import { StorefrontLazyImage } from './storefront-lazy-image';
import { HIDDEN_SCROLLBAR_X_SX } from './public-store-helpers';

// ----------------------------------------------------------------------

type StorefrontBestSellersCarouselProps = {
  products: PublicStorefrontProduct[];
  hasComplementsSet: Set<string>;
  cartQtyByProduct: Map<string, number>;
  onSelectProduct: (product: PublicStorefrontProduct) => void;
};

export const StorefrontBestSellersCarousel = memo(({
  products,
  hasComplementsSet,
  cartQtyByProduct,
  onSelectProduct,
}: StorefrontBestSellersCarouselProps) => {
  if (!products.length) return null;

  return (
    <Box component="section" sx={{ mb: 3 }}>
      <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1.5 }}>
        Mais Pedidos
      </Typography>

      <Box sx={{ ...HIDDEN_SCROLLBAR_X_SX, gap: 1.5, pb: 0.5 }}>
        {products.map((product, index) => {
          const inCartQty = cartQtyByProduct.get(product.id) || 0;
          const hasComplements = hasComplementsSet.has(product.id);
          const showFavoriteBadge = Boolean(product.featured) || index === 0;
          const hasPromo =
            Boolean(product.promoActive) &&
            Boolean(product.originalPrice) &&
            (product.originalPrice as number) > product.salePrice;

          return (
            <ButtonBase
              key={product.id}
              onClick={() => onSelectProduct(product)}
              sx={{
                width: { xs: 164, sm: 184 },
                minWidth: { xs: 164, sm: 184 },
                flexShrink: 0,
                scrollSnapAlign: 'start',
                flexDirection: 'column',
                alignItems: 'stretch',
                textAlign: 'left',
                borderRadius: 2,
                overflow: 'hidden',
                bgcolor: 'background.paper',
                border: (theme) =>
                  inCartQty > 0
                    ? `1.5px solid ${theme.vars.palette.primary.main}`
                    : `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.16)}`,
                transition: 'border-color 0.15s ease, transform 0.15s ease',
                '&:hover': {
                  borderColor: 'primary.main',
                },
              }}
            >
              <Box
                sx={{
                  position: 'relative',
                  width: '100%',
                  aspectRatio: '1 / 1',
                  overflow: 'hidden',
                  bgcolor: 'background.neutral',
                }}
              >
                <StorefrontLazyImage
                  src={product.imageUrl}
                  alt={product.name}
                  eager={index < 3}
                  iconSize={34}
                />

                {showFavoriteBadge && (
                  <Box
                    sx={{
                      position: 'absolute',
                      top: 8,
                      left: 8,
                      zIndex: 2,
                      bgcolor: 'rgba(253, 186, 116, 0.92)',
                      color: '#7C2D12',
                      fontSize: 10,
                      fontWeight: 700,
                      px: 1,
                      py: 0.35,
                      borderRadius: 1.5,
                      lineHeight: 1.2,
                      boxShadow: '0 2px 6px rgba(0,0,0,0.12)',
                    }}
                  >
                    🔥 O favorito!
                  </Box>
                )}

                {inCartQty > 0 && (
                  <Box
                    sx={{
                      position: 'absolute',
                      bottom: 8,
                      right: 8,
                      zIndex: 2,
                      bgcolor: 'primary.main',
                      color: 'primary.contrastText',
                      fontSize: 11,
                      fontWeight: 800,
                      minWidth: 22,
                      height: 22,
                      px: 0.75,
                      borderRadius: 10,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {inCartQty}
                  </Box>
                )}
              </Box>

              <Stack spacing={0.5} sx={{ p: 1.25, flex: 1, justifyContent: 'space-between' }}>
                <Typography
                  variant="subtitle2"
                  sx={{
                    fontWeight: 700,
                    lineHeight: 1.3,
                    minHeight: 36,
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {product.name}
                </Typography>

                <Stack direction="row" spacing={0.75} alignItems="baseline" flexWrap="wrap">
                  <Typography
                    variant="subtitle2"
                    sx={{
                      fontWeight: 800,
                      color: hasPromo ? 'error.main' : 'primary.main',
                    }}
                  >
                    {hasComplements ? `A partir de ${fCurrency(product.salePrice)}` : fCurrency(product.salePrice)}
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
              </Stack>
            </ButtonBase>
          );
        })}
      </Box>
    </Box>
  );
});
