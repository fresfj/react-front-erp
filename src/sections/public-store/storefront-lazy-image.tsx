import type { Theme, SxProps } from '@mui/material/styles';

import { memo, useState } from 'react';

import Box from '@mui/material/Box';

import { Iconify } from 'src/components/iconify';

// ----------------------------------------------------------------------

type StorefrontLazyImageProps = {
  src?: string;
  alt: string;
  iconSize?: number;
  eager?: boolean;
  sx?: SxProps<Theme>;
};

export const StorefrontLazyImage = memo(({
  src,
  alt,
  iconSize = 28,
  eager = false,
  sx,
}: StorefrontLazyImageProps) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <Box
        sx={[
          {
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            bgcolor: 'background.neutral',
          },
          ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
        ]}
      >
        <Iconify icon="solar:bag-smile-bold-duotone" width={iconSize} sx={{ color: 'text.disabled' }} />
      </Box>
    );
  }

  return (
    <Box
      component="img"
      src={src}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => setFailed(true)}
      sx={[
        {
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          display: 'block',
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    />
  );
});
