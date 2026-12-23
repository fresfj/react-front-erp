import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import LoadingButton from '@mui/lab/LoadingButton';

import { varAlpha } from 'src/theme/styles';

import { PUBLIC_STORE_MAX_WIDTH } from '../public-store-helpers';

// ----------------------------------------------------------------------

export type CheckoutStepperFooterProps = {
  activeStep: 0 | 1 | 2 | 3;
  ctaLabel: string;
  /** Nome acessível do botão final (passo 3), que envia o pedido. */
  confirmAriaLabel: string;
  loading?: boolean;
  disabled?: boolean;
  onClick: () => void;
};

const STEPS: ReadonlyArray<0 | 1 | 2 | 3> = [0, 1, 2, 3];

const IS_IPHONE =
  typeof navigator !== 'undefined' && /iPhone/i.test(navigator.userAgent || '');

export function CheckoutStepperFooter({
  activeStep,
  ctaLabel,
  confirmAriaLabel,
  loading = false,
  disabled = false,
  onClick,
}: CheckoutStepperFooterProps) {
  const isConfirmStep = activeStep === 3;

  return (
    <Box
      sx={{
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: 1000,
        bgcolor: 'background.paper',
        borderTop: (theme) => `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.16)}`,
        boxShadow: (theme) =>
          `0 -4px 16px ${varAlpha(theme.vars.palette.grey['500Channel'], 0.08)}`,
        pb: {
          xs: IS_IPHONE
            ? 'max(4px, calc(env(safe-area-inset-bottom) + 0px))'
            : 'env(safe-area-inset-bottom)',
          md: 0,
        },
      }}
    >
      <Box
        sx={{
          maxWidth: PUBLIC_STORE_MAX_WIDTH,
          mx: 'auto',
          px: { xs: 2, sm: 3 },
          pt: 1.5,
          pb: 2,
        }}
      >
        {/* 4-dot progress indicator */}
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="center"
          sx={{ mb: 1.5, px: { xs: 2, sm: 6 } }}
        >
          {STEPS.map((step, index) => {
            const isReached = step <= activeStep;
            const isCurrent = step === activeStep;
            const isLineActive = step < activeStep;

            return (
              <Box
                key={step}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  flex: index < STEPS.length - 1 ? 1 : '0 0 auto',
                }}
              >
                <Box
                  sx={{
                    width: isCurrent ? 12 : 9,
                    height: isCurrent ? 12 : 9,
                    borderRadius: '50%',
                    flexShrink: 0,
                    transition: 'all 0.2s ease',
                    bgcolor: isReached ? 'primary.main' : 'action.disabledBackground',
                    boxShadow: isCurrent
                      ? (theme) =>
                          `0 0 0 3px ${varAlpha(theme.vars.palette.primary.mainChannel, 0.2)}`
                      : 'none',
                  }}
                />
                {index < STEPS.length - 1 && (
                  <Box
                    sx={{
                      flex: 1,
                      height: 2,
                      mx: 0.5,
                      borderRadius: 1,
                      transition: 'background-color 0.2s ease',
                      bgcolor: isLineActive ? 'primary.main' : 'action.disabledBackground',
                    }}
                  />
                )}
              </Box>
            );
          })}
        </Stack>

        <LoadingButton
          fullWidth
          variant="contained"
          size="large"
          color="primary"
          loading={loading}
          disabled={disabled}
          onClick={onClick}
          data-ai-action={isConfirmStep ? 'confirm-order' : undefined}
          aria-label={isConfirmStep ? confirmAriaLabel : undefined}
          sx={{
            borderRadius: 1.5,
            py: 1.5,
            fontWeight: 700,
            fontSize: 15,
          }}
        >
          {ctaLabel}
        </LoadingButton>
      </Box>
    </Box>
  );
}
