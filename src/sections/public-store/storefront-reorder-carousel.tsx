
import { memo } from 'react';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import ButtonBase from '@mui/material/ButtonBase';

import { fCurrency } from 'src/utils/format-number';

import { varAlpha } from 'src/theme/styles';

import { Iconify } from 'src/components/iconify';

import { StorefrontLazyImage } from './storefront-lazy-image';
import { HIDDEN_SCROLLBAR_X_SX } from './public-store-helpers';

import type { ReconciledReorderEntry } from './public-reorder-storage';

// ----------------------------------------------------------------------

type StorefrontReorderCarouselProps = {
  entries: ReconciledReorderEntry[];
  onAddOrderToBag: (entry: ReconciledReorderEntry) => void;
};

export const StorefrontReorderCarousel = memo(({
  entries,
  onAddOrderToBag,
}: StorefrontReorderCarouselProps) => {
  if (!entries.length) return null;

  return (
    <Box component="section" sx={{ mb: 3 }}>
      <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1.5 }}>
        Peça novamente
      </Typography>

      <Box sx={{ ...HIDDEN_SCROLLBAR_X_SX, gap: 1.5, pb: 0.5 }}>
        {entries.map((entry) => {
          const images = entry.validItems
            .map((item) => ({ src: item.imageUrl, alt: item.name }))
            .filter((img) => Boolean(img.src))
            .slice(0, 4);
          const visibleItems = entry.validItems.slice(0, 3);
          const remainingCount = Math.max(0, entry.validItems.length - 3);

          return (
            <ButtonBase
              key={entry.id}
              onClick={() => onAddOrderToBag(entry)}
              sx={{
                minWidth: 288,
                maxWidth: 320,
                flexShrink: 0,
                scrollSnapAlign: 'start',
                p: 1.5,
                gap: 1.5,
                borderRadius: 2,
                textAlign: 'left',
                alignItems: 'stretch',
                bgcolor: 'background.paper',
                border: (theme) =>
                  `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.18)}`,
                transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                '&:hover': {
                  borderColor: 'primary.main',
                  boxShadow: (theme) => theme.customShadows.z4,
                },
              }}
            >
              {/* Mosaico 2x2 de imagens (100x100) */}
              <Box
                sx={{
                  width: 96,
                  height: 96,
                  flexShrink: 0,
                  borderRadius: 1.5,
                  overflow: 'hidden',
                  bgcolor: 'background.neutral',
                }}
              >
                {images.length <= 1 ? (
                  <StorefrontLazyImage
                    src={images[0]?.src}
                    alt={images[0]?.alt || entry.validItems[0]?.name || 'Pedido anterior'}
                    iconSize={32}
                  />
                ) : (
                  <Box
                    sx={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gridTemplateRows: '1fr 1fr',
                      gap: 0.5,
                      width: '100%',
                      height: '100%',
                    }}
                  >
                    {[0, 1, 2, 3].map((idx) => (
                      <Box
                        key={idx}
                        sx={{
                          width: '100%',
                          height: '100%',
                          borderRadius: 0.75,
                          overflow: 'hidden',
                          bgcolor: 'background.neutral',
                        }}
                      >
                        <StorefrontLazyImage
                          src={images[idx]?.src}
                          alt={images[idx]?.alt || 'Item do pedido'}
                          iconSize={16}
                        />
                      </Box>
                    ))}
                  </Box>
                )}
              </Box>

              {/* Lista resumida + total + CTA verde */}
              <Stack justifyContent="space-between" sx={{ flex: 1, minWidth: 0 }}>
                <Stack spacing={0.5} sx={{ mb: 1 }}>
                  {visibleItems.map((item, idx) => (
                    <Stack
                      key={`${item.productId}-${idx}`}
                      direction="row"
                      spacing={0.75}
                      alignItems="center"
                      sx={{ minWidth: 0 }}
                    >
                      <Box
                        component="span"
                        sx={{
                          fontSize: 11,
                          fontWeight: 700,
                          px: 0.75,
                          py: 0.15,
                          borderRadius: 10,
                          flexShrink: 0,
                          bgcolor: (theme) =>
                            varAlpha(theme.vars.palette.grey['500Channel'], 0.16),
                          color: 'text.primary',
                        }}
                      >
                        {item.qty}x
                      </Box>
                      <Typography variant="caption" noWrap sx={{ fontWeight: 500, color: 'text.primary' }}>
                        {item.name}
                      </Typography>
                    </Stack>
                  ))}

                  {remainingCount > 0 && (
                    <Typography variant="caption" color="text.secondary" sx={{ pl: 0.25 }}>
                      +{remainingCount} {remainingCount === 1 ? 'outro' : 'outros'}
                    </Typography>
                  )}
                </Stack>

                <Box>
                  <Typography variant="subtitle2" sx={{ fontWeight: 800, color: 'text.primary', mb: 0.5 }}>
                    {fCurrency(entry.currentTotal)}
                  </Typography>

                  <Stack direction="row" alignItems="center" spacing={0.5} sx={{ color: 'success.main' }}>
                    <Typography variant="caption" sx={{ fontWeight: 700, color: 'inherit' }}>
                      Adicionar à sacola
                    </Typography>
                    <Iconify icon="solar:add-circle-bold" width={15} />
                  </Stack>
                </Box>
              </Stack>
            </ButtonBase>
          );
        })}
      </Box>
    </Box>
  );
});
