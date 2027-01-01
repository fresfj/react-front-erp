import type { LoyaltyCard } from 'src/api/firestore/loyalty';
import type {
  PublicStorefront,
  OnlineOrderDraftPayload,
  PublicStorefrontProduct,
  OnlinePayOnDeliveryMethod,
} from 'src/api/firestore/online-orders';

import { useRef, useMemo, useState, useEffect, useCallback } from 'react';
import { useParams, useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { paths } from 'src/routes/paths';

import { fCurrency } from 'src/utils/format-number';
import { getFirebaseErrorMessage } from 'src/utils/firebase-error';
import { formatCep, digitsOnly, formatPhoneBr, isCompletePhoneBr } from 'src/utils/br-docs';

import { useTranslate } from 'src/locales';
import { getCustomerLoyaltyCardCf } from 'src/api/firestore/loyalty';
import {
  placeOnlineOrderCf,
  getOnlineOrderDraftCf,
  lookupPublicCustomerByPhoneCf,
} from 'src/api/firestore/online-orders';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

import {
  geocodeAddressBrazil,
  resolveDeliveryQuote,
  getMaxActiveRadiusKm,
  buildAddressSearchQuery,
} from 'src/sections/online-store/delivery-area-domain';

import { readStoredUtm } from '../public-utm';
import { usePublicCart } from '../public-cart-context';
import { CheckoutSkeleton } from '../public-store-skeletons';
import { CheckoutStepBag } from '../checkout/checkout-step-bag';
import { calculateClientRewardDiscount } from '../wallet-platform';
import { saveRecentReorderEntry } from '../public-reorder-storage';
import { usePublicStorefront } from '../public-storefront-context';
import { selectSmartUpsellProducts } from '../public-upsell-engine';
import { CheckoutStepPayment } from '../checkout/checkout-step-payment';
import { CheckoutStepSummary } from '../checkout/checkout-step-summary';
import { PublicPhoneVerifyDialog } from '../public-phone-verify-dialog';
import { trackAddToCart, trackCheckoutStart } from '../public-telemetry';
import { CheckoutStepDelivery } from '../checkout/checkout-step-delivery';
import { CheckoutStepperFooter } from '../checkout/checkout-stepper-footer';
import { CheckoutAddressPickerDialog } from '../checkout-address-picker-dialog';
import {
  PAYMENT_METHOD_CONFIG,
  PUBLIC_STORE_MAX_WIDTH,
  isPublicStorefrontNotFoundError,
} from '../public-store-helpers';
import {
  isPhoneVerifiedForSlug,
  getVerifiedPublicCustomer,
  saveVerifiedPublicCustomer,
} from '../public-customer-phone-auth';
import {
  buildSchedulingDays,
  validateCheckoutForm,
  buildSchedulingTimeSlots,
  validateSchedulingSelection,
} from '../public-store-validation';
import {
  loadPublicCustomerProfile,
  removePublicCustomerAddress,
  upsertPublicCustomerAddress,
  getDefaultPublicCustomerAddress,
} from '../public-customer-profile';
import {
  saveLinkedDraftId,
  readLinkedDraftId,
  clearLinkedDraftId,
  mapDraftToCartLines,
  resolveDraftPayment,
  mergeLookupAddresses,
  buildDraftAddressSeed,
  resolveDraftDeliveryType,
  shouldApplyLookupAddress,
  extractDraftDeliveryAddress,
} from '../public-order-draft';

import type { PublicCartLine } from '../public-cart-context';
import type { SavedCustomerAddress } from '../public-customer-profile';
import type { VerifiedPublicCustomer } from '../public-customer-phone-auth';
import type { CheckoutAddressDraft } from '../checkout-address-picker-dialog';
import type { CheckoutFieldName, CheckoutFormErrors } from '../public-store-validation';

// ----------------------------------------------------------------------

type LocationState = {
  store?: PublicStorefront;
  tableCode?: string;
} | null;

export function PublicCheckoutView() {
  const { slug = '', tableCode: paramTableCode = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useTranslate('common');
  const cart = usePublicCart();

  const stateStore = (location.state as LocationState)?.store ?? null;
  const activeTableCode = paramTableCode || (location.state as LocationState)?.tableCode || '';
  const isTableMode = Boolean(activeTableCode);

  const {
    store,
    loading,
    error: storeError,
    refreshStorefront,
  } = usePublicStorefront(slug, { initialStore: stateStore });
  const [submitting, setSubmitting] = useState(false);

  // Rascunho montado por agente IA (?draft=<draftId>)
  const [searchParams] = useSearchParams();
  const draftIdParam = (searchParams.get('draft') || '').trim();
  const [draftResult, setDraftResult] = useState<{
    id: string;
    draft: OnlineOrderDraftPayload | null;
  } | null>(null);
  const [linkedDraftId, setLinkedDraftId] = useState(() =>
    readLinkedDraftId(slug, activeTableCode)
  );
  const hydratingDraft = Boolean(draftIdParam) && draftResult?.id !== draftIdParam;

  // Stepper state
  const [activeStep, setActiveStep] = useState<0 | 1 | 2 | 3>(0);
  const [editingCustomerInfo, setEditingCustomerInfo] = useState(false);

  const trackedCheckoutSlugRef = useRef<string | null>(null);
  useEffect(() => {
    if (!slug || cart.lines.length === 0 || trackedCheckoutSlugRef.current === slug) return;
    trackedCheckoutSlugRef.current = slug;
    trackCheckoutStart(slug);
  }, [cart.lines.length, slug]);

  // Auth & modal state
  const [phoneVerifyOpen, setPhoneVerifyOpen] = useState(false);
  const [submitAfterVerify, setSubmitAfterVerify] = useState(false);
  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [editingAddress, setEditingAddress] = useState<SavedCustomerAddress | null>(null);
  const [addressDialogInitialMode, setAddressDialogInitialMode] = useState<'list' | 'create'>(
    'create'
  );
  const [selectedAddressId, setSelectedAddressId] = useState<string | undefined>();
  const [savedAddresses, setSavedAddresses] = useState<SavedCustomerAddress[]>([]);
  const [draftAddressSeed, setDraftAddressSeed] = useState<
    Partial<CheckoutAddressDraft> | undefined
  >(undefined);
  const draftAddressLockedRef = useRef(false);
  const [verifiedCustomer, setVerifiedCustomer] = useState<VerifiedPublicCustomer | null>(() =>
    getVerifiedPublicCustomer(slug)
  );
  const [loyaltyCard, setLoyaltyCard] = useState<LoyaltyCard | null>(null);
  const [loyaltyLoading, setLoyaltyLoading] = useState(false);
  const [redeemLoyaltyReward, setRedeemLoyaltyReward] = useState(false);

  // Item notes edit dialog state
  const [editingLine, setEditingLine] = useState<PublicCartLine | null>(null);
  const [editingLineNotes, setEditingLineNotes] = useState('');

  // Customer info
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState(() => {
    try {
      const saved = localStorage.getItem(`onlineStore:customerPhone:${slug}`);
      return saved ? formatPhoneBr(saved) : '';
    } catch {
      return '';
    }
  });
  const [lookingUpCustomer, setLookingUpCustomer] = useState(false);
  const lastLookedUpDigitsRef = useRef('');

  // Delivery & payment state
  const [deliveryType, setDeliveryType] = useState<'pickup' | 'delivery'>(
    isTableMode
      ? 'pickup'
      : stateStore
        ? stateStore.acceptDelivery
          ? 'delivery'
          : 'pickup'
        : 'delivery'
  );
  const [paymentChannel, setPaymentChannel] = useState<'online' | 'on_delivery'>(() =>
    !isTableMode && stateStore?.acceptOnlinePix && stateStore?.pixKey ? 'online' : 'on_delivery'
  );
  const [paymentMethod, setPaymentMethod] = useState<OnlinePayOnDeliveryMethod>(() =>
    !isTableMode && stateStore?.acceptOnlinePix && stateStore?.pixKey
      ? 'pix'
      : stateStore?.paymentMethodsOnDelivery?.[0] || 'pix'
  );
  const [cashChangeFor, setCashChangeFor] = useState('');
  const [orderNotes, setOrderNotes] = useState('');

  // Scheduling state
  const [scheduleMode, setScheduleMode] = useState<'now' | 'scheduled'>('now');
  const schedulingDays = useMemo(() => buildSchedulingDays(), []);
  const [scheduledDateKey, setScheduledDateKey] = useState<string>(
    () => buildSchedulingDays()[0]?.dateKey || ''
  );
  const schedulingSlots = useMemo(
    () => buildSchedulingTimeSlots(scheduledDateKey, new Date(), store?.openingHours),
    [scheduledDateKey, store?.openingHours]
  );
  const [scheduledFor, setScheduledFor] = useState<string>('');
  const [schedulingError, setSchedulingError] = useState<string | null>(null);

  // Delivery address fields
  const [cep, setCep] = useState('');
  const [street, setStreet] = useState('');
  const [number, setNumber] = useState('');
  const [complement, setComplement] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [addressCoords, setAddressCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [geocodingAddress, setGeocodingAddress] = useState(false);
  const [formErrors, setFormErrors] = useState<CheckoutFormErrors>({});
  const lastGeocodedQueryRef = useRef('');

  // Scroll to top when active step changes
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeStep]);

  // Auto-select first available scheduling slot when date changes or mode is scheduled
  useEffect(() => {
    if (scheduleMode !== 'scheduled') return;
    const stillValid = schedulingSlots.some((slot) => slot.iso === scheduledFor);
    if (!stillValid) {
      setScheduledFor(schedulingSlots[0]?.iso || '');
    }
    setSchedulingError(null);
  }, [scheduleMode, scheduledDateKey, schedulingSlots, scheduledFor]);

  const applySavedAddressToForm = useCallback((addr: SavedCustomerAddress) => {
    setSelectedAddressId(addr.id);
    setCep(addr.cep ? formatCep(addr.cep) : '');
    setStreet(addr.street || '');
    setNumber(addr.number || '');
    setComplement(addr.complement || '');
    setNeighborhood(addr.neighborhood || '');
    setCity(addr.city || '');
    setState(addr.state || '');
    lastGeocodedQueryRef.current = '';
  }, []);

  const clearAddressFields = useCallback(() => {
    setSelectedAddressId(undefined);
    setCep('');
    setStreet('');
    setNumber('');
    setComplement('');
    setNeighborhood('');
    setCity('');
    setState('');
    setAddressCoords(null);
    lastGeocodedQueryRef.current = '';
  }, []);

  const handleLookupCustomer = useCallback(
    async (phoneVal: string): Promise<boolean> => {
      const digits = digitsOnly(phoneVal);
      if (digits.length < 10) return false;
      if (digits === lastLookedUpDigitsRef.current) {
        return Boolean(savedAddresses.length > 0 || (street.trim() && number.trim()));
      }
      lastLookedUpDigitsRef.current = digits;
      setLookingUpCustomer(true);
      try {
        const res = await lookupPublicCustomerByPhoneCf(slug, digits);
        if (res.found && res.customer) {
          if (res.customer.name) {
            const lookupName = res.customer.name;
            setCustomerName((prev) =>
              draftAddressLockedRef.current && prev.trim() ? prev : lookupName
            );
          }

          const applyLookupAddr = shouldApplyLookupAddress({
            source: 'server_lookup',
            draftAddressLocked: draftAddressLockedRef.current,
            hasSavedAddresses: savedAddresses.length > 0,
          });

          if (applyLookupAddr) {
            if (res.customer.cep) setCep(formatCep(res.customer.cep));
            if (res.customer.street) setStreet(res.customer.street);
            if (res.customer.number) setNumber(res.customer.number);
            if (res.customer.complement) setComplement(res.customer.complement);
            if (res.customer.neighborhood) setNeighborhood(res.customer.neighborhood);
            if (res.customer.city) setCity(res.customer.city);
            if (res.customer.state) setState(res.customer.state);
          }

          if (res.customer.street && res.customer.number) {
            const synced = upsertPublicCustomerAddress(slug, digits, {
              fullName: res.customer.name || undefined,
              address: {
                label: 'Casa',
                cep: digitsOnly(res.customer.cep || ''),
                street: res.customer.street.trim(),
                number: res.customer.number.trim(),
                complement: res.customer.complement?.trim() || undefined,
                neighborhood: (res.customer.neighborhood || '').trim(),
                city: (res.customer.city || '').trim(),
                state: (res.customer.state || '').trim().toUpperCase(),
              },
              setAsDefault: true,
            });
            setSavedAddresses((prev) =>
              mergeLookupAddresses(prev, synced.addresses, draftAddressLockedRef.current)
            );
            if (applyLookupAddr) {
              const def = synced.addresses.find((a) => a.isDefault) || synced.addresses[0];
              if (def) setSelectedAddressId(def.id);
            }
          }

          if (res.customer.name) {
            const activeVerified = getVerifiedPublicCustomer(slug);
            if (activeVerified) {
              const updatedVerified: VerifiedPublicCustomer = {
                ...activeVerified,
                fullName: res.customer.name,
                firstName: res.customer.name.trim().split(/\s+/)[0] || activeVerified.firstName,
              };
              saveVerifiedPublicCustomer(slug, updatedVerified);
              setVerifiedCustomer(updatedVerified);
            }
          }
          return true;
        }
        return false;
      } catch {
        return false;
      } finally {
        setLookingUpCustomer(false);
      }
    },
    [number, savedAddresses.length, slug, street]
  );

  // Load saved profile automatically when customer is already verified via Firebase Phone Auth
  useEffect(() => {
    const verified = getVerifiedPublicCustomer(slug);
    setVerifiedCustomer(verified);
    if (verified) {
      setCustomerPhone(verified.phoneFormatted);
      const localProfile = loadPublicCustomerProfile(slug, verified.phoneDigits);
      if (localProfile) {
        if (localProfile.fullName) setCustomerName(localProfile.fullName);
        setSavedAddresses(localProfile.addresses);
        const defAddr = getDefaultPublicCustomerAddress(slug, verified.phoneDigits);
        if (defAddr) {
          applySavedAddressToForm(defAddr);
        }
      }
      if (!localProfile?.fullName && (verified.fullName || verified.firstName)) {
        setCustomerName((prev) => prev || verified.fullName || verified.firstName || '');
      }
      // Com ?draft=, a hidratação do rascunho decide se ainda precisa desta busca.
      if (!localProfile?.addresses.length && !draftIdParam) {
        handleLookupCustomer(verified.phoneDigits);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const storeDefaultsAppliedRef = useRef(Boolean(stateStore));

  // Load official loyalty balance when customer is verified and store has loyalty enabled
  useEffect(() => {
    if (isTableMode || !slug || !verifiedCustomer || !store?.loyalty?.enabled) {
      setLoyaltyCard(null);
      setRedeemLoyaltyReward(false);
      return undefined;
    }

    let active = true;
    setLoyaltyLoading(true);
    getCustomerLoyaltyCardCf(slug)
      .then((res) => {
        if (!active) return;
        const card = res.card ?? null;
        setLoyaltyCard(card);
        if (!card || card.rewardsAvailable < 1) {
          setRedeemLoyaltyReward(false);
        }
      })
      .catch(() => {
        if (!active) return;
        setLoyaltyCard(null);
        setRedeemLoyaltyReward(false);
      })
      .finally(() => {
        if (active) setLoyaltyLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isTableMode, slug, store?.loyalty?.enabled, verifiedCustomer]);

  useEffect(() => {
    if (!store || storeDefaultsAppliedRef.current) return;
    storeDefaultsAppliedRef.current = true;
    if (!isTableMode && store.acceptOnlinePix && store.pixKey) {
      setPaymentChannel('online');
      setPaymentMethod('pix');
    } else if (store.paymentMethodsOnDelivery?.[0]) {
      setPaymentChannel('on_delivery');
      setPaymentMethod(store.paymentMethodsOnDelivery[0]);
    }
    if (!isTableMode) {
      if (store.acceptDelivery) {
        setDeliveryType('delivery');
      } else if (store.acceptPickup) {
        setDeliveryType('pickup');
      }
    }
  }, [isTableMode, store]);

  const applyDraft = (draft: OnlineOrderDraftPayload) => {
    if (!store) return;

    // Mesmo rascunho já aberto nesta aba: preserva as edições feitas na sacola.
    const alreadyInCart =
      cart.lines.length > 0 && readLinkedDraftId(slug, activeTableCode) === draft.draftId;
    if (!alreadyInCart) {
      cart.replaceLines(mapDraftToCartLines(draft, store.products));
    }
    saveLinkedDraftId(slug, activeTableCode, draft.draftId);
    setLinkedDraftId(draft.draftId);

    if (draft.customerName) setCustomerName(draft.customerName);
    if (draft.customerPhone) setCustomerPhone(formatPhoneBr(draft.customerPhone));
    if (draft.notes) setOrderNotes(draft.notes);

    const payment = resolveDraftPayment(draft.paymentMethod, store, isTableMode);
    if (payment) {
      setPaymentChannel(payment.channel);
      setPaymentMethod(payment.method);
    }

    if (isTableMode) return;

    const draftDeliveryType = resolveDraftDeliveryType(draft.deliveryType, store);
    if (draftDeliveryType) setDeliveryType(draftDeliveryType);

    if (draftDeliveryType !== 'delivery') return;

    const extracted = extractDraftDeliveryAddress(draft);
    if (!extracted.hasAddressData) return;

    draftAddressLockedRef.current = true;

    const applyDraftCoords = (addr: Pick<SavedCustomerAddress, 'street' | 'number' | 'neighborhood' | 'city' | 'state' | 'cep'>) => {
      const { lat, lng } = draft.customerAddressFields ?? {};
      if (typeof lat === 'number' && typeof lng === 'number') {
        setAddressCoords({ lat, lng });
        lastGeocodedQueryRef.current = buildAddressSearchQuery({
          street: addr.street,
          number: addr.number,
          neighborhood: addr.neighborhood,
          city: addr.city,
          state: addr.state,
          cep: digitsOnly(addr.cep),
        });
      } else {
        setAddressCoords(null);
      }
    };

    if (extracted.isComplete && extracted.savedAddress) {
      const address = extracted.savedAddress;
      setDraftAddressSeed(undefined);
      setSavedAddresses((prev) => {
        const isSaved = prev.some(
          (saved) =>
            saved.street === address.street &&
            saved.number === address.number &&
            (saved.complement || '') === (address.complement || '') &&
            saved.neighborhood === address.neighborhood &&
            saved.city === address.city
        );
        return isSaved ? prev : [address, ...prev];
      });
      applySavedAddressToForm(address);
      applyDraftCoords(address);
      return;
    }

    clearAddressFields();
    const { partialFields } = extracted;
    const seed = buildDraftAddressSeed(partialFields);
    setDraftAddressSeed(Object.keys(seed).length > 0 ? seed : undefined);
    if (partialFields.cep) setCep(formatCep(partialFields.cep));
    if (partialFields.street) setStreet(partialFields.street);
    if (partialFields.number) setNumber(partialFields.number);
    if (partialFields.complement) setComplement(partialFields.complement);
    else if (partialFields.reference) setComplement(`Ref.: ${partialFields.reference}`);
    if (partialFields.neighborhood) setNeighborhood(partialFields.neighborhood);
    if (partialFields.city) setCity(partialFields.city);
    if (partialFields.state) setState(partialFields.state);
    applyDraftCoords({
      street: partialFields.street || '',
      number: partialFields.number || '',
      neighborhood: partialFields.neighborhood || '',
      city: partialFields.city || '',
      state: partialFields.state || '',
      cep: partialFields.cep || '',
    });
  };

  const storeReady = Boolean(store);

  useEffect(() => {
    if (!storeReady || !draftIdParam) return undefined;
    let active = true;

    const hydrateDraft = async () => {
      const draft = await getOnlineOrderDraftCf(slug, draftIdParam).catch(() => null);
      if (!active) return;

      // Completa com o cadastro o que o rascunho não trouxe; os dados do rascunho prevalecem.
      const verified = getVerifiedPublicCustomer(slug);
      const deliveryAddress = draft ? extractDraftDeliveryAddress(draft) : null;
      const isComplete = Boolean(draft?.customerName && deliveryAddress?.isComplete);
      if (
        verified &&
        !isComplete &&
        !loadPublicCustomerProfile(slug, verified.phoneDigits)?.addresses.length
      ) {
        await handleLookupCustomer(verified.phoneDigits);
        if (!active) return;
      }

      if (draft) {
        applyDraft(draft);
        const notice = deliveryAddress?.incompleteNotice;
        setDraftResult({
          id: draftIdParam,
          draft:
            notice && !draft.warnings.includes(notice)
              ? { ...draft, warnings: [...draft.warnings, notice] }
              : draft,
        });
      } else {
        setDraftResult({ id: draftIdParam, draft });
      }
    };

    hydrateDraft();
    return () => {
      active = false;
    };
    // Roda uma vez por rascunho: atualizações da vitrine não podem sobrescrever edições do cliente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, draftIdParam, storeReady]);

  // Sacola esvaziada: o próximo pedido não tem mais relação com o rascunho.
  useEffect(() => {
    if (!linkedDraftId || hydratingDraft || cart.lines.length > 0) return;
    clearLinkedDraftId(slug, activeTableCode);
    setLinkedDraftId(null);
  }, [activeTableCode, cart.lines.length, hydratingDraft, linkedDraftId, slug]);

  useEffect(() => {
    if (storeError && store) {
      toast.error(getFirebaseErrorMessage(storeError, t('publicStore.loadError')));
    }
  }, [store, storeError, t]);

  const selectedSavedAddress = useMemo(() => {
    if (selectedAddressId) {
      const byId = savedAddresses.find((addr) => addr.id === selectedAddressId);
      if (byId) return byId;
    }
    return (
      savedAddresses.find(
        (addr) =>
          street.trim().toLowerCase() === addr.street.trim().toLowerCase() &&
          number.trim().toLowerCase() === addr.number.trim().toLowerCase()
      ) || null
    );
  }, [number, savedAddresses, selectedAddressId, street]);

  const hasResolvedAddress = Boolean(selectedSavedAddress || (street.trim() && number.trim()));
  const deliveryAreaMode = store?.deliveryArea?.mode || 'fixed';

  // Auto-geocode in radius mode when minimal address is filled
  useEffect(() => {
    if (isTableMode || deliveryType !== 'delivery' || deliveryAreaMode !== 'radius') {
      return undefined;
    }
    const cleanStreet = street.trim();
    const cleanCity = city.trim();
    const cleanNb = neighborhood.trim();
    if (cleanStreet.length < 3 || (!cleanCity && !cleanNb)) {
      return undefined;
    }
    const query = buildAddressSearchQuery({
      street: cleanStreet,
      number: number.trim(),
      neighborhood: cleanNb,
      city: cleanCity,
      state: state.trim(),
      cep: digitsOnly(cep),
    });
    if (!query || query === lastGeocodedQueryRef.current) {
      return undefined;
    }
    const timer = setTimeout(async () => {
      lastGeocodedQueryRef.current = query;
      setGeocodingAddress(true);
      try {
        const res = await geocodeAddressBrazil(query);
        if (res) {
          setAddressCoords({ lat: res.lat, lng: res.lng });
        } else {
          setAddressCoords(null);
        }
      } finally {
        setGeocodingAddress(false);
      }
    }, 650);
    return () => clearTimeout(timer);
  }, [isTableMode, deliveryType, deliveryAreaMode, street, number, neighborhood, city, state, cep]);

  const deliveryQuote = useMemo(() => {
    if (isTableMode || deliveryType !== 'delivery') {
      return {
        deliverable: true,
        fee: 0,
        estimatedMinutes: store?.estimatedMinutes || 40,
      };
    }
    return resolveDeliveryQuote(
      store?.deliveryArea,
      Number(store?.deliveryFee || 0),
      Number(store?.estimatedMinutes || 40),
      {
        lat: addressCoords?.lat,
        lng: addressCoords?.lng,
        neighborhood,
        city,
      }
    );
  }, [
    isTableMode,
    deliveryType,
    store?.deliveryArea,
    store?.deliveryFee,
    store?.estimatedMinutes,
    addressCoords,
    neighborhood,
    city,
  ]);

  const deliveryFee =
    !isTableMode && deliveryType === 'delivery' ? Number(deliveryQuote.fee || 0) : 0;
  const loyaltyRewardsAvailable = !isTableMode ? Math.max(0, loyaltyCard?.rewardsAvailable ?? 0) : 0;
  const loyaltyRewardPreview = useMemo(
    () => calculateClientRewardDiscount(store?.loyalty, cart.subtotal),
    [cart.subtotal, store?.loyalty]
  );
  const canApplyLoyaltyReward =
    !isTableMode && redeemLoyaltyReward && loyaltyRewardsAvailable >= 1;
  const appliedLoyaltyDiscount = canApplyLoyaltyReward ? loyaltyRewardPreview.discountAmount : 0;
  const total = Math.max(
    0,
    Math.round((cart.subtotal + deliveryFee - appliedLoyaltyDiscount) * 100) / 100
  );
  const isBelowMinOrder = Boolean(
    store?.minOrderAmount && store.minOrderAmount > 0 && cart.subtotal < store.minOrderAmount
  );

  const deliveryFeeResolved =
    isTableMode ||
    deliveryType === 'pickup' ||
    deliveryAreaMode === 'fixed' ||
    (hasResolvedAddress &&
      !geocodingAddress &&
      deliveryQuote.deliverable &&
      Boolean(addressCoords || deliveryQuote.matchedLabel));

  const deliveryOutOfArea = Boolean(
    !isTableMode &&
      deliveryType === 'delivery' &&
      deliveryAreaMode !== 'fixed' &&
      !geocodingAddress &&
      !deliveryQuote.deliverable &&
      (hasResolvedAddress || street.trim().length >= 3 || neighborhood.trim().length >= 2)
  );

  const deliveryAreaMessage = useMemo(() => {
    if (deliveryOutOfArea) {
      if (deliveryQuote.reason === 'outside_radius') {
        return `Endereço a ~${deliveryQuote.distanceKm?.toFixed(1)} km — fora do raio máximo de entrega (${getMaxActiveRadiusKm(store?.deliveryArea)} km).`;
      }
      if (deliveryQuote.reason === 'neighborhood_not_served') {
        return 'O bairro informado está fora da área de entrega desta loja.';
      }
      return 'Informe rua, número e cidade válidos para confirmarmos a área de entrega.';
    }
    const parts: string[] = [];
    if (deliveryQuote.distanceKm != null) {
      parts.push(`~${deliveryQuote.distanceKm.toFixed(1)} km`);
    }
    if (deliveryQuote.matchedLabel) {
      parts.push(deliveryQuote.matchedLabel);
    }
    if (deliveryQuote.estimatedMinutes) {
      parts.push(`~${deliveryQuote.estimatedMinutes} min`);
    }
    return parts.join(' • ') || undefined;
  }, [
    deliveryOutOfArea,
    deliveryQuote.distanceKm,
    deliveryQuote.estimatedMinutes,
    deliveryQuote.matchedLabel,
    deliveryQuote.reason,
    store?.deliveryArea,
  ]);

  const upsellProducts = useMemo(
    () =>
      selectSmartUpsellProducts({
        products: store?.products || [],
        cartLines: cart.lines,
        complementGroups: store?.complementGroups || [],
        limit: 8,
      }),
    [cart.lines, store?.complementGroups, store?.products]
  );

  const paymentLabel = useMemo(() => {
    if (!isTableMode && paymentChannel === 'online' && paymentMethod === 'pix') {
      return 'PIX Online';
    }
    return PAYMENT_METHOD_CONFIG[paymentMethod]?.label || 'Pagamento na entrega';
  }, [isTableMode, paymentChannel, paymentMethod]);

  const fallbackAddressLine = useMemo(() => {
    if (isTableMode) return `Mesa ${activeTableCode}`;
    if (!street.trim() || !number.trim()) return undefined;
    return [
      `${street.trim()}, nº ${number.trim()}${complement.trim() ? ` (${complement.trim()})` : ''}`,
      neighborhood.trim(),
      [city.trim(), state.trim().toUpperCase()].filter(Boolean).join(' - '),
      cep ? `CEP: ${formatCep(cep)}` : '',
    ]
      .filter(Boolean)
      .join(' - ');
  }, [activeTableCode, cep, city, complement, isTableMode, neighborhood, number, state, street]);

  const clearFieldError = (field: CheckoutFieldName) => {
    if (formErrors[field]) {
      setFormErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const handleBackToMenu = () => {
    navigate(paths.publicStore.root(slug));
  };

  const handleBackStep = () => {
    if (activeStep > 0) {
      setActiveStep((prev) => (prev - 1) as 0 | 1 | 2 | 3);
    } else {
      handleBackToMenu();
    }
  };

  const handleQuickAddProduct = (product: PublicStorefrontProduct) => {
    cart.addLine(product, 1);
    trackAddToCart(slug, product.id, 1);
    toast.success(`${product.name} adicionado à sacola!`);
  };

  const handleOpenEditNotes = (line: PublicCartLine) => {
    setEditingLine(line);
    setEditingLineNotes(line.notes || '');
  };

  const handleSaveLineNotes = () => {
    if (!editingLine) return;
    cart.updateLine(
      editingLine.lineKey || editingLine.productId,
      editingLine.qty,
      editingLineNotes.trim() || undefined,
      editingLine.complements
    );
    setEditingLine(null);
    toast.success('Observação atualizada!');
  };

  const handlePhoneChange = (raw: string) => {
    const formatted = formatPhoneBr(raw);
    setCustomerPhone(formatted);
    clearFieldError('customerPhone');

    if (isCompletePhoneBr(formatted)) {
      const digits = digitsOnly(formatted);
      const localProfile = loadPublicCustomerProfile(slug, digits);
      if (localProfile) {
        if (localProfile.fullName && !customerName.trim()) {
          setCustomerName(localProfile.fullName);
        }
        if (localProfile.addresses.length > 0) {
          const applyLookupAddr = shouldApplyLookupAddress({
            source: 'local_profile',
            draftAddressLocked: draftAddressLockedRef.current,
            hasSavedAddresses: savedAddresses.length > 0,
          });
          if (applyLookupAddr) {
            setSavedAddresses(localProfile.addresses);
            const defAddr = getDefaultPublicCustomerAddress(slug, digits);
            if (defAddr) applySavedAddressToForm(defAddr);
          } else if (draftAddressLockedRef.current) {
            setSavedAddresses((prev) => mergeLookupAddresses(prev, localProfile.addresses, true));
          }
        }
      } else if (digits !== lastLookedUpDigitsRef.current) {
        handleLookupCustomer(digits);
      }
    }
  };

  const handleSelectSavedAddress = useCallback(
    (addr: SavedCustomerAddress) => {
      draftAddressLockedRef.current = false;
      setDraftAddressSeed(undefined);
      applySavedAddressToForm(addr);
    },
    [applySavedAddressToForm]
  );

  const handleSaveAddressFromDialog = (draft: CheckoutAddressDraft) => {
    draftAddressLockedRef.current = false;
    setDraftAddressSeed(undefined);

    const phoneDigits = digitsOnly(customerPhone);
    const normalizedDraft = {
      id: draft.id,
      label: draft.label,
      cep: digitsOnly(draft.cep),
      street: draft.street.trim(),
      number: draft.number.trim(),
      complement: draft.complement?.trim() || undefined,
      neighborhood: draft.neighborhood.trim(),
      city: draft.city.trim(),
      state: draft.state.trim().toUpperCase(),
    };

    if (phoneDigits) {
      const profile = upsertPublicCustomerAddress(slug, customerPhone.trim(), {
        fullName: customerName.trim(),
        address: normalizedDraft,
        setAsDefault: savedAddresses.length === 0 || Boolean(draft.isDefault),
      });
      setSavedAddresses(profile.addresses);
      const saved =
        (draft.id ? profile.addresses.find((a) => a.id === draft.id) : undefined) ||
        profile.addresses.find(
          (addr) =>
            addr.street.trim().toLowerCase() === normalizedDraft.street.toLowerCase() &&
            addr.number.trim().toLowerCase() === normalizedDraft.number.toLowerCase()
        ) ||
        profile.addresses[profile.addresses.length - 1];
      if (saved) applySavedAddressToForm(saved);
    } else {
      const newAddr: SavedCustomerAddress = {
        ...normalizedDraft,
        id: normalizedDraft.id || `addr-${Date.now()}`,
        isDefault: savedAddresses.length === 0 || Boolean(draft.isDefault),
      };
      setSavedAddresses((prev) => {
        const exists = prev.some((a) => a.id === newAddr.id);
        return exists ? prev.map((a) => (a.id === newAddr.id ? newAddr : a)) : [newAddr, ...prev];
      });
      applySavedAddressToForm(newAddr);
    }

    if (typeof draft.lat === 'number' && typeof draft.lng === 'number') {
      setAddressCoords({ lat: draft.lat, lng: draft.lng });
      lastGeocodedQueryRef.current = buildAddressSearchQuery({
        street: normalizedDraft.street,
        number: normalizedDraft.number,
        neighborhood: normalizedDraft.neighborhood,
        city: normalizedDraft.city,
        state: normalizedDraft.state,
        cep: normalizedDraft.cep,
      });
    }

    setEditingAddress(null);
    toast.success(draft.id ? 'Endereço atualizado' : 'Endereço salvo');
  };

  const handleOpenAddAddress = () => {
    setEditingAddress(null);
    setAddressDialogInitialMode('create');
    setAddressModalOpen(true);
  };

  const handleEditSavedAddress = (addr: SavedCustomerAddress) => {
    setEditingAddress(addr);
    setAddressDialogInitialMode('create');
    setAddressModalOpen(true);
  };

  const handleDeleteSavedAddress = (addrId: string) => {
    const phoneDigits = digitsOnly(customerPhone);
    let nextAddresses: SavedCustomerAddress[];

    if (phoneDigits) {
      const updated = removePublicCustomerAddress(slug, phoneDigits, addrId);
      nextAddresses = updated?.addresses ?? savedAddresses.filter((a) => a.id !== addrId);
    } else {
      nextAddresses = savedAddresses.filter((a) => a.id !== addrId);
    }

    setSavedAddresses(nextAddresses);

    if (selectedAddressId === addrId) {
      draftAddressLockedRef.current = false;
      const nextDefault = nextAddresses.find((a) => a.isDefault) || nextAddresses[0];
      if (nextDefault) {
        applySavedAddressToForm(nextDefault);
      } else {
        clearAddressFields();
      }
    }

    toast.success('Endereço removido');
  };

  const submitOrderAfterVerification = async () => {
    if (!store) return;

    const fullAddress =
      !isTableMode && deliveryType === 'delivery'
        ? `${street.trim()}, nº ${number.trim()}${
            complement.trim() ? ` (${complement.trim()})` : ''
          } - ${neighborhood.trim()}${city.trim() ? `, ${city.trim()}` : ''}${
            state.trim() ? ` - ${state.trim()}` : ''
          }${cep ? ` - CEP: ${formatCep(cep)}` : ''}`
        : undefined;

    let finalNotes = orderNotes.trim();
    if (paymentChannel === 'on_delivery' && paymentMethod === 'cash' && cashChangeFor.trim()) {
      finalNotes = finalNotes
        ? `${finalNotes} | Troco para: R$ ${cashChangeFor.trim()}`
        : `Troco para: R$ ${cashChangeFor.trim()}`;
    }

    setSubmitting(true);
    try {
      const result = await placeOnlineOrderCf({
        slug,
        items: cart.lines.map((l) => ({
          productId: l.productId,
          qty: l.qty,
          unitPrice: l.unitPrice,
          ...(l.complements?.length
            ? {
                complements: l.complements.map((c) => ({
                  groupId: c.groupId,
                  optionId: c.optionId,
                  qty: c.qty,
                })),
              }
            : {}),
          notes: l.notes,
        })),
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerAddress: fullAddress,
        customerAddressFields:
          !isTableMode && deliveryType === 'delivery'
            ? {
                cep: digitsOnly(cep),
                street: street.trim(),
                number: number.trim(),
                complement: complement.trim(),
                neighborhood: neighborhood.trim(),
                city: city.trim(),
                state: state.trim().toUpperCase(),
                lat: addressCoords?.lat,
                lng: addressCoords?.lng,
              }
            : undefined,
        deliveryType: isTableMode ? 'table' : deliveryType,
        tableCode: isTableMode ? activeTableCode : undefined,
        paymentMethod,
        paymentChannel: isTableMode ? 'on_delivery' : paymentChannel,
        scheduledFor: !isTableMode && scheduleMode === 'scheduled' ? scheduledFor : undefined,
        notes: finalNotes || undefined,
        origin: typeof window !== 'undefined' ? window.location.origin : undefined,
        utm: readStoredUtm(slug),
        draftId: linkedDraftId || undefined,
        redeemLoyaltyReward: canApplyLoyaltyReward ? true : undefined,
      });

      try {
        localStorage.setItem(`onlineStore:customerPhone:${slug}`, customerPhone.trim());
        if (fullAddress) {
          localStorage.setItem(`onlineStore:customerAddress:${slug}`, fullAddress);
        }
        const firstName = customerName.trim().split(/\s+/)[0] || '';
        if (firstName && customerPhone.trim()) {
          localStorage.setItem(
            `onlineStore:customerIdentity:${slug}`,
            JSON.stringify({
              phone: customerPhone.trim(),
              firstName,
              fullName: customerName.trim(),
            })
          );
        }
        const activeVerified = getVerifiedPublicCustomer(slug);
        if (activeVerified) {
          saveVerifiedPublicCustomer(slug, {
            ...activeVerified,
            firstName: firstName || activeVerified.firstName,
            fullName: customerName.trim() || activeVerified.fullName,
          });
        }
        if (!isTableMode && deliveryType === 'delivery' && street.trim() && number.trim()) {
          upsertPublicCustomerAddress(slug, customerPhone.trim(), {
            fullName: customerName.trim(),
            address: {
              id: selectedSavedAddress?.id,
              label: selectedSavedAddress?.label || 'Casa',
              cep: digitsOnly(cep),
              street: street.trim(),
              number: number.trim(),
              complement: complement.trim() || undefined,
              neighborhood: neighborhood.trim(),
              city: city.trim(),
              state: state.trim().toUpperCase(),
            },
            setAsDefault: true,
          });
        }
      } catch {
        // ignore storage error
      }

      saveRecentReorderEntry(slug, {
        id: result.orderId || `local-${Date.now()}`,
        createdAt: new Date().toISOString(),
        total: cart.subtotal,
        items: cart.lines.map((l) => ({
          productId: l.productId,
          name: l.name,
          qty: l.qty,
          unitPrice: l.unitPrice,
          imageUrl: l.imageUrl,
          complements: l.complements,
          notes: l.notes,
        })),
      });

      clearLinkedDraftId(slug, activeTableCode);
      cart.clear();
      navigate(paths.publicStore.order(slug, result.orderId), {
        state: {
          code: result.code,
          whatsapp: store.whatsapp,
          googleReviewUrl: store.googleReviewUrl,
        },
      });
    } catch (error) {
      const isDraftConfirmed =
        error instanceof Error && error.message.includes('draft_already_confirmed');
      toast.error(
        isDraftConfirmed
          ? t('publicStore.aiDraft.alreadyConfirmed')
          : getFirebaseErrorMessage(error, t('publicStore.placeError'))
      );
      refreshStorefront({ silent: true });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitOrder = async () => {
    if (!store?.isOpen) {
      toast.error('A loja está fechada no momento.');
      return;
    }
    if (isBelowMinOrder && store.minOrderAmount) {
      toast.error(
        `O valor mínimo para pedidos nesta loja é de ${fCurrency(store.minOrderAmount)}.`
      );
      return;
    }

    const validation = validateCheckoutForm({
      isTableMode,
      deliveryType,
      customerPhone,
      customerName,
      cep,
      street,
      number,
      neighborhood,
      city,
      state,
    });

    if (!validation.valid) {
      setFormErrors(validation.errors);
      const firstMsg = validation.firstErrorField
        ? validation.errors[validation.firstErrorField]
        : undefined;
      toast.error(firstMsg || 'Preencha corretamente os campos obrigatórios.');
      setActiveStep(1);
      return;
    }

    setFormErrors({});

    if (!isTableMode && deliveryType === 'delivery') {
      if (geocodingAddress) {
        toast.info('Aguarde a validação da área de entrega...');
        return;
      }
      if (!deliveryQuote.deliverable) {
        toast.error(
          deliveryAreaMessage || 'Este endereço está fora da área de entrega desta loja.'
        );
        setActiveStep(1);
        return;
      }
    }

    if (!isTableMode && scheduleMode === 'scheduled') {
      const schedErr = validateSchedulingSelection('scheduled', scheduledFor);
      if (schedErr) {
        setSchedulingError(schedErr);
        toast.error(schedErr);
        setActiveStep(1);
        return;
      }
    }

    // Identificação e registro seguro via Firebase Phone Auth (apenas para pedidos online — nunca no modo Mesa)
    if (!isTableMode && !isPhoneVerifiedForSlug(slug, customerPhone)) {
      setSubmitAfterVerify(true);
      setPhoneVerifyOpen(true);
      return;
    }

    await submitOrderAfterVerification();
  };

  const handleNextStep = () => {
    if (activeStep === 0) {
      if (cart.lines.length === 0) {
        toast.error('Sua sacola está vazia.');
        return;
      }
      if (isBelowMinOrder && store?.minOrderAmount) {
        toast.error(
          `O valor mínimo para pedidos nesta loja é de ${fCurrency(store.minOrderAmount)}.`
        );
        return;
      }
      setActiveStep(1);
      return;
    }

    if (activeStep === 1) {
      if (!isTableMode && deliveryType === 'delivery' && !hasResolvedAddress) {
        toast.error('Adicione ou selecione um endereço de entrega.');
        return;
      }

      const validation = validateCheckoutForm({
        isTableMode,
        deliveryType,
        customerPhone,
        customerName,
        cep,
        street,
        number,
        neighborhood,
        city,
        state,
      });

      if (!validation.valid) {
        setFormErrors(validation.errors);
        const firstMsg = validation.firstErrorField
          ? validation.errors[validation.firstErrorField]
          : undefined;
        toast.error(firstMsg || 'Preencha corretamente os campos obrigatórios.');
        return;
      }

      setFormErrors({});

      if (!isTableMode && deliveryType === 'delivery') {
        if (geocodingAddress) {
          toast.info('Aguarde a validação da área de entrega...');
          return;
        }
        if (deliveryOutOfArea || !deliveryQuote.deliverable) {
          toast.error(
            deliveryAreaMessage || 'Este endereço está fora da área de entrega desta loja.'
          );
          return;
        }
      }

      if (!isTableMode && scheduleMode === 'scheduled') {
        const schedErr = validateSchedulingSelection('scheduled', scheduledFor);
        if (schedErr) {
          setSchedulingError(schedErr);
          toast.error(schedErr);
          return;
        }
      }

      setSchedulingError(null);
      setEditingCustomerInfo(false);
      setActiveStep(2);
      return;
    }

    if (activeStep === 2) {
      if (paymentChannel === 'on_delivery' && paymentMethod === 'cash' && cashChangeFor.trim()) {
        const parsedChange = Number(cashChangeFor.trim().replace(',', '.'));
        if (!Number.isFinite(parsedChange) || parsedChange < total) {
          toast.error(
            `Informe um valor de troco igual ou superior ao total (${fCurrency(total)}).`
          );
          return;
        }
      }
      setActiveStep(3);
      return;
    }

    handleSubmitOrder();
  };

  const stepTitle = useMemo(() => {
    switch (activeStep) {
      case 0:
        return t('publicStore.checkoutSteps.bagTitle', { defaultValue: 'Sua sacola' });
      case 1:
        return isTableMode
          ? `Mesa ${activeTableCode}`
          : t('publicStore.checkoutSteps.deliveryTitle', {
              defaultValue: 'Entrega e agendamento',
            });
      case 2:
        return t('publicStore.checkoutSteps.paymentTitle', { defaultValue: 'Pagamento' });
      case 3:
      default:
        return t('publicStore.checkoutSteps.summaryTitle', { defaultValue: 'Resumo do pedido' });
    }
  }, [activeStep, activeTableCode, isTableMode, t]);

  const footerCtaLabel = useMemo(() => {
    switch (activeStep) {
      case 0:
        return t('publicStore.checkoutSteps.ctaAddress', {
          defaultValue: 'Continuar para Endereço',
        });
      case 1:
        return t('publicStore.checkoutSteps.ctaPayment', {
          defaultValue: 'Continuar para Pagamento',
        });
      case 2:
        return t('publicStore.checkoutSteps.ctaSummary', {
          defaultValue: 'Continuar para Resumo',
        });
      case 3:
      default:
        return `${t('publicStore.checkoutSteps.ctaFinish', { defaultValue: 'Finalizar Pedido' })} • ${fCurrency(total)}`;
    }
  }, [activeStep, t, total]);

  // --------------------------------------------------------------------
  // Loading (Skeleton) / Store not found
  // --------------------------------------------------------------------
  if (loading) {
    return <CheckoutSkeleton />;
  }

  if (!store) {
    const unavailable = Boolean(storeError) && !isPublicStorefrontNotFoundError(storeError);
    return (
      <Box
        sx={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          px: 3,
          textAlign: 'center',
          bgcolor: 'background.default',
        }}
      >
        <Iconify
          icon="solar:shop-2-bold-duotone"
          width={80}
          sx={{ color: 'text.disabled', mb: 2 }}
        />
        <Typography variant="h5" sx={{ mb: 1, fontWeight: 700 }}>
          {unavailable ? t('publicStore.unavailable') : t('publicStore.notFound')}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 440, mb: 2 }}>
          {unavailable ? t('publicStore.unavailableDesc') : t('publicStore.notFoundDesc')}
        </Typography>
        <Button variant="contained" onClick={handleBackToMenu}>
          {t('publicStore.backToMenu')}
        </Button>
      </Box>
    );
  }

  if (hydratingDraft) {
    return <CheckoutSkeleton />;
  }

  const isFooterDisabled =
    cart.itemCount === 0 ||
    (activeStep === 0 && isBelowMinOrder) ||
    (activeStep === 3 && (!store.isOpen || isBelowMinOrder));

  return (
    <Box sx={{ minHeight: '100vh', width: '100%', bgcolor: 'background.default', pb: 14 }}>
      {/* Sticky header bar */}
      <Box
        sx={{
          position: 'sticky',
          top: 0,
          zIndex: 1100,
          width: '100%',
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
            px: { xs: 1.5, sm: 3 },
            py: 1.25,
            minHeight: 56,
          }}
        >
          <IconButton
            aria-label="Voltar"
            onClick={handleBackStep}
            sx={{ color: 'text.primary' }}
          >
            <Iconify icon="eva:arrow-back-fill" width={22} />
          </IconButton>

          <Typography
            variant="subtitle1"
            noWrap
            sx={{ fontWeight: 700, textAlign: 'center', flex: 1, px: 1 }}
          >
            {stepTitle}
          </Typography>

          {activeStep === 0 && cart.lines.length > 0 ? (
            <Button
              size="small"
              color="inherit"
              onClick={cart.clear}
              sx={{ fontWeight: 600, minWidth: 40 }}
            >
              {t('publicStore.checkoutSteps.clear', { defaultValue: 'Limpar' })}
            </Button>
          ) : (
            <Box sx={{ width: 40, flexShrink: 0 }} />
          )}
        </Stack>
      </Box>

      {/* Main step content */}
      <Box
        sx={{
          maxWidth: PUBLIC_STORE_MAX_WIDTH,
          mx: 'auto',
          px: { xs: 2, sm: 3 },
          pt: { xs: 2, sm: 3 },
        }}
      >
        {draftResult && (
          <Alert
            severity={draftResult.draft ? 'info' : 'warning'}
            sx={{ mb: 2.5, maxWidth: 680, mx: 'auto', borderRadius: 1.5 }}
          >
            {draftResult.draft
              ? t('publicStore.aiDraft.banner')
              : t('publicStore.aiDraft.unavailable')}
            {Boolean(draftResult.draft?.warnings.length) && (
              <Box component="ul" sx={{ m: 0, mt: 0.75, pl: 2.5 }}>
                {draftResult.draft?.warnings.map((warning) => <li key={warning}>{warning}</li>)}
              </Box>
            )}
          </Alert>
        )}

        {cart.itemCount === 0 ? (
          <Card
            sx={{
              py: 8,
              px: 3,
              textAlign: 'center',
              maxWidth: 520,
              mx: 'auto',
              borderRadius: 2,
            }}
          >
            <Iconify
              icon="solar:bag-3-bold-duotone"
              width={64}
              sx={{ color: 'text.disabled', mb: 2 }}
            />
            <Typography variant="h6" sx={{ fontWeight: 700, mb: 1 }}>
              Sua sacola está vazia
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
              Adicione produtos do cardápio para finalizar o seu pedido.
            </Typography>
            <Button
              size="large"
              variant="contained"
              startIcon={<Iconify icon="eva:arrow-back-fill" />}
              onClick={handleBackToMenu}
            >
              Explorar cardápio
            </Button>
          </Card>
        ) : (
          <Box sx={{ maxWidth: 680, mx: 'auto' }}>
            {!store.isOpen && (
              <Alert severity="warning" sx={{ mb: 2.5, borderRadius: 1.5 }}>
                A loja está fechada no momento. Você pode revisar sua sacola, mas o envio de pedidos
                está temporariamente desativado.
              </Alert>
            )}

            {activeStep === 0 && (
              <CheckoutStepBag
                lines={cart.lines}
                upsellProducts={upsellProducts}
                subtotal={cart.subtotal}
                deliveryFee={deliveryFee}
                deliveryFeeResolved={deliveryFeeResolved}
                deliveryType={deliveryType}
                minOrderAmount={store.minOrderAmount}
                orderNotes={orderNotes}
                onChangeOrderNotes={setOrderNotes}
                onUpdateQty={cart.updateQty}
                onRemoveLine={cart.removeLine}
                onEditNotes={handleOpenEditNotes}
                onAddMoreItems={handleBackToMenu}
                onQuickAddProduct={handleQuickAddProduct}
              />
            )}

            {activeStep === 1 &&
              (isTableMode ? (
                <Card sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 2 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1.5 }}>
                    Identificação na Mesa {activeTableCode}
                  </Typography>
                  <Stack spacing={2}>
                    <TextField
                      fullWidth
                      label="Seu nome (identificação na mesa)"
                      placeholder="Ex: João da Silva"
                      value={customerName}
                      onChange={(e) => {
                        setCustomerName(e.target.value);
                        clearFieldError('customerName');
                      }}
                      error={Boolean(formErrors.customerName)}
                      helperText={formErrors.customerName}
                      required
                    />
                    <TextField
                      fullWidth
                      type="tel"
                      inputMode="tel"
                      label="Celular / WhatsApp (opcional)"
                      placeholder="(00) 00000-0000"
                      value={customerPhone}
                      onChange={(e) => handlePhoneChange(e.target.value)}
                      error={Boolean(formErrors.customerPhone)}
                      helperText={formErrors.customerPhone}
                    />
                  </Stack>
                </Card>
              ) : (
                <CheckoutStepDelivery
                  store={store}
                  isVerifiedCustomer={Boolean(verifiedCustomer && customerName.trim())}
                  showCustomerInfo={editingCustomerInfo}
                  customerName={customerName}
                  customerPhone={customerPhone}
                  lookingUpCustomer={lookingUpCustomer}
                  formErrors={formErrors}
                  onChangeCustomerName={(val) => {
                    setCustomerName(val);
                    clearFieldError('customerName');
                  }}
                  onChangeCustomerPhone={handlePhoneChange}
                  deliveryType={deliveryType}
                  onChangeDeliveryType={setDeliveryType}
                  savedAddresses={savedAddresses}
                  selectedAddressId={selectedSavedAddress?.id}
                  onSelectAddress={handleSelectSavedAddress}
                  onOpenAddAddress={handleOpenAddAddress}
                  onEditAddress={handleEditSavedAddress}
                  onDeleteAddress={handleDeleteSavedAddress}
                  deliveryFee={deliveryFee}
                  deliveryOutOfArea={deliveryOutOfArea}
                  deliveryAreaMessage={deliveryAreaMessage}
                  geocodingAddress={geocodingAddress}
                  scheduleMode={scheduleMode}
                  onChangeScheduleMode={(mode) => {
                    setScheduleMode(mode);
                    setSchedulingError(null);
                  }}
                  scheduledDateKey={scheduledDateKey}
                  onChangeScheduledDateKey={setScheduledDateKey}
                  scheduledFor={scheduledFor}
                  onChangeScheduledFor={(iso) => {
                    setScheduledFor(iso);
                    setSchedulingError(null);
                  }}
                  schedulingDays={schedulingDays}
                  schedulingSlots={schedulingSlots}
                  schedulingError={schedulingError}
                />
              ))}

            {activeStep === 2 && (
              <CheckoutStepPayment
                store={store}
                isTableMode={isTableMode}
                paymentChannel={paymentChannel}
                paymentMethod={paymentMethod}
                onSelectPayment={(channel, method) => {
                  setPaymentChannel(channel);
                  setPaymentMethod(method);
                }}
                cashChangeFor={cashChangeFor}
                onChangeCashChangeFor={setCashChangeFor}
                total={total}
              />
            )}

            {activeStep === 3 && (
              <CheckoutStepSummary
                store={store}
                isTableMode={isTableMode}
                lines={cart.lines}
                deliveryType={deliveryType}
                selectedAddress={isTableMode ? null : selectedSavedAddress}
                fallbackAddressLine={fallbackAddressLine}
                scheduleMode={isTableMode ? 'now' : scheduleMode}
                scheduledFor={isTableMode ? undefined : scheduledFor}
                paymentLabel={paymentLabel}
                cashChangeFor={
                  paymentChannel === 'on_delivery' && paymentMethod === 'cash'
                    ? cashChangeFor
                    : undefined
                }
                customerName={customerName}
                customerPhone={customerPhone}
                orderNotes={orderNotes}
                subtotal={cart.subtotal}
                deliveryFee={deliveryFee}
                total={total}
                loyaltyRewardsAvailable={loyaltyRewardsAvailable}
                redeemLoyaltyReward={canApplyLoyaltyReward}
                onToggleRedeemLoyalty={setRedeemLoyaltyReward}
                loyaltyDiscountAmount={loyaltyRewardPreview.discountAmount}
                loyaltyRewardLabel={loyaltyRewardPreview.label}
                loyaltyLoading={loyaltyLoading}
                onGoToStep={(step, sectionKey) => {
                  if (sectionKey === 'customer') {
                    setEditingCustomerInfo(true);
                  }
                  setActiveStep(step);
                }}
              />
            )}
          </Box>
        )}
      </Box>

      {/* Fixed 4-dot stepper footer */}
      {cart.itemCount > 0 && (
        <CheckoutStepperFooter
          activeStep={activeStep}
          ctaLabel={footerCtaLabel}
          confirmAriaLabel={
            isTableMode
              ? t('publicStore.checkoutSteps.confirmTableAria', {
                  table: activeTableCode,
                  label: footerCtaLabel,
                })
              : t('publicStore.checkoutSteps.confirmAria', { label: footerCtaLabel })
          }
          loading={activeStep === 3 && submitting}
          disabled={isFooterDisabled}
          onClick={handleNextStep}
        />
      )}

      {/* Item notes edit dialog */}
      <Dialog
        open={Boolean(editingLine)}
        onClose={() => setEditingLine(null)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Observação do item</DialogTitle>
        <DialogContent>
          {editingLine && (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
              {editingLine.name}
            </Typography>
          )}
          <TextField
            autoFocus
            fullWidth
            multiline
            minRows={3}
            placeholder="Ex: Sem granola, mandar colher..."
            value={editingLineNotes}
            onChange={(e) => setEditingLineNotes(e.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button color="inherit" onClick={() => setEditingLine(null)}>
            Cancelar
          </Button>
          <Button variant="contained" onClick={handleSaveLineNotes}>
            Salvar
          </Button>
        </DialogActions>
      </Dialog>

      {/* Phone verification dialog */}
      <PublicPhoneVerifyDialog
        open={phoneVerifyOpen}
        slug={slug}
        phone={customerPhone}
        customerName={customerName}
        title={submitAfterVerify ? 'Confirme seu celular para finalizar' : 'Autentique seu celular'}
        subtitle={
          submitAfterVerify
            ? `Enviamos um código SMS de 6 dígitos para ${customerPhone}. Após digitar os números, seu pedido será confirmado automaticamente.`
            : `Enviamos um código SMS de 6 dígitos para ${customerPhone}. Após validar, liberaremos seus dados cadastrados.`
        }
        onClose={() => {
          setPhoneVerifyOpen(false);
          setSubmitAfterVerify(false);
        }}
        onVerified={async (verified) => {
          setPhoneVerifyOpen(false);
          setVerifiedCustomer(verified);
          setCustomerPhone(verified.phoneFormatted);

          const localProfile = loadPublicCustomerProfile(slug, verified.phoneDigits);
          let hasExistingAccount = false;

          if (localProfile) {
            if (localProfile.fullName && !customerName.trim()) {
              setCustomerName(localProfile.fullName);
              hasExistingAccount = true;
            }
            if (localProfile.addresses.length > 0) {
              const applyLookupAddr = shouldApplyLookupAddress({
                source: 'local_profile',
                draftAddressLocked: draftAddressLockedRef.current,
                hasSavedAddresses: savedAddresses.length > 0,
              });
              if (applyLookupAddr) {
                setSavedAddresses(localProfile.addresses);
                const defAddr = getDefaultPublicCustomerAddress(slug, verified.phoneDigits);
                if (defAddr) applySavedAddressToForm(defAddr);
                hasExistingAccount = true;
              } else if (draftAddressLockedRef.current) {
                setSavedAddresses((prev) =>
                  mergeLookupAddresses(prev, localProfile.addresses, true)
                );
                hasExistingAccount = true;
              }
            }
          }

          if (!hasExistingAccount && !customerName.trim()) {
            hasExistingAccount = await handleLookupCustomer(verified.phoneDigits);
          }

          if (hasExistingAccount) {
            toast.success('Conta identificada! Seus dados foram carregados.');
          } else {
            toast.info('Celular verificado!');
          }

          if (submitAfterVerify) {
            setSubmitAfterVerify(false);
            if (hasExistingAccount || customerName.trim()) {
              submitOrderAfterVerification();
            }
          }
        }}
      />

      {/* Address create/edit dialog */}
      <CheckoutAddressPickerDialog
        open={addressModalOpen}
        onClose={() => {
          setAddressModalOpen(false);
          setEditingAddress(null);
        }}
        addresses={savedAddresses}
        selectedId={selectedSavedAddress?.id}
        initialMode={addressDialogInitialMode}
        editingAddress={editingAddress}
        initialNewAddress={draftAddressSeed}
        onSelect={handleSelectSavedAddress}
        onCreate={handleSaveAddressFromDialog}
      />
    </Box>
  );
}
