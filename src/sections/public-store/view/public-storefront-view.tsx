import type {
  TableAttentionResult,
  PublicStorefrontProduct,
  PublicTableSessionStatus,
} from 'src/api/firestore/online-orders';

import { computeTableSessionTotals } from '@erp/core';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { useRef, useMemo, useState, useEffect, useCallback, useDeferredValue } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Badge from '@mui/material/Badge';
import Drawer from '@mui/material/Drawer';
import Button from '@mui/material/Button';
import Avatar from '@mui/material/Avatar';
import Divider from '@mui/material/Divider';
import Tooltip from '@mui/material/Tooltip';
import MenuList from '@mui/material/MenuList';
import MenuItem from '@mui/material/MenuItem';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import ButtonBase from '@mui/material/ButtonBase';
import { alpha, useTheme } from '@mui/material/styles';
import useMediaQuery from '@mui/material/useMediaQuery';
import BottomNavigation from '@mui/material/BottomNavigation';
import BottomNavigationAction from '@mui/material/BottomNavigationAction';

import { paths } from 'src/routes/paths';

import { formatCep } from 'src/utils/br-docs';
import { fCurrency } from 'src/utils/format-number';
import { getFirebaseErrorMessage } from 'src/utils/firebase-error';
import { normalizeSearchText } from 'src/utils/smart-product-search';

import { useTranslate } from 'src/locales';
import { varAlpha } from 'src/theme/styles';
import { AvatarShape } from 'src/assets/illustrations';
import {
  placeOnlineOrderCf,
  claimTableSessionCf,
  requestTableAttentionCf,
  getPublicTableSessionStatusCf,
} from 'src/api/firestore/online-orders';

import { Image } from 'src/components/image';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { usePopover, CustomPopover } from 'src/components/custom-popover';
import { PwaInstallButton } from 'src/components/pwa-install-button/pwa-install-button';
import { PaymentMethodIcon, PaymentBrandLogos } from 'src/components/payment-method-icon';

import { readStoredUtm } from '../public-utm';
import { usePublicCart } from '../public-cart-context';
import { buildProductSlug } from '../public-product-slug';
import { useStorefrontWebMcp } from '../use-storefront-webmcp';
import { StorefrontSkeleton } from '../public-store-skeletons';
import { PublicStoreSearchBar } from '../public-store-search-bar';
import { StorefrontProductCard } from '../storefront-product-card';
import { usePublicStorefront } from '../public-storefront-context';
import { PublicTableOrderDialog } from '../public-table-order-dialog';
import { PublicTableClaimDialog } from '../public-table-claim-dialog';
import { PublicTableTrackerDrawer } from '../public-table-tracker-drawer';
import { StorefrontReorderCarousel } from '../storefront-reorder-carousel';
import { StorefrontBestSellersCarousel } from '../storefront-best-sellers-carousel';
import { PublicStoreSeoHead, buildStoreSharePayload } from '../public-store-seo-head';
import {
  trackMenuView,
  trackAddToCart,
  trackCheckoutStart,
} from '../public-telemetry';
import {
  PublicWaiterActionSheet,
  PublicWaiterTriggerButton,
} from '../public-waiter-action-sheet';
import {
  getVerifiedPublicCustomer,
  type VerifiedPublicCustomer,
} from '../public-customer-phone-auth';
import {
  reconcileReorderEntry,
  saveRecentReorderEntry,
  loadRecentReorderEntries,
  type ReconciledReorderEntry,
} from '../public-reorder-storage';
import {
  CLOSED_REASON_KEY,
  getStoreOpenStatus,
  PAYMENT_METHOD_CONFIG,
  PUBLIC_STORE_MAX_WIDTH,
  getBannerDesktopAspectRatio,
  saveStorefrontScrollPosition,
  consumeStorefrontScrollPosition,
  isPublicStorefrontNotFoundError,
} from '../public-store-helpers';

// ----------------------------------------------------------------------

type SavedTableRequester = {
  firstName: string;
  phone: string;
  claimToken: string;
};

function firebaseErrorCode(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  return String((error as { code?: string }).code || '');
}

function isResourceExhaustedError(error: unknown): boolean {
  const code = firebaseErrorCode(error);
  const message = error instanceof Error ? error.message : String(error || '');
  return code.includes('resource-exhausted') || message.includes('resource-exhausted');
}

function isAlreadyClaimedError(error: unknown): boolean {
  const code = firebaseErrorCode(error);
  return code.includes('already-exists');
}

