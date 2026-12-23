import { useState, useEffect } from 'react';

import Box from '@mui/material/Box';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import TextField from '@mui/material/TextField';
import { useTheme } from '@mui/material/styles';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import useMediaQuery from '@mui/material/useMediaQuery';
import InputAdornment from '@mui/material/InputAdornment';
import CircularProgress from '@mui/material/CircularProgress';

import { useCepLookup } from 'src/hooks/use-cep-lookup';

import { formatCep } from 'src/utils/br-docs';

import { varAlpha } from 'src/theme/styles';

import { Iconify } from 'src/components/iconify';

import { formatSavedAddressLine } from './public-customer-profile';

import type { SavedCustomerAddress } from './public-customer-profile';

// ----------------------------------------------------------------------

export type CheckoutAddressDraft = Omit<SavedCustomerAddress, 'id'> & {
  id?: string;
  lat?: number;
  lng?: number;
};

type Props = {
  open: boolean;
  onClose: () => void;
  addresses: SavedCustomerAddress[];
  selectedId?: string;
  initialMode?: 'list' | 'create';
  editingAddress?: SavedCustomerAddress | null;
  /** Pré-preenche "Novo endereço"; manter a referência estável enquanto o diálogo está aberto. */
  initialNewAddress?: Partial<CheckoutAddressDraft>;
  onSelect: (addr: SavedCustomerAddress) => void;
  onCreate: (addr: CheckoutAddressDraft) => void | Promise<void>;
};

const BR_STATE_TO_UF: Record<string, string> = {
  acre: 'AC',
  alagoas: 'AL',
  amapa: 'AP',
  amazonas: 'AM',
  bahia: 'BA',
  ceara: 'CE',
  'distrito federal': 'DF',
  'espirito santo': 'ES',
  goias: 'GO',
  maranhao: 'MA',
  'mato grosso': 'MT',
  'mato grosso do sul': 'MS',
  'minas gerais': 'MG',
  para: 'PA',
  paraiba: 'PB',
  parana: 'PR',
  pernambuco: 'PE',
  piaui: 'PI',
  'rio de janeiro': 'RJ',
  'rio grande do norte': 'RN',
  'rio grande do sul': 'RS',
  rondonia: 'RO',
  roraima: 'RR',
  'santa catarina': 'SC',
  'sao paulo': 'SP',
  sergipe: 'SE',
  tocantins: 'TO',
};

function mapBrazilStateToUf(raw?: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (trimmed.length === 2) return trimmed.toUpperCase();
  const normalized = trimmed
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return BR_STATE_TO_UF[normalized] || trimmed.toUpperCase().slice(0, 2);
}

const EMPTY_DRAFT: CheckoutAddressDraft = {
  label: 'Casa',
  cep: '',
  street: '',
  number: '',
  complement: '',
  neighborhood: '',
  city: '',
  state: '',
  isDefault: false,
};

function buildNewAddressDraft(seed?: Partial<CheckoutAddressDraft>): CheckoutAddressDraft {
  return {
    ...EMPTY_DRAFT,
    ...seed,
    cep: seed?.cep ? formatCep(seed.cep) : EMPTY_DRAFT.cep,
    state: mapBrazilStateToUf(seed?.state),
  };
}