export function PublicStorefrontView() {
  const { slug = '', tableCode = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslate('common');
  const cart = usePublicCart();

  const { store, loading, error: storeError } = usePublicStorefront(slug);
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [reorderVersion, setReorderVersion] = useState(0);

  // Perfil da Loja Drawer, Conta do Usuário Autenticado, Compartilhamento e Dropdown de Categorias
  const [profileOpen, setProfileOpen] = useState(false);
  const [verifiedCustomer, setVerifiedCustomer] = useState<VerifiedPublicCustomer | null>(() =>
    getVerifiedPublicCustomer(slug)
  );
  const sharePopover = usePopover();
  const categoryMenuPopover = usePopover();

  const trackedMenuSlugRef = useRef<string | null>(null);

  useEffect(() => {
    setVerifiedCustomer(getVerifiedPublicCustomer(slug));
  }, [slug]);

  useEffect(() => {
    if (!slug || !store || trackedMenuSlugRef.current === slug) return;
    trackedMenuSlugRef.current = slug;
    trackMenuView(slug);
  }, [slug, store]);

  // Modo Mesa (QR Code exclusivo — sem checkout, envia direto para Em Preparo no Kanban)
  const isTableMode = Boolean(tableCode);
  const tableDisplayNumber = tableCode.replace(/^mesa-/i, '') || tableCode;
  const [tableStatus, setTableStatus] = useState<PublicTableSessionStatus | null>(null);
  const [tableRefreshing, setTableRefreshing] = useState(false);
  const [tableOrderDialogOpen, setTableOrderDialogOpen] = useState(false);
  const [tableTrackerOpen, setTableTrackerOpen] = useState(false);
  const [tableClaimOpen, setTableClaimOpen] = useState(false);
  const [tableClaimSubmitting, setTableClaimSubmitting] = useState(false);
  const [waiterSheetOpen, setWaiterSheetOpen] = useState(false);
  const [callingWaiterBanner, setCallingWaiterBanner] = useState(false);
  const [tableSubmitting, setTableSubmitting] = useState(false);

  const tableRequesterStorageKey = `erp.publicTableRequester.${slug}.${tableCode}`;
  const [savedTableRequester, setSavedTableRequester] = useState<SavedTableRequester>(() => {
    try {
      const raw = window.localStorage.getItem(`erp.publicTableRequester.${slug}.${tableCode}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          firstName: String(parsed.firstName || ''),
          phone: String(parsed.phone || ''),
          claimToken: String(parsed.claimToken || ''),
        };
      }
    } catch {
      // ignore storage errors
    }
    return { firstName: '', phone: '', claimToken: '' };
  });
  const savedTableRequesterRef = useRef(savedTableRequester);
  savedTableRequesterRef.current = savedTableRequester;
  const tableStatusRef = useRef<PublicTableSessionStatus | null>(null);

  const persistTableRequester = useCallback(
    (next: { firstName?: string; phone?: string; claimToken?: string }) => {
      const prev = savedTableRequesterRef.current;
      const payload: SavedTableRequester = {
        firstName: next.firstName !== undefined ? next.firstName : prev.firstName,
        phone: next.phone !== undefined ? next.phone : prev.phone,
        claimToken: next.claimToken ? next.claimToken : prev.claimToken,
      };
      try {
        window.localStorage.setItem(tableRequesterStorageKey, JSON.stringify(payload));
      } catch {
        // ignore storage errors
      }
      savedTableRequesterRef.current = payload;
      setSavedTableRequester(payload);
    },
    [tableRequesterStorageKey]
  );

  const mergeTableStatus = useCallback((res: PublicTableSessionStatus) => {
    setTableStatus((prev) => {
      const merged =
        res.table.pendingAlert !== undefined
          ? res
          : {
              ...res,
              table: {
                ...res.table,
                pendingAlert: prev?.table?.pendingAlert ?? null,
              },
            };
      tableStatusRef.current = merged;
      return merged;
    });
  }, []);

  const loadTableStatus = useCallback(
    async (silent = false, phoneOverride?: string): Promise<PublicTableSessionStatus | null> => {
      if (!slug || !tableCode) return tableStatusRef.current;
      if (!silent) setTableRefreshing(true);
      try {
        const phoneToUse = phoneOverride ?? savedTableRequesterRef.current.phone;
        const tokenToUse = savedTableRequesterRef.current.claimToken;
        const res = await getPublicTableSessionStatusCf(
          slug,
          tableCode,
          phoneToUse || undefined,
          tokenToUse || undefined
        );
        if (res.claimToken) {
          persistTableRequester({ claimToken: res.claimToken });
        }
        mergeTableStatus(res);
        return res;
      } catch (error) {
        if (!silent && isResourceExhaustedError(error)) {
          toast.error(t('publicStore.tableClaim.rateLimited'));
        }
        return tableStatusRef.current;
      } finally {
        setTableRefreshing(false);
      }
    },
    [mergeTableStatus, persistTableRequester, slug, t, tableCode]
  );

  const handleOpenTableAccount = useCallback(async () => {
    const status = (await loadTableStatus(false)) || tableStatusRef.current;
    if (status?.session) {
      setTableTrackerOpen(true);
      return;
    }
    setTableClaimOpen(true);
  }, [loadTableStatus]);

  const applyOptimisticTableAlert = useCallback(
    (alert: TableAttentionResult) => {
      const pendingAlert = {
        id: alert.id,
        type: alert.type,
        createdAt: alert.createdAt || new Date().toISOString(),
      };
      setTableStatus((prev) => {
        if (!prev) {
          const created: PublicTableSessionStatus = {
            table: {
              id: alert.tableId,
              number: alert.tableNumber || tableDisplayNumber,
              area: alert.tableArea || undefined,
              qrCodeSlug: tableCode,
              status: 'occupied',
              pendingAlert,
            },
            session: null,
            orders: [],
          };
          tableStatusRef.current = created;
          return created;
        }
        const next = {
          ...prev,
          table: {
            ...prev.table,
            pendingAlert,
          },
        };
        tableStatusRef.current = next;
        return next;
      });
    },
    [tableCode, tableDisplayNumber]
  );

  const handleCallWaiterFromSheet = useCallback(async () => {
    if (!slug || !tableCode) return;
    setCallingWaiterBanner(true);
    try {
      const alert = await requestTableAttentionCf({
        slug,
        tableCode,
        attentionType: 'waiter_call',
        customerName: tableStatus?.session?.customerName,
        customerPhone: tableStatus?.session?.customerPhone || savedTableRequester.phone,
      });
      applyOptimisticTableAlert(alert);
      setWaiterSheetOpen(false);
      toast.success('Garçom chamado! Ele já está indo até a sua mesa.');
    } catch (error) {
      toast.error(getFirebaseErrorMessage(error, 'Não foi possível chamar o garçom.'));
    } finally {
      setCallingWaiterBanner(false);
    }
  }, [
    applyOptimisticTableAlert,
    savedTableRequester.phone,
    slug,
    tableCode,
    tableStatus?.session?.customerName,
    tableStatus?.session?.customerPhone,
  ]);

  useEffect(() => {
    if (!isTableMode) return undefined;
    loadTableStatus(true);
    const interval = window.setInterval(() => {
      loadTableStatus(true);
    }, 12000);
    return () => window.clearInterval(interval);
  }, [isTableMode, loadTableStatus]);

  const muiTheme = useTheme();
  const isMobile = useMediaQuery(muiTheme.breakpoints.down('sm'));
  const [bottomNav, setBottomNav] = useState<'home' | 'orders' | 'cart'>('home');

  // Restaura posição de scroll ao voltar da tela dedicada do produto
  useEffect(() => {
    if (loading || !store) return;
    const savedY = consumeStorefrontScrollPosition(location.pathname);
    if (savedY !== null) {
      requestAnimationFrame(() => {
        window.scrollTo({ top: savedY, behavior: 'instant' as ScrollBehavior });
      });
    }
  }, [loading, location.pathname, store]);

  // Refs para Scrollspy e IntersectionObserver
  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const isClickingRef = useRef(false);

  // Exibe erro caso a carga inicial do catálogo falhe
  useEffect(() => {
    if (storeError && store) {
      toast.error(getFirebaseErrorMessage(storeError, t('publicStore.loadError')));
    }
  }, [store, storeError, t]);

  // Lista de categorias distintas disponíveis (com "Mais Pedidos" primeiro quando houver destaques)
  const hasFeaturedProducts = useMemo(
    () => Boolean(store?.products?.some((p) => p.featured)),
    [store?.products]
  );

  const categoryOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    (store?.categoryOrder ?? []).forEach((name, index) => {
      const key = name.trim().toLowerCase();
      if (key && !map.has(key)) {
        map.set(key, index);
      }
    });
    return map;
  }, [store?.categoryOrder]);

  const compareCategoryNames = useCallback(
    (a: string, b: string) => {
      const idxA = categoryOrderMap.get(a.trim().toLowerCase());
      const idxB = categoryOrderMap.get(b.trim().toLowerCase());
      if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
      if (idxA !== undefined) return -1;
      if (idxB !== undefined) return 1;
      return a.localeCompare(b, 'pt-BR');
    },
    [categoryOrderMap]
  );

  const allCategories = useMemo(() => {
    if (!store?.products) return [];
    const set = new Set<string>();
    store.products.forEach((p) => {
      set.add(p.category || 'Outros');
    });
    const sorted = Array.from(set).sort(compareCategoryNames);
    if (hasFeaturedProducts) {
      return ['Mais Pedidos', ...sorted];
    }
    return sorted;
  }, [compareCategoryNames, hasFeaturedProducts, store?.products]);

  // Scrollspy com IntersectionObserver nativo
  useEffect(() => {
    if (!allCategories.length || searchQuery) return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        if (isClickingRef.current) return;
        const intersecting = entries.filter((e) => e.isIntersecting);
        if (intersecting.length > 0) {
          intersecting.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
          const topCat = intersecting[0].target.getAttribute('data-category');
          if (topCat) {
            setActiveCategory(topCat);
          }
        }
      },
      {
        root: null,
        rootMargin: '-120px 0px -60% 0px',
        threshold: [0, 0.2, 0.5],
      }
    );

    Object.values(sectionRefs.current).forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => {
      observer.disconnect();
    };
  }, [allCategories, searchQuery]);

  // Clique na aba de categoria para rolagem suave
  const handleCategoryClick = (cat: string) => {
    setActiveCategory(cat);
    isClickingRef.current = true;
    if (cat === 'all') {
      window.scrollTo({ top: 320, behavior: 'smooth' });
    } else {
      const el = sectionRefs.current[cat];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
    setTimeout(() => {
      isClickingRef.current = false;
    }, 800);
  };

  // Filtragem inteligente de produtos por busca (sem acentos, multi-termo, estilo Algolia/iFood)
  const filteredProducts = useMemo(() => {
    if (!store?.products) return [];
    const normQuery = normalizeSearchText(deferredSearchQuery);
    if (!normQuery) return store.products;

    const tokens = normQuery.split(/\s+/).filter(Boolean);
    return store.products
      .map((p) => {
        const haystack = normalizeSearchText(
          `${p.name} ${p.description || ''} ${p.category || ''}`
        );
        const nameNorm = normalizeSearchText(p.name);
        const allMatch = tokens.every((tk) => haystack.includes(tk));
        if (!allMatch) return null;

        let score = 10;
        if (nameNorm.startsWith(normQuery)) score += 100;
        else if (nameNorm.includes(normQuery)) score += 60;
        else if (tokens.every((tk) => nameNorm.includes(tk))) score += 40;
        if (p.featured) score += 5;
        return { product: p, score };
      })
      .filter((item): item is { product: PublicStorefrontProduct; score: number } => item !== null)
      .sort((a, b) => b.score - a.score)
      .map((item) => item.product);
  }, [store?.products, deferredSearchQuery]);

  // Agrupamento por categorias para exibição
  const groupedCategories = useMemo(() => {
    const map = new Map<string, PublicStorefrontProduct[]>();
    filteredProducts.forEach((p) => {
      const cat = p.category || 'Outros';
      const list = map.get(cat) || [];
      list.push(p);
      map.set(cat, list);
    });
    return Array.from(map.entries()).sort(([catA], [catB]) => compareCategoryNames(catA, catB));
  }, [compareCategoryNames, filteredProducts]);

  // Carrossel "Mais Pedidos" (featured com fallback para primeiros 8 itens)
  const bestSellersProducts = useMemo(() => {
    const products = store?.products || [];
    if (!products.length) return [];
    const featured = products.filter((p) => p.featured);
    return (featured.length > 0 ? featured : products).slice(0, 12);
  }, [store?.products]);

  // Histórico local "Peça novamente" reconciliado com catálogo atual
  const reorderEntries = useMemo<ReconciledReorderEntry[]>(() => {
    const products = store?.products || [];
    if (!slug || !products.length) return [];
    const saved = loadRecentReorderEntries(slug);
    return saved
      .map((entry) => reconcileReorderEntry(entry, products))
      .filter((entry) => entry.validItems.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, store?.products, reorderVersion]);

  const hasComplementsSet = useMemo(() => {
    const set = new Set<string>();
    (store?.complementGroups ?? []).forEach((g) => {
      if (g.active === false || !g.options.some((o) => o.active)) return;
      g.productIds.forEach((pid) => set.add(pid));
    });
    return set;
  }, [store?.complementGroups]);

  const cartQtyByProduct = useMemo(() => {
    const map = new Map<string, number>();
    cart.lines.forEach((line) => {
      map.set(line.productId, (map.get(line.productId) || 0) + line.qty);
    });
    return map;
  }, [cart.lines]);

  const storeStatus = useMemo(() => getStoreOpenStatus(store), [store]);

  const storefrontDeliveryFeeLabel = useMemo(() => {
    if (!store) return 'Grátis';
    const area = store.deliveryArea;
    if (area?.mode === 'radius' && Array.isArray(area.radiusTiers)) {
      const fees = area.radiusTiers
        .filter((tier) => tier.active !== false && Number.isFinite(tier.fee))
        .map((tier) => Number(tier.fee));
      if (fees.length > 0) {
        const minFee = Math.min(...fees);
        return minFee > 0 ? `A partir de ${fCurrency(minFee)}` : 'Grátis';
      }
    }
    if (area?.mode === 'neighborhood' && Array.isArray(area.neighborhoods)) {
      const fees = area.neighborhoods
        .filter((n) => n.active !== false && Number.isFinite(n.fee))
        .map((n) => Number(n.fee));
      if (fees.length > 0) {
        const minFee = Math.min(...fees);
        return minFee > 0 ? `A partir de ${fCurrency(minFee)}` : 'Grátis';
      }
    }
    return store.deliveryFee > 0 ? fCurrency(store.deliveryFee) : 'Grátis';
  }, [store]);

  // Navega para a tela dedicada do produto (Online ou Mesa) preservando a posição do scroll
  const handleOpenProduct = useCallback(
    (product: PublicStorefrontProduct) => {
      saveStorefrontScrollPosition(location.pathname);
      const productSlug = buildProductSlug(product, store?.products);
      const targetPath = isTableMode
        ? paths.publicStore.tableProduct(slug, tableCode, productSlug)
        : paths.publicStore.product(slug, productSlug);
      navigate(targetPath);
    },
    [isTableMode, location.pathname, navigate, slug, store?.products, tableCode]
  );

  // Adiciona todos os itens válidos de um pedido anterior ("Peça novamente") à sacola atual
  const handleAddReorderToBag = useCallback(
    (entry: ReconciledReorderEntry) => {
      if (!store?.isOpen && !isTableMode) {
        toast.warning('A loja está fechada no momento.');
        return;
      }

      entry.validItems.forEach((item) => {
        cart.addLine(item.product, item.qty, item.notes, item.complements);
        trackAddToCart(slug, item.product.id, item.qty);
      });

      const msg =
        entry.skippedCount > 0
          ? `Itens adicionados à sacola (${entry.skippedCount} indisponível(is) ignorado(s)).`
          : 'Pedido adicionado à sacola!';

      toast.success(msg, {
        action: {
          label: 'Ver sacola',
          onClick: () => {
            if (isTableMode) {
              setTableOrderDialogOpen(true);
            } else {
              navigate(paths.publicStore.checkout(slug));
            }
          },
        },
      });
    },
    [cart, isTableMode, navigate, slug, store?.isOpen]
  );

  const isTableClosed =
    isTableMode &&
    (!store?.isOpen ||
      store?.acceptTableOrders === false ||
      tableStatus?.table?.acceptTableOrders === false);

  const isTablePaused =
    isTableMode && !isTableClosed && tableStatus?.table?.acceptingOrders === false;

  const isTableBlocked = isTableClosed || isTablePaused;

  const handleGoToCheckout = () => {
    if (isTableMode) {
      if (isTableBlocked) {
        toast.warning('Esta mesa não está recebendo pedidos neste momento.');
        return;
      }
      trackCheckoutStart(slug);
      setTableOrderDialogOpen(true);
      return;
    }
    navigate(paths.publicStore.checkout(slug), { state: { store } });
  };

  // Tools locais para agentes de navegador (WebMCP); no-op quando o navegador não oferece suporte
  useStorefrontWebMcp({
    store,
    slug,
    tableCode,
    onAddProduct: (product, qty, notes) => {
      if (isTableBlocked) {
        return { ok: false, message: 'Esta mesa não está recebendo pedidos neste momento.' };
      }
      if (!store?.isOpen) {
        return { ok: false, message: 'A loja está fechada no momento.' };
      }
      cart.addLine(product, qty, notes);
      trackAddToCart(slug, product.id, qty);
      const message = `${qty}x ${product.name} adicionado à sacola.`;
      toast.success(message);
      return { ok: true, message };
    },
    onOpenCheckout: () => {
      if (cart.itemCount === 0) {
        return { ok: false, message: 'A sacola está vazia. Adicione itens antes de finalizar.' };
      }
      if (isTableBlocked) {
        return { ok: false, message: 'Esta mesa não está recebendo pedidos neste momento.' };
      }
      handleGoToCheckout();
      return {
        ok: true,
        message: 'Finalização aberta. O cliente deve revisar e confirmar o pedido na tela.',
      };
    },
  });

  const handleIdentifyTableClaim = async (data: { firstName: string; phone: string }) => {
    persistTableRequester({ firstName: data.firstName, phone: data.phone });
    setTableClaimSubmitting(true);
    try {
      const status = await loadTableStatus(false, data.phone);
      if (status?.session) {
        setTableClaimOpen(false);
        setTableTrackerOpen(true);
      }
    } catch (error) {
      if (isResourceExhaustedError(error)) {
        toast.error(t('publicStore.tableClaim.rateLimited'));
        return;
      }
      toast.error(getFirebaseErrorMessage(error, t('publicStore.tableClaim.title')));
    } finally {
      setTableClaimSubmitting(false);
    }
  };

  const handleClaimTableSession = async (sessionId: string) => {
    const requester = savedTableRequesterRef.current;
    setTableClaimSubmitting(true);
    try {
      const {current} = tableStatusRef;
      if (current?.session) {
        setTableClaimOpen(false);
        setTableTrackerOpen(true);
        return;
      }
      const result = await claimTableSessionCf({
        slug,
        tableCode,
        sessionId,
        customerName: requester.firstName,
        customerPhone: requester.phone,
      });
      if (result.claimToken) {
        persistTableRequester({ claimToken: result.claimToken });
      } else if (result.tableStatus.claimToken) {
        persistTableRequester({ claimToken: result.tableStatus.claimToken });
      }
      mergeTableStatus(result.tableStatus);
      setTableClaimOpen(false);
      setTableTrackerOpen(true);
    } catch (error) {
      if (isResourceExhaustedError(error)) {
        toast.error(t('publicStore.tableClaim.rateLimited'));
        return;
      }
      if (isAlreadyClaimedError(error)) {
        toast.error(t('publicStore.tableClaim.alreadyClaimed'));
        await loadTableStatus(true);
        return;
      }
      toast.error(getFirebaseErrorMessage(error, t('publicStore.tableClaim.claim')));
    } finally {
      setTableClaimSubmitting(false);
    }
  };

  const handleConfirmTableOrder = async (data: {
    firstName: string;
    phone: string;
    notes?: string;
  }) => {
    if (!store?.isOpen) {
      toast.error('A loja está fechada no momento.');
      return;
    }
    setTableSubmitting(true);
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
        customerName: data.firstName,
        customerPhone: data.phone,
        deliveryType: 'table',
        tableCode,
        paymentMethod: 'cash',
        paymentChannel: 'on_delivery',
        notes: data.notes,
        origin: window.location.origin,
        utm: readStoredUtm(slug),
      });

      persistTableRequester({
        firstName: data.firstName,
        phone: data.phone,
        claimToken: result.claimToken,
      });

      saveRecentReorderEntry(slug, {
        id: result.orderId || `table-${Date.now()}`,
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
      setReorderVersion((v) => v + 1);

      cart.clear();
      setTableOrderDialogOpen(false);
      toast.success(
        `Pedido ${result.code} enviado para a cozinha! Sua comanda individual segue aberta.`
      );
      await loadTableStatus(true, data.phone);
      setTableTrackerOpen(true);
    } catch (error) {
      if (isResourceExhaustedError(error)) {
        toast.error(t('publicStore.tableClaim.rateLimited'));
        return;
      }
      toast.error(getFirebaseErrorMessage(error, 'Erro ao enviar pedido da mesa'));
    } finally {
      setTableSubmitting(false);
    }
  };

  const sharePayload = useMemo(
    () => (store ? buildStoreSharePayload(store, slug) : null),
    [store, slug]
  );

  const handleNativeShare = async () => {
    sharePopover.onClose();
    if (!sharePayload) return;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: sharePayload.title,
          text: sharePayload.description,
          url: sharePayload.storeUrl,
        });
        return;
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(sharePayload.whatsappText);
      toast.success('Link e descrição copiados! Agora é só colar e enviar.');
    } catch {
      toast.error('Não foi possível copiar o link.');
    }
  };

  const handleCopyShareText = async () => {
    sharePopover.onClose();
    if (!sharePayload) return;
    try {
      await navigator.clipboard.writeText(sharePayload.whatsappText);
      toast.success('Descrição e link da loja copiados!');
    } catch {
      toast.error('Não foi possível copiar.');
    }
  };

  const handleCopyLinkOnly = async () => {
    sharePopover.onClose();
    if (!sharePayload) return;
    try {
      await navigator.clipboard.writeText(sharePayload.storeUrl);
      toast.success('Link da loja copiado!');
    } catch {
      toast.error('Não foi possível copiar o link.');
    }
  };

  // --------------------------------------------------------------------
  // Estados de Carregamento (Skeleton) e Loja Não Encontrada
  // --------------------------------------------------------------------
  if (loading) {
    return <StorefrontSkeleton />;
  }

  if (!store) {
    const unavailable = Boolean(storeError) && !isPublicStorefrontNotFoundError(storeError);
    return (
      <Box
        sx={{
          minHeight: '80vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          px: 3,
          textAlign: 'center',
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
        <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 440 }}>
          {unavailable ? t('publicStore.unavailableDesc') : t('publicStore.notFoundDesc')}
        </Typography>
      </Box>
    );
  }

  // --------------------------------------------------------------------
  // Render Principal do Cardápio
  // --------------------------------------------------------------------
  return (
    <Box
      component="main"
      sx={{ pb: 14, pt: { xs: 2, sm: 3 }, minHeight: '100vh', bgcolor: 'background.default' }}
    >
      {/* SEO Completo: Meta Tags Open Graph (WhatsApp/Banner), Twitter Card e JSON-LD de Produtos */}
      <PublicStoreSeoHead store={store} slug={slug} />

      <Box sx={{ maxWidth: PUBLIC_STORE_MAX_WIDTH, mx: 'auto', px: { xs: 2, sm: 3 } }}>
        {/* 1. Card de Identificação da Loja no estilo /dashboard/user/cards (AvatarShape + Cover + Avatar) */}
        <Card
          sx={{
            mb: 2.5,
            borderRadius: 2,
            textAlign: 'center',
            overflow: 'hidden',
            boxShadow: (theme) => theme.customShadows.z8,
            border: (theme) => `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.12)}`,
          }}
        >
          <Box sx={{ position: 'relative' }}>
            {/* Botão Menu do Usuário Autenticado (exclusivo para pedidos online — oculto no modo Mesa) */}
            {!isTableMode && verifiedCustomer && (
              <ButtonBase
                onClick={() => navigate(paths.publicStore.account(slug))}
                sx={{
                  position: 'absolute',
                  top: 12,
                  left: 12,
                  zIndex: 12,
                  pr: 1.5,
                  pl: 0.5,
                  py: 0.5,
                  borderRadius: 99,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1,
                  color: '#fff',
                  bgcolor: 'rgba(18, 25, 38, 0.64)',
                  backdropFilter: 'blur(8px)',
                  '&:hover': { bgcolor: 'rgba(18, 25, 38, 0.82)' },
                }}
              >
                <Avatar
                  sx={{
                    width: 28,
                    height: 28,
                    fontSize: 13,
                    fontWeight: 800,
                    bgcolor: 'primary.main',
                    color: '#fff',
                  }}
                >
                  {(verifiedCustomer.firstName || verifiedCustomer.fullName || 'C')
                    .charAt(0)
                    .toUpperCase()}
                </Avatar>
                <Typography variant="caption" sx={{ fontWeight: 700, color: '#fff' }}>
                  {verifiedCustomer.firstName || 'Minha Conta'}
                </Typography>
                <Iconify icon="solar:verified-check-bold" width={15} sx={{ color: 'success.light' }} />
              </ButtonBase>
            )}

            {/* Ações flutuantes sobre o banner: Instalar App, WhatsApp, Instagram e Compartilhar */}
            <Stack
              direction="row"
              spacing={1}
              alignItems="center"
              sx={{
                position: 'absolute',
                top: 12,
                right: 12,
                zIndex: 12,
              }}
            >
              <PwaInstallButton variant="button" label="Instalar" />
              {store.whatsapp && (
                <Tooltip title="Falar no WhatsApp">
                  <IconButton
                    component="a"
                    href={`https://wa.me/${store.whatsapp.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    size="small"
                    sx={{
                      width: 36,
                      height: 36,
                      color: '#fff',
                      bgcolor: 'rgba(18, 25, 38, 0.56)',
                      backdropFilter: 'blur(8px)',
                      '&:hover': { bgcolor: '#25D366' },
                    }}
                  >
                    <Iconify icon="ic:baseline-whatsapp" width={20} />
                  </IconButton>
                </Tooltip>
              )}

              {store.instagramUrl && (
                <Tooltip title="Instagram">
                  <IconButton
                    component="a"
                    href={
                      store.instagramUrl.startsWith('http')
                        ? store.instagramUrl
                        : `https://instagram.com/${store.instagramUrl.replace(/^@/, '')}`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    size="small"
                    sx={{
                      width: 36,
                      height: 36,
                      color: '#fff',
                      bgcolor: 'rgba(18, 25, 38, 0.56)',
                      backdropFilter: 'blur(8px)',
                      '&:hover': { bgcolor: '#E1306C' },
                    }}
                  >
                    <Iconify icon="mdi:instagram" width={20} />
                  </IconButton>
                </Tooltip>
              )}

              <Tooltip title="Compartilhar loja">
                <IconButton
                  onClick={sharePopover.onOpen}
                  aria-label="Compartilhar loja"
                  size="small"
                  sx={{
                    width: 36,
                    height: 36,
                    color: '#fff',
                    bgcolor: 'rgba(18, 25, 38, 0.56)',
                    backdropFilter: 'blur(8px)',
                    '&:hover': { bgcolor: 'primary.main' },
                  }}
                >
                  <Iconify icon="solar:share-bold" width={18} />
                </IconButton>
              </Tooltip>
            </Stack>

            <AvatarShape
              sx={{
                left: 0,
                right: 0,
                zIndex: 10,
                mx: 'auto',
                bottom: -26,
                position: 'absolute',
              }}
            />

            <Avatar
              alt={store.storeName}
              src={store.logoUrl}
              sx={{
                width: 68,
                height: 68,
                zIndex: 11,
                left: 0,
                right: 0,
                bottom: -34,
                mx: 'auto',
                position: 'absolute',
                bgcolor: 'background.paper',
                color: 'primary.darker',
                fontWeight: 800,
                fontSize: 24,
                boxShadow: (theme) => theme.customShadows.z8,
                '& img': {
                  objectFit: store.logoFit === 'contain' ? 'contain' : 'cover',
                },
              }}
            >
              {store.storeName.charAt(0).toUpperCase()}
            </Avatar>

            {store.bannerUrl ? (
              store.bannerFit === 'contain' ? (
                <Image
                  src={store.bannerUrl}
                  alt={store.storeName}
                  effect="blur"
                  sx={{
                    width: 1,
                    display: 'block',
                    '& img': {
                      height: 'auto',
                      objectFit: 'contain',
                    },
                  }}
                />
              ) : (
                <Box
                  sx={{
                    position: 'relative',
                    width: 1,
                    height: { xs: 190, sm: 'auto' },
                    aspectRatio: {
                      xs: 'auto',
                      sm: getBannerDesktopAspectRatio(store.bannerDesktopHeight),
                    },
                    overflow: 'hidden',
                  }}
                >
                  <Image
                    src={store.bannerUrl}
                    alt={store.storeName}
                    effect="blur"
                    sx={{
                      inset: 0,
                      position: 'absolute',
                      width: 1,
                      height: 1,
                      display: 'block',
                      '& img': {
                        objectFit: 'cover',
                        objectPosition: `${store.bannerPositionX ?? 50}% ${store.bannerPositionY ?? 50}%`,
                      },
                    }}
                  />
                  <Box
                    sx={{
                      inset: 0,
                      position: 'absolute',
                      pointerEvents: 'none',
                      background:
                        'linear-gradient(180deg, rgba(0,0,0,0) 65%, rgba(0,0,0,0.22) 100%)',
                    }}
                  />
                </Box>
              )
            ) : (
              <Box
                sx={{
                  height: { xs: 150, sm: 190 },
                  background: (theme) =>
                    `linear-gradient(135deg, ${theme.vars.palette.primary.darker} 0%, ${theme.vars.palette.primary.main} 100%)`,
                }}
              />
            )}
          </Box>

          <Box sx={{ pt: 6, px: 2.5, pb: 2.5 }}>
            {/* Nome da Loja (H1 semântico para SEO) */}
            <Typography component="h1" variant="h6" sx={{ fontWeight: 800, lineHeight: 1.3 }}>
              {store.storeName}
            </Typography>

            {store.description && (
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ mt: 0.75, maxWidth: 480, mx: 'auto' }}
              >
                {store.description}
              </Typography>
            )}

            {/* Banner Exclusivo da Mesa (QR Code) */}
            {isTableMode && (
              <Box
                sx={{
                  mt: 2,
                  p: 1.5,
                  borderRadius: 1.5,
                  bgcolor: (theme) =>
                    varAlpha(
                      isTableClosed
                        ? theme.vars.palette.error.mainChannel
                        : isTablePaused
                          ? theme.vars.palette.warning.mainChannel
                          : theme.vars.palette.primary.mainChannel,
                      isTableBlocked ? 0.12 : 0.08
                    ),
                  border: (theme) =>
                    `1.5px solid ${varAlpha(
                      isTableClosed
                        ? theme.vars.palette.error.mainChannel
                        : isTablePaused
                          ? theme.vars.palette.warning.mainChannel
                          : theme.vars.palette.primary.mainChannel,
                      isTableBlocked ? 0.6 : 0.32
                    )}`,
                }}
              >
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={1.25}
                  alignItems={{ xs: 'flex-start', sm: 'center' }}
                  justifyContent="space-between"
                >
                  <Stack direction="row" spacing={1.25} alignItems="center">
                    <Iconify
                      icon={
                        isTableClosed
                          ? 'solar:lock-keyhole-bold'
                          : isTablePaused
                            ? 'solar:pause-circle-bold'
                            : 'ic:round-table-restaurant'
                      }
                      width={26}
                      sx={{
                        color: isTableClosed
                          ? 'error.main'
                          : isTablePaused
                            ? 'warning.main'
                            : 'primary.main',
                        flexShrink: 0,
                      }}
                    />
                    <Box sx={{ textAlign: 'left' }}>
                      <Typography
                        variant="subtitle2"
                        sx={{
                          fontWeight: 800,
                          color: isTableClosed
                            ? 'error.main'
                            : isTablePaused
                              ? 'warning.main'
                              : 'text.primary',
                        }}
                      >
                        Você está na Mesa {tableStatus?.table?.number || tableDisplayNumber}
                        {isTableClosed
                          ? ' · Mesa Fechada'
                          : isTablePaused
                            ? ' · Pedidos Pausados'
                            : tableStatus?.session
                              ? ' · Comanda Aberta'
                              : ''}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" display="block">
                        {isTableClosed
                          ? 'O atendimento por mesa está fechado no momento. Procure o garçom ou aguarde o horário de funcionamento.'
                          : isTablePaused
                            ? 'Esta mesa está temporariamente pausada para novos pedidos. Procure o garçom se precisar de ajuda.'
                            : tableStatus?.session?.customerName
                              ? `Solicitante: ${tableStatus.session.customerName} · Parcial: ${fCurrency(
                                  computeTableSessionTotals({
                                    orderTotals: [
                                      Number(
                                        tableStatus.session.total || tableStatus.session.subtotal || 0
                                      ),
                                    ],
                                    includeServiceFee: true,
                                  }).total
                                )}`
                              : 'Seus pedidos vão direto para a cozinha e a mesa permanece aberta.'}
                      </Typography>
                    </Box>
                  </Stack>

                  <Stack direction="row" spacing={1} alignItems="center" sx={{ flexShrink: 0 }}>
                    <PublicWaiterTriggerButton
                      activeAlert={tableStatus?.table?.pendingAlert ?? null}
                      onClick={() => setWaiterSheetOpen(true)}
                    />

                    <Button
                      variant="contained"
                      color={isTableClosed ? 'error' : isTablePaused ? 'warning' : 'primary'}
                      onClick={() => {
                        handleOpenTableAccount();
                      }}
                      startIcon={<Iconify icon="solar:clipboard-list-bold" width={16} />}
                    >
                      Conta
                      {tableStatus?.session && tableStatus?.orders?.length
                        ? ` (${tableStatus.orders.length})`
                        : ''}
                    </Button>
                  </Stack>
                </Stack>
              </Box>
            )}

            {/* Linha de Status: Aberto até 23h59 • Pedido mín. R$ ... • Mais informações */}
            <Stack
              direction="row"
              alignItems="center"
              justifyContent="center"
              flexWrap="wrap"
              sx={{
                mt: 1,
                rowGap: 0.5,
                columnGap: 1,
                typography: 'caption',
                color: 'text.secondary',
              }}
            >
              {/* Status aberto com ponto centralizado */}
              <Stack direction="row" spacing={0.75} alignItems="center">
                <Box
                  sx={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    bgcolor: storeStatus.isOpen ? 'success.main' : 'warning.main',
                    boxShadow: storeStatus.isOpen
                      ? (theme) =>
                          `0 0 0 2px ${varAlpha(theme.vars.palette.success.mainChannel, 0.24)}`
                      : undefined,
                  }}
                />
                <Typography
                  component="span"
                  variant="caption"
                  sx={{
                    fontWeight: 700,
                    color: storeStatus.isOpen ? 'success.main' : 'warning.main',
                  }}
                >
                  {storeStatus.text}
                </Typography>
              </Stack>

              {!isTableMode && (
                <>
                  <Box component="span" sx={{ color: 'text.disabled' }}>
                    •
                  </Box>

                  {/* Pedido mínimo (apenas para catálogo online / delivery) */}
                  <Typography component="span" variant="caption">
                    {store.minOrderAmount && store.minOrderAmount > 0
                      ? `Pedido mín. ${fCurrency(store.minOrderAmount)}`
                      : 'Sem pedido mín.'}
                  </Typography>
                </>
              )}

              <Box component="span" sx={{ color: 'text.disabled' }}>
                •
              </Box>

              {/* Link para Mais Informações (Perfil da Loja) */}
              <ButtonBase
                onClick={() => setProfileOpen(true)}
                sx={{
                  typography: 'caption',
                  fontWeight: 700,
                  color: 'primary.main',
                  textDecoration: 'underline',
                  '&:hover': { color: 'primary.dark' },
                }}
              >
                Mais informações
              </ButtonBase>
            </Stack>

            {/* Faixa de Informações Rápidas (Tempo, Entrega, Retirada, WhatsApp) */}
            <Divider sx={{ my: 1.75, borderStyle: 'dashed' }} />

            <Stack
              direction="row"
              alignItems="center"
              justifyContent={isTableMode ? 'center' : 'space-between'}
              flexWrap="wrap"
              sx={{ gap: isTableMode ? 2 : 1, typography: 'caption', color: 'text.secondary' }}
            >
              <Stack direction="row" spacing={0.5} alignItems="center">
                <Iconify icon="solar:clock-circle-bold" width={16} sx={{ color: 'info.main' }} />
                <span>~{store.estimatedMinutes} min</span>
              </Stack>

              {isTableMode ? (
                <Stack direction="row" spacing={0.5} alignItems="center">
                  <Iconify icon="ic:round-table-restaurant" width={16} sx={{ color: 'primary.main' }} />
                  <span>Consumo na mesa · Sem taxa de entrega</span>
                </Stack>
              ) : (
                <>
                  <Stack direction="row" spacing={0.5} alignItems="center">
                    <Iconify icon="solar:scooter-bold" width={16} sx={{ color: 'primary.main' }} />
                    <span>
                      Entrega: <strong>{storefrontDeliveryFeeLabel}</strong>
                    </span>
                  </Stack>

                  {store.acceptPickup && (
                    <Stack direction="row" spacing={0.5} alignItems="center">
                      <Iconify icon="solar:shop-bold" width={16} sx={{ color: 'success.main' }} />
                      <span>Retirada no balcão</span>
                    </Stack>
                  )}
                </>
              )}
            </Stack>

            {/* Alerta de motivo de fechamento caso a loja esteja fechada */}
            {!store.isOpen && store.closedReason && (
              <Alert severity="warning" sx={{ mt: 2, typography: 'caption', textAlign: 'left' }}>
                {t(CLOSED_REASON_KEY[store.closedReason] || 'publicStore.closedLabel')}
              </Alert>
            )}
          </Box>
        </Card>

        {/* 2. Fast Menu Sticky estilo iFood (Dropdown de Categorias + Busca Inteligente + Abas) */}
        <Box
          sx={{
            position: 'sticky',
            top: 0,
            zIndex: 1100,
            bgcolor: (theme) => alpha(theme.palette.background.default, 0.94),
            backdropFilter: 'blur(10px)',
            pt: 1.25,
            pb: 1.25,
            mb: 1.5,
            borderBottom: (theme) => `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.14)}`,
          }}
        >
          {/* Linha principal: Dropdown de Categorias + Busca animada no mobile / 50-50 no PC */}
          <PublicStoreSearchBar
            isMobile={isMobile}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            activeCategory={activeCategory}
            allCategories={allCategories}
            categoryMenuOpen={categoryMenuPopover.open}
            onOpenCategoryMenu={categoryMenuPopover.onOpen}
          />

          {/* Dropdown Menu de Categorias (marmita-dropdown-menu estilo iFood) */}
          <CustomPopover
            open={categoryMenuPopover.open}
            anchorEl={categoryMenuPopover.anchorEl}
            onClose={categoryMenuPopover.onClose}
            slotProps={{ arrow: { placement: 'top-left' } }}
          >
            <MenuList sx={{ minWidth: 230, maxHeight: 340, overflowY: 'auto' }}>
              <MenuItem
                selected={activeCategory === 'all'}
                onClick={() => {
                  categoryMenuPopover.onClose();
                  setSearchQuery('');
                  handleCategoryClick('all');
                }}
              >
                <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>
                  Ver todo o cardápio
                </Typography>
              </MenuItem>
              <Divider sx={{ borderStyle: 'dashed', my: 0.5 }} />
              {allCategories.map((cat) => {
                const isActive = activeCategory === cat;
                return (
                  <MenuItem
                    key={cat}
                    selected={isActive}
                    onClick={() => {
                      categoryMenuPopover.onClose();
                      setSearchQuery('');
                      handleCategoryClick(cat);
                    }}
                    sx={{
                      fontWeight: isActive ? 700 : 500,
                      color: isActive ? 'primary.main' : 'text.primary',
                    }}
                  >
                    <Typography variant="body2" sx={{ flexGrow: 1, fontWeight: 'inherit' }}>
                      {cat}
                    </Typography>
                  </MenuItem>
                );
              })}
            </MenuList>
          </CustomPopover>
        </Box>

        {/* 3. Lista do Cardápio por Seções com Scrollspy */}
        {groupedCategories.length === 0 ? (
          <Box
            sx={{
              py: 8,
              textAlign: 'center',
              bgcolor: 'background.paper',
              borderRadius: 2,
              border: (theme) => `1px dashed ${theme.vars.palette.divider}`,
              px: 3,
            }}
          >
            <Iconify
              icon="solar:box-minimalistic-bold-duotone"
              width={56}
              sx={{ color: 'text.disabled', mb: 1.5 }}
            />
            <Typography variant="subtitle1">
              {searchQuery ? 'Nenhum produto encontrado' : 'Nenhum item disponível'}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              {searchQuery
                ? `Não encontramos itens correspondentes a "${searchQuery}".`
                : 'Esta loja ainda não possui produtos ativos na vitrine online.'}
            </Typography>
          </Box>
        ) : (
          <Stack spacing={3.5} sx={{ mt: 1 }}>
            {!deferredSearchQuery.trim() && (
              <>
                <StorefrontReorderCarousel
                  entries={reorderEntries}
                  onAddOrderToBag={handleAddReorderToBag}
                />

                <Box
                  id="category-section-Mais Pedidos"
                  data-category="Mais Pedidos"
                  ref={(el) => {
                    sectionRefs.current['Mais Pedidos'] = el as HTMLDivElement | null;
                  }}
                  sx={{ scrollMarginTop: 148 }}
                >
                  <StorefrontBestSellersCarousel
                    products={bestSellersProducts}
                    hasComplementsSet={hasComplementsSet}
                    cartQtyByProduct={cartQtyByProduct}
                    onSelectProduct={handleOpenProduct}
                  />
                </Box>
              </>
            )}

            {groupedCategories.map(([categoryName, products]) => (
              <Box
                key={categoryName}
                id={`category-section-${categoryName}`}
                data-category={categoryName}
                ref={(el) => {
                  sectionRefs.current[categoryName] = el as HTMLDivElement | null;
                }}
                sx={{
                  scrollMarginTop: 148,
                  contentVisibility: 'auto',
                  containIntrinsicSize: '1px 320px',
                }}
              >
                <Typography
                  variant="subtitle1"
                  sx={{
                    mb: 1.5,
                    fontWeight: 700,
                  }}
                >
                  {categoryName}
                </Typography>

                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
                    gap: 1.5,
                  }}
                >
                  {products.map((product) => (
                    <StorefrontProductCard
                      key={product.id}
                      product={product}
                      inCartQty={cartQtyByProduct.get(product.id) || 0}
                      hasComplements={hasComplementsSet.has(product.id)}
                      searchQuery={deferredSearchQuery}
                      onSelect={handleOpenProduct}
                    />
                  ))}
                </Box>
              </Box>
            ))}
          </Stack>
        )}
      </Box>

      {/* 4. Rodapé estilo App (Bottom Navigation: Início, Meus Pedidos e Carrinho) */}
      <Paper
        elevation={8}
        sx={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          zIndex: 1000,
          borderTopLeftRadius: { xs: 16, md: 0 },
          borderTopRightRadius: { xs: 16, md: 0 },
          borderBottomLeftRadius: 0,
          borderBottomRightRadius: 0,
          overflow: 'hidden',
          borderTop: (theme) => `1px solid ${theme.vars.palette.divider}`,
          bgcolor: 'background.paper',
          pb: {
            xs:
              typeof navigator !== 'undefined' && /iPhone/i.test(navigator.userAgent || '')
                ? 'max(4px, calc(env(safe-area-inset-bottom) + 0px))'
                : 'env(safe-area-inset-bottom)',
            md: 0,
          },
        }}
      >
        <Box sx={{ maxWidth: PUBLIC_STORE_MAX_WIDTH, mx: 'auto' }}>
          <BottomNavigation
            showLabels
            value={
              tableTrackerOpen ? 'orders' : tableOrderDialogOpen ? 'cart' : bottomNav
            }
            onChange={(_, newValue: 'home' | 'orders' | 'cart') => {
              if (newValue === 'home') {
                setBottomNav('home');
                setTableTrackerOpen(false);
                setTableOrderDialogOpen(false);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              } else if (newValue === 'orders') {
                setBottomNav('orders');
                if (isTableMode) {
                  handleOpenTableAccount();
                } else {
                  navigate(paths.publicStore.orders(slug));
                }
              } else if (newValue === 'cart') {
                if (cart.itemCount > 0) {
                  setBottomNav('cart');
                  handleGoToCheckout();
                } else {
                  setBottomNav('home');
                  toast.info(
                    isTableMode
                      ? 'Adicione itens do cardápio para enviar à cozinha.'
                      : 'Seu carrinho está vazio. Adicione itens para finalizar.'
                  );
                }
              }
            }}
            sx={{
              height: 64,
              bgcolor: 'transparent',
              '& .MuiBottomNavigationAction-root': {
                position: 'relative',
                color: 'text.secondary',
                transition: (theme) =>
                  theme.transitions.create(['color'], {
                    duration: theme.transitions.duration.shortest,
                  }),
                '& .MuiBottomNavigationAction-label': {
                  fontSize: 11.5,
                  fontWeight: 500,
                  mt: 0.25,
                },
                '&.Mui-selected': {
                  color: 'primary.main',
                  '& .MuiBottomNavigationAction-label': {
                    fontSize: 11.5,
                    fontWeight: 700,
                  },
                  '&::before': {
                    content: '""',
                    position: 'absolute',
                    top: 0,
                    left: '50%',
                    transform: 'translateX(-50%)',
                    width: 36,
                    height: 3,
                    borderBottomLeftRadius: 3,
                    borderBottomRightRadius: 3,
                    bgcolor: 'primary.main',
                  },
                },
              },
            }}
          >
            <BottomNavigationAction
              value="home"
              label="Início"
              icon={
                <Iconify
                  icon={
                    !tableTrackerOpen && !tableOrderDialogOpen && bottomNav === 'home'
                      ? 'solar:home-2-bold'
                      : 'solar:home-2-linear'
                  }
                  width={26}
                />
              }
            />
            <BottomNavigationAction
              value="orders"
              label={isTableMode ? 'Comanda Mesa' : 'Pedidos'}
              icon={
                isTableMode && tableStatus?.session && tableStatus?.orders?.length ? (
                  <Badge badgeContent={tableStatus.orders.length} color="primary">
                    <Iconify
                      icon={
                        tableTrackerOpen || bottomNav === 'orders'
                          ? 'solar:clipboard-list-bold'
                          : 'solar:clipboard-list-linear'
                      }
                      width={26}
                    />
                  </Badge>
                ) : (
                  <Iconify
                    icon={
                      tableTrackerOpen || bottomNav === 'orders'
                        ? 'solar:clipboard-list-bold'
                        : 'solar:clipboard-list-linear'
                    }
                    width={26}
                  />
                )
              }
            />
            <BottomNavigationAction
              value="cart"
              data-ai-action="open-checkout"
              aria-label={
                cart.itemCount > 0
                  ? isTableMode
                    ? `Enviar pedido da mesa, ${fCurrency(cart.subtotal)}`
                    : `Abrir sacola e finalizar pedido, ${fCurrency(cart.subtotal)}`
                  : isTableMode
                    ? 'Abrir sacola da mesa'
                    : 'Abrir sacola'
              }
              label={
                cart.itemCount > 0
                  ? isTableMode
                    ? `Enviar • ${fCurrency(cart.subtotal)}`
                    : fCurrency(cart.subtotal)
                  : isTableMode
                    ? 'Enviar Pedido'
                    : 'Carrinho'
              }
              icon={
                <Badge badgeContent={cart.itemCount} color="error">
                  <Iconify
                    icon={
                      tableOrderDialogOpen || bottomNav === 'cart'
                        ? 'solar:bag-3-bold'
                        : 'solar:bag-3-linear'
                    }
                    width={26}
                  />
                </Badge>
              }
            />
          </BottomNavigation>
        </Box>
      </Paper>

      {isTableMode && (
        <PublicTableClaimDialog
          open={tableClaimOpen}
          tableNumber={tableStatus?.table?.number || tableDisplayNumber}
          initialName={savedTableRequester.firstName}
          initialPhone={savedTableRequester.phone}
          claimableSessions={tableStatus?.claimableSessions ?? []}
          submitting={tableClaimSubmitting}
          onClose={() => {
            setTableClaimOpen(false);
            setBottomNav('home');
          }}
          onIdentify={handleIdentifyTableClaim}
          onClaim={handleClaimTableSession}
        />
      )}

      {/* Modal de Envio Direto na Mesa (sem checkout) */}
      {isTableMode && (
        <PublicTableOrderDialog
          open={tableOrderDialogOpen}
          tableNumber={tableStatus?.table?.number || tableDisplayNumber}
          linkedCustomerName={tableStatus?.session?.customerName}
          linkedCustomerPhone={tableStatus?.session?.customerPhone}
          initialName={savedTableRequester.firstName}
          initialPhone={savedTableRequester.phone}
          lines={cart.lines}
          subtotal={cart.subtotal}
          submitting={tableSubmitting}
          onClose={() => {
            setTableOrderDialogOpen(false);
            setBottomNav('home');
          }}
          onConfirm={handleConfirmTableOrder}
        />
      )}

      {/* Drawer de Acompanhamento da Comanda / Fechar Conta da Mesa */}
      {isTableMode && slug && tableCode && (
        <PublicTableTrackerDrawer
          open={tableTrackerOpen}
          slug={slug}
          tableCode={tableCode}
          store={store}
          tableStatus={tableStatus}
          fallbackTableNumber={tableDisplayNumber}
          customerPhone={savedTableRequester.phone}
          refreshing={tableRefreshing}
          onRefresh={() => loadTableStatus(false)}
          onAlertCreated={applyOptimisticTableAlert}
          onOpenWaiterSheet={() => setWaiterSheetOpen(true)}
          onClose={() => {
            setTableTrackerOpen(false);
            setBottomNav('home');
          }}
        />
      )}

      {/* BottomSheet de Atendimento do Garçom (Chamar garçom / Fechar conta) */}
      {isTableMode && slug && tableCode && (
        <PublicWaiterActionSheet
          open={waiterSheetOpen}
          onClose={() => setWaiterSheetOpen(false)}
          tableNumber={tableStatus?.table?.number || tableDisplayNumber}
          activeAlert={tableStatus?.table?.pendingAlert ?? null}
          hasOrders={Boolean(tableStatus?.session && (tableStatus?.orders?.length ?? 0) > 0)}
          callingWaiter={callingWaiterBanner}
          onCallWaiter={handleCallWaiterFromSheet}
          onRequestCloseBill={() => {
            handleOpenTableAccount();
          }}
        />
      )}

      {/* 5. Perfil da Loja Drawer (Mais Informações - Padrão Anota AI) */}
      <Drawer
        anchor="right"
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        PaperProps={{
          sx: {
            width: '100%',
            maxWidth: 480,
            bgcolor: 'background.default',
          },
        }}
      >
        <Box sx={{ p: 2.5, overflowY: 'auto', height: '100%' }}>
          {/* Header com voltar */}
          <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 2.5 }}>
            <IconButton onClick={() => setProfileOpen(false)} sx={{ ml: -1 }}>
              <Iconify icon="eva:arrow-back-fill" />
            </IconButton>
            <Typography variant="h6" sx={{ fontWeight: 700 }}>
              Perfil da loja
            </Typography>
          </Stack>

          {/* Card com Logo e Nome */}
          <Card sx={{ p: 2.5, mb: 2.5, textAlign: 'center' }}>
            <Avatar
              src={store.logoUrl}
              sx={{
                width: 72,
                height: 72,
                mx: 'auto',
                mb: 1.5,
                bgcolor: 'primary.lighter',
                color: 'primary.darker',
                fontSize: 28,
                fontWeight: 700,
              }}
            >
              {store.storeName.charAt(0).toUpperCase()}
            </Avatar>
            <Typography variant="h6" sx={{ fontWeight: 700 }}>
              {store.storeName}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              {store.minOrderAmount && store.minOrderAmount > 0
                ? `Pedido mín. ${fCurrency(store.minOrderAmount)}`
                : 'Sem pedido mínimo'}
            </Typography>
          </Card>

          {/* Horário de Atendimento */}
          <Card sx={{ p: 2.5, mb: 2.5 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1.5 }}>
              Horário de atendimento
            </Typography>

            <Box
              sx={{
                p: 1.5,
                borderRadius: 1,
                bgcolor: storeStatus.isOpen ? 'success.lighter' : 'warning.lighter',
                color: storeStatus.isOpen ? 'success.darker' : 'warning.darker',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                mb: 2,
              }}
            >
              <Box
                sx={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  bgcolor: storeStatus.isOpen ? 'success.main' : 'warning.main',
                }}
              />
              {storeStatus.text}
            </Box>

            <Stack spacing={1} divider={<Divider sx={{ borderStyle: 'dashed' }} />}>
              {[
                'Domingo',
                'Segunda-feira',
                'Terça-feira',
                'Quarta-feira',
                'Quinta-feira',
                'Sexta-feira',
                'Sábado',
              ].map((dayName, idx) => {
                const todayIdx = new Date().getDay();
                const isToday = idx === todayIdx;
                const h = store.openingHours?.find((item) => Number(item.day) === idx);
                const isClosed = !h || h.closed;
                const hoursText = isClosed ? 'Fechado' : `${h.open} às ${h.close}`;

                return (
                  <Stack
                    key={dayName}
                    direction="row"
                    justifyContent="space-between"
                    alignItems="center"
                    sx={{
                      py: 0.5,
                      typography: 'body2',
                      fontWeight: isToday ? 700 : 400,
                      color: isToday ? 'primary.main' : 'text.primary',
                    }}
                  >
                    <Box>
                      {dayName} {isToday && '(Hoje)'}
                    </Box>
                    <Box sx={{ color: isClosed ? 'text.disabled' : undefined }}>{hoursText}</Box>
                  </Stack>
                );
              })}
            </Stack>
          </Card>

          {/* Formas de Pagamento */}
          <Card sx={{ p: 2.5, mb: 2.5 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1.5 }}>
              Formas de pagamento
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
              Pagamento na entrega ou retirada
            </Typography>
            <Stack spacing={1}>
              {store.paymentMethodsOnDelivery.map((method) => {
                const cfg = PAYMENT_METHOD_CONFIG[method] || PAYMENT_METHOD_CONFIG.cash;
                return (
                  <Stack
                    key={method}
                    direction="row"
                    spacing={1.5}
                    alignItems="center"
                    sx={{ p: 1, borderRadius: 1, bgcolor: 'background.neutral' }}
                  >
                    <Avatar
                      sx={{
                        width: 36,
                        height: 36,
                        bgcolor: alpha(cfg.color, 0.12),
                        color: cfg.color,
                      }}
                    >
                      <PaymentMethodIcon method={method} size={22} />
                    </Avatar>
                    <Box sx={{ flex: 1 }}>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                        <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                          {cfg.label}
                        </Typography>
                        <PaymentBrandLogos method={method} size={18} />
                      </Stack>
                      <Typography variant="caption" color="text.secondary">
                        {cfg.desc}
                      </Typography>
                    </Box>
                  </Stack>
                );
              })}
            </Stack>
          </Card>

          {/* Endereço */}
          {store.address && (store.address.street || store.address.city) && (
            <Card sx={{ p: 2.5 }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1.5 }}>
                Endereço
              </Typography>
              <Typography variant="body2" sx={{ mb: 1.5, color: 'text.secondary' }}>
                {[
                  store.address.street &&
                    `${store.address.street}${store.address.number ? `, ${store.address.number}` : ''}`,
                  store.address.complement,
                  store.address.neighborhood,
                  [store.address.city, store.address.state].filter(Boolean).join(' - '),
                  store.address.zipCode && `CEP: ${formatCep(store.address.zipCode)}`,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </Typography>
              <Button
                variant="outlined"
                color="inherit"
                size="small"
                startIcon={<Iconify icon="solar:map-point-bold" />}
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                  [
                    store.address.street,
                    store.address.number,
                    store.address.city,
                    store.address.state,
                  ]
                    .filter(Boolean)
                    .join(', ')
                )}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Ver no Google Maps
              </Button>
            </Card>
          )}
        </Box>
      </Drawer>

      {/* 7. Menu de Compartilhamento (WhatsApp com descrição da empresa + Copiar) */}
      <CustomPopover
        open={sharePopover.open}
        anchorEl={sharePopover.anchorEl}
        onClose={sharePopover.onClose}
        slotProps={{ arrow: { placement: 'top-right' } }}
      >
        <MenuList>
          {sharePayload && (
            <MenuItem
              component="a"
              href={sharePayload.whatsappShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={sharePopover.onClose}
            >
              <Iconify icon="ic:baseline-whatsapp" sx={{ color: '#25D366' }} />
              Compartilhar no WhatsApp
            </MenuItem>
          )}

          <MenuItem onClick={handleCopyShareText}>
            <Iconify icon="solar:document-text-bold" sx={{ color: 'primary.main' }} />
            Copiar link com descrição
          </MenuItem>

          <MenuItem onClick={handleCopyLinkOnly}>
            <Iconify icon="solar:copy-bold" sx={{ color: 'text.secondary' }} />
            Copiar apenas o link
          </MenuItem>

          {typeof navigator !== 'undefined' && 'share' in navigator && (
            <MenuItem onClick={handleNativeShare}>
              <Iconify icon="solar:share-bold" sx={{ color: 'info.main' }} />
              Mais opções...
            </MenuItem>
          )}
        </MenuList>
      </CustomPopover>
    </Box>
  );
}