export function CheckoutAddressPickerDialog({
  open,
  onClose,
  addresses,
  selectedId,
  initialMode = 'list',
  editingAddress,
  initialNewAddress,
  onSelect,
  onCreate,
}: Props) {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const [mode, setMode] = useState<'list' | 'create'>('list');
  const [draft, setDraft] = useState<CheckoutAddressDraft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const { loading: cepLoading, handleBlur: handleCepBlur } = useCepLookup({
    cep: draft.cep,
    onSuccess: (fields) => {
      setDraft((prev) => ({
        ...prev,
        street: fields.address || prev.street,
        neighborhood: fields.neighborhood || prev.neighborhood,
        city: fields.city || prev.city,
        state: fields.state || prev.state,
      }));
    },
  });

  useEffect(() => {
    if (open) {
      setGeoError(null);
      setLocating(false);
      if (editingAddress) {
        setMode('create');
        setDraft({
          id: editingAddress.id,
          label: editingAddress.label || 'Casa',
          cep: formatCep(editingAddress.cep || ''),
          street: editingAddress.street || '',
          number: editingAddress.number || '',
          complement: editingAddress.complement || '',
          neighborhood: editingAddress.neighborhood || '',
          city: editingAddress.city || '',
          state: editingAddress.state || '',
          isDefault: editingAddress.isDefault,
        });
      } else if (initialMode === 'create') {
        setMode('create');
        setDraft(buildNewAddressDraft(initialNewAddress));
      } else {
        setMode('list');
        setDraft(EMPTY_DRAFT);
      }
    } else {
      setMode('list');
      setDraft(EMPTY_DRAFT);
      setSaving(false);
      setLocating(false);
      setGeoError(null);
    }
  }, [open, editingAddress, initialMode, initialNewAddress]);

  const handleUseMyLocation = () => {
    setGeoError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoError('Geolocalização não disponível neste navegador.');
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude: lat, longitude: lng } = pos.coords;
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&addressdetails=1`,
            {
              headers: {
                'Accept-Language': 'pt-BR',
              },
            }
          );
          if (!res.ok) {
            throw new Error('reverse_geocode_failed');
          }
          const data = (await res.json()) as {
            address?: {
              road?: string;
              house_number?: string;
              suburb?: string;
              neighbourhood?: string;
              city?: string;
              town?: string;
              village?: string;
              municipality?: string;
              state?: string;
              postcode?: string;
            };
          };
          const a = data.address;
          if (!a) {
            setGeoError('Não foi possível identificar o endereço pela sua localização.');
            return;
          }
          setDraft((prev) => ({
            ...prev,
            street: a.road || prev.street,
            number: a.house_number || prev.number,
            neighborhood: a.suburb || a.neighbourhood || prev.neighborhood,
            city: a.city || a.town || a.village || a.municipality || prev.city,
            state: mapBrazilStateToUf(a.state) || prev.state,
            cep: a.postcode ? formatCep(a.postcode) : prev.cep,
            lat,
            lng,
          }));
        } catch {
          setGeoError('Não foi possível obter o endereço automaticamente. Preencha manualmente.');
        } finally {
          setLocating(false);
        }
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoError('Permissão de localização negada. Ative o GPS ou preencha manualmente.');
        } else {
          setGeoError('Não foi possível obter sua localização atual.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleCreate = async () => {
    if (!draft.street.trim() || !draft.number.trim() || !draft.neighborhood.trim()) return;
    setSaving(true);
    try {
      await onCreate({
        ...draft,
        cep: formatCep(draft.cep),
        label: draft.label.trim() || 'Casa',
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const dialogTitle =
    mode === 'list'
      ? 'Alterar endereço'
      : editingAddress
        ? 'Editar endereço'
        : 'Adicionar endereço';

  return (
    <Dialog open={open} onClose={onClose} fullScreen={isMobile} maxWidth="sm" fullWidth>
      <DialogTitle
        sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}
      >
        <span>{dialogTitle}</span>
        <IconButton onClick={onClose} aria-label="Fechar">
          <Iconify icon="mingcute:close-line" />
        </IconButton>
      </DialogTitle>

      <DialogContent>
        {mode === 'list' ? (
          <Stack spacing={1.5} sx={{ pt: 1 }}>
            {addresses.map((addr) => {
              const selected = selectedId === addr.id;
              return (
                <ButtonBase
                  key={addr.id}
                  onClick={() => {
                    onSelect(addr);
                    onClose();
                  }}
                  sx={{
                    width: '100%',
                    p: 2,
                    borderRadius: 1.5,
                    textAlign: 'left',
                    justifyContent: 'flex-start',
                    border: (th) =>
                      `1.5px solid ${
                        selected
                          ? th.vars.palette.primary.main
                          : varAlpha(th.vars.palette.grey['500Channel'], 0.2)
                      }`,
                    bgcolor: (th) =>
                      selected
                        ? varAlpha(th.vars.palette.primary.mainChannel, 0.08)
                        : 'background.paper',
                    transition: (th) =>
                      th.transitions.create(['border-color', 'background-color'], {
                        duration: th.transitions.duration.shortest,
                      }),
                    '&:hover': {
                      borderColor: (th) =>
                        selected
                          ? th.vars.palette.primary.main
                          : varAlpha(th.vars.palette.grey['500Channel'], 0.4),
                    },
                  }}
                >
                  <Stack
                    direction="row"
                    spacing={1.5}
                    alignItems="center"
                    sx={{ width: '100%', minWidth: 0 }}
                  >
                    <Box
                      sx={{
                        width: 40,
                        height: 40,
                        borderRadius: 1.25,
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        bgcolor: (th) =>
                          selected
                            ? varAlpha(th.vars.palette.primary.mainChannel, 0.16)
                            : varAlpha(th.vars.palette.grey['500Channel'], 0.12),
                        color: selected ? 'primary.main' : 'text.secondary',
                      }}
                    >
                      <Iconify
                        icon={addr.isDefault ? 'solar:star-bold' : 'solar:map-point-bold'}
                        width={22}
                      />
                    </Box>

                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="subtitle2" color="text.primary" sx={{ fontWeight: 700 }} noWrap>
                        {addr.label}
                        {addr.isDefault ? ' · Padrão' : ''}
                      </Typography>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        display="block"
                        sx={{ whiteSpace: 'normal', mt: 0.25 }}
                      >
                        {formatSavedAddressLine(addr)}
                      </Typography>
                    </Box>

                    {selected && (
                      <Iconify
                        icon="solar:check-circle-bold"
                        width={22}
                        sx={{ color: 'primary.main', flexShrink: 0 }}
                      />
                    )}
                  </Stack>
                </ButtonBase>
              );
            })}

            {!addresses.length && (
              <Typography variant="body2" color="text.secondary">
                Nenhum endereço salvo ainda.
              </Typography>
            )}

            <Divider sx={{ borderStyle: 'dashed', my: 0.5 }} />

            <Button
              variant="soft"
              color="primary"
              startIcon={<Iconify icon="mingcute:add-line" width={18} />}
              onClick={() => {
                setDraft(buildNewAddressDraft(initialNewAddress));
                setMode('create');
              }}
            >
              Novo endereço
            </Button>
          </Stack>
        ) : (
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Button
              fullWidth
              variant="outlined"
              color="primary"
              disabled={locating || saving}
              startIcon={
                locating ? (
                  <CircularProgress size={16} color="inherit" />
                ) : (
                  <Iconify icon="solar:gps-bold" width={18} />
                )
              }
              onClick={handleUseMyLocation}
            >
              {locating ? 'Obtendo localização…' : 'Usar minha localização'}
            </Button>

            {geoError && <Alert severity="warning">{geoError}</Alert>}

            <TextField
              fullWidth
              label="Apelido"
              value={draft.label}
              onChange={(e) => setDraft((prev) => ({ ...prev, label: e.target.value }))}
              placeholder="Casa, Trabalho…"
            />
            <TextField
              fullWidth
              type="tel"
              inputMode="numeric"
              label="CEP"
              value={draft.cep}
              onChange={(e) => setDraft((prev) => ({ ...prev, cep: formatCep(e.target.value) }))}
              onBlur={() => handleCepBlur()}
              InputProps={{
                endAdornment: cepLoading ? (
                  <InputAdornment position="end">
                    <CircularProgress size={20} />
                  </InputAdornment>
                ) : null,
              }}
            />
            <TextField
              fullWidth
              label="Rua / Logradouro"
              value={draft.street}
              onChange={(e) => setDraft((prev) => ({ ...prev, street: e.target.value }))}
              required
            />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                fullWidth
                label="Número"
                value={draft.number}
                onChange={(e) => setDraft((prev) => ({ ...prev, number: e.target.value }))}
                required
              />
              <TextField
                fullWidth
                label="Complemento"
                value={draft.complement || ''}
                onChange={(e) => setDraft((prev) => ({ ...prev, complement: e.target.value }))}
              />
            </Stack>
            <TextField
              fullWidth
              label="Bairro"
              value={draft.neighborhood}
              onChange={(e) => setDraft((prev) => ({ ...prev, neighborhood: e.target.value }))}
              required
            />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                fullWidth
                label="Cidade"
                value={draft.city}
                onChange={(e) => setDraft((prev) => ({ ...prev, city: e.target.value }))}
              />
              <TextField
                fullWidth
                label="UF"
                value={draft.state}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, state: e.target.value.toUpperCase().slice(0, 2) }))
                }
                sx={{ maxWidth: { sm: 100 } }}
              />
            </Stack>
          </Stack>
        )}
      </DialogContent>

      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        {mode === 'create' ? (
          <>
            <Button color="inherit" onClick={() => setMode('list')} disabled={saving}>
              Voltar
            </Button>
            <Button
              variant="contained"
              onClick={handleCreate}
              disabled={saving || !draft.street.trim() || !draft.number.trim()}
            >
              {saving ? 'Salvando…' : 'Salvar endereço'}
            </Button>
          </>
        ) : (
          <Button color="inherit" onClick={onClose}>
            Fechar
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
