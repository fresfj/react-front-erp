import type { Batch } from 'src/api/firestore/batches';
import type { Product } from 'src/api/firestore/products';
import type { Customer } from 'src/api/firestore/customers';
import type { Enterprise } from 'src/api/firestore/platform';
import type { CashSession } from 'src/api/firestore/cash-sessions';
import type { Sale, SaleItem, SalePayment, DeliveryType, PaymentMethod } from 'src/api/firestore/sales';
import type {
  ComplementGroup,
  SelectedProductComplement,
} from 'src/sections/inventory/product/complement-rules';

import { useRef, useMemo, useState, useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';
import Tab from '@mui/material/Tab';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Avatar from '@mui/material/Avatar';
import Divider from '@mui/material/Divider';
import Tooltip from '@mui/material/Tooltip';
import MenuItem from '@mui/material/MenuItem';
import Grid from '@mui/material/Unstable_Grid2';
import TextField from '@mui/material/TextField';
import { useTheme } from '@mui/material/styles';
import IconButton from '@mui/material/IconButton';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import LoadingButton from '@mui/lab/LoadingButton';
import ListItemText from '@mui/material/ListItemText';
import useMediaQuery from '@mui/material/useMediaQuery';
import InputAdornment from '@mui/material/InputAdornment';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';
import { RouterLink } from 'src/routes/components';

import { useBoolean } from 'src/hooks/use-boolean';

import { fPercent, fCurrency } from 'src/utils/format-number';
import { getFirebaseErrorMessage } from 'src/utils/firebase-error';
import { getEffectiveProductPrice } from 'src/utils/product-pricing';

import { CONFIG } from 'src/config-global';
import { useTranslate } from 'src/locales';
import { varAlpha } from 'src/theme/styles';
import { DashboardContent } from 'src/layouts/dashboard';
import { listProducts } from 'src/api/firestore/products';
import { getEnterprise } from 'src/api/firestore/platform';
import { enqueueNfceAfterSale } from 'src/api/firestore/nfce';
import { listSales, createSale } from 'src/api/firestore/sales';
import { seedDemoErpCatalog } from 'src/api/firestore/seed-demo';
import { listCashSessions } from 'src/api/firestore/cash-sessions';
import { listAvailableBatchesFIFO } from 'src/api/firestore/batches';
import { recordPosLoyaltyTransactionCf } from 'src/api/firestore/loyalty';
import { listComplementGroups } from 'src/api/firestore/product-complements';
import { listCustomers, formatCustomerFullAddress } from 'src/api/firestore/customers';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';
import { CustomTabs } from 'src/components/custom-tabs';
import { EmptyContent } from 'src/components/empty-content';
import { SvgColor, svgColorClasses } from 'src/components/svg-color';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import {
  PaymentBrandLogos,
  PaymentMethodIcon,
  PAYMENT_METHOD_BRANDS,
} from 'src/components/payment-method-icon';

import { CustomerListDialog } from 'src/sections/customer/customer-list-dialog';
import { IncrementerButton } from 'src/sections/product/components/incrementer-button';
import { CustomerQuickNewDialog } from 'src/sections/customer/customer-quick-new-dialog';
import { calculateClientRewardDiscount } from 'src/sections/public-store/wallet-platform';
import {
  buildCartLineKey,
  formatComplementsSummaryText,
} from 'src/sections/inventory/product/complement-rules';

import { useAuthContext } from 'src/auth/hooks';

import { SaleDetailsView } from './sale-details-view';
import { ProductListDialog } from '../product-list-dialog';
import { usePosFocusMode } from '../pos-focus-mode-context';
import { summarizeSessionSales } from '../pos-session-sales';
import { PosLoyaltyCardDialog } from '../pos-loyalty-card-dialog';
import { PosSessionSalesStrip } from '../pos-session-sales-strip';
import { PosBarcodeScanDialog } from '../pos-barcode-scan-dialog';
import { PosProductComplementsDialog } from '../pos-product-complements-dialog';
import { getSavedPosCart, setSavedPosCart, clearSavedPosCart } from '../pos-cart-store';
import {
  playPosScanError,
  playPosScanSuccess,
  unlockPosScanAudio,
} from '../pos-scan-audio';
import {
  pickFifoBatch,
  PAYMENT_METHODS,
  generateSaleCode,
  calculatePosTotals,
} from '../pos-calculator';
import {
  readPosCatalogCache,
  writePosCatalogCache,
  prefetchPosCatalogImages,
} from '../pos-catalog-cache';
import {
  createScanGate,
  markScanAbsent,
  normalizeBarcode,
  shouldAcceptScan,
  findProductByBarcode,
} from '../pos-barcode-lookup';

import type { ProductSelectionOptions } from '../product-list-dialog';
import type { AppliedPosLoyaltyCard } from '../pos-loyalty-card-dialog';

// ----------------------------------------------------------------------

type CartRow = {
  key: string;
  productId: string;
  productName: string;
  productSku: string;
  imageUrl?: string;
  unit: string;
  qty: number;
  /** Preço efetivo (já com promo do cadastro). */
  unitPrice: number;
  /** Preço de tabela (salePrice) — só para UI tipo catálogo. */
  basePrice: number;
  unitCost: number;
  /** Badge de promo do produto (ex. -10%), só display. */
  discountBadge: string | null;
  /** Desconto R$ adicional no PDV — sempre 0 (promo vem no unitPrice). */
  lineDiscount: number;
  batchId: string;
  lotCode: string;
  lineKey?: string;
  complements?: SelectedProductComplement[];
  notes?: string;
};

type PosCheckoutViewProps = {
  standalone?: boolean;
};

export function PosCheckoutView({ standalone = false }: PosCheckoutViewProps) {
  const { t } = useTranslate('common');
  const muiTheme = useTheme();
  const isMobile = useMediaQuery(muiTheme.breakpoints.down('sm'));
  const router = useRouter();
  const { user } = useAuthContext();
  const { focused } = usePosFocusMode();
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState(false);
  const [completedSaleId, setCompletedSaleId] = useState<string | null>(null);

  useEffect(() => {
    const onFsChange = () => setIsBrowserFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleBrowserFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore browser fullscreen errors
    }
  };

  const handleOpenStandaloneTerminal = () => {
    const opened = window.open(paths.posTerminal, '_blank', 'noopener,noreferrer');
    if (!opened) {
      router.push(paths.posTerminal);
    }
  };

  const customerPicker = useBoolean();
  const quickCustomerModal = useBoolean();
  const productCatalogModal = useBoolean();
  const loyaltyDialog = useBoolean();
  const scanModal = useBoolean();

  const enterpriseId = user?.enterpriseId as string | undefined;
  const isAdmin = Boolean(user?.platformAdmin) || user?.role === 'admin';
  const canViewFinancialMargins = isAdmin;

  const [products, setProducts] = useState<Product[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [complementGroups, setComplementGroups] = useState<ComplementGroup[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [cart, setCart] = useState<CartRow[]>(() => getSavedPosCart<CartRow>());

  useEffect(() => {
    setSavedPosCart(cart);
  }, [cart]);

  useEffect(() => {
    const unlock = () => unlockPosScanAudio();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const [enterprise, setEnterprise] = useState<Enterprise | null>(null);
  const [appliedLoyaltyCard, setAppliedLoyaltyCard] = useState<AppliedPosLoyaltyCard | null>(null);
  const [discountInput, setDiscountInput] = useState<string>('');
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [payments, setPayments] = useState<SalePayment[]>([{ method: 'pix', amount: 0 }]);
  const [deliveryType, setDeliveryType] = useState<DeliveryType>('pickup');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryFee, setDeliveryFee] = useState<number>(0);
  const [notes, setNotes] = useState('');
  const [openCashSession, setOpenCashSession] = useState<CashSession | null>(null);
  const [cashChecked, setCashChecked] = useState(false);
  const [sessionSales, setSessionSales] = useState<Sale[]>([]);
  const [sessionSalesLoading, setSessionSalesLoading] = useState(false);
  const [scanComplementProduct, setScanComplementProduct] = useState<Product | null>(null);

  const scanGateRef = useRef(createScanGate());

  const loadData = useCallback(async () => {
    if (!enterpriseId) return;
    let hadCache = false;
    const cached = await readPosCatalogCache(enterpriseId);
    if (cached?.length) {
      setProducts(cached.filter((p) => p.active));
      hadCache = true;
    }
    try {
      let [prods, availBatches, custs, ent, cashList, compGroups] = await Promise.all([
        listProducts(enterpriseId),
        listAvailableBatchesFIFO(enterpriseId),
        listCustomers(enterpriseId),
        getEnterprise(enterpriseId),
        listCashSessions(enterpriseId),
        listComplementGroups(enterpriseId).catch(() => [] as ComplementGroup[]),
      ]);

      if (prods.length === 0) {
        try {
          await seedDemoErpCatalog(enterpriseId);
          [prods, availBatches, custs, ent, cashList, compGroups] = await Promise.all([
            listProducts(enterpriseId),
            listAvailableBatchesFIFO(enterpriseId),
            listCustomers(enterpriseId),
            getEnterprise(enterpriseId),
            listCashSessions(enterpriseId),
            listComplementGroups(enterpriseId).catch(() => [] as ComplementGroup[]),
          ]);
        } catch (seedError) {
          // Operador PDV não tem write em products — seed é best-effort (admin/gestor).
          console.warn(seedError);
        }
      }

      const active = prods.filter((p) => p.active);
      setProducts(active);
      await writePosCatalogCache(enterpriseId, active);
      prefetchPosCatalogImages(active.map((p) => p.imageUrl || '').filter(Boolean));
      setBatches(availBatches);
      setComplementGroups(compGroups.filter((g) => g.active));
      setCustomers(custs.filter((c) => c.active));
      setEnterprise(ent);
      setOpenCashSession(cashList.find((s) => s.status === 'open') || null);
      setCashChecked(true);
      if (ent?.defaultDeliveryFee) {
        setDeliveryFee(Number(ent.defaultDeliveryFee));
      }
      try {
        setSessionSalesLoading(true);
        setSessionSales(await listSales(enterpriseId));
      } catch {
        setSessionSales([]);
      } finally {
        setSessionSalesLoading(false);
      }
    } catch (error) {
      console.error(error);
      if (hadCache) {
        toast.warning(t('pos.catalogCacheStale'));
      } else {
        toast.error(
          getFirebaseErrorMessage(
            error,
            'Não foi possível carregar o catálogo do PDV (produtos/estoque)'
          )
        );
      }
      setCashChecked(true);
      setSessionSalesLoading(false);
    }
  }, [enterpriseId, t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.ean && p.ean.toLowerCase().includes(q)) ||
        (p.category && p.category.toLowerCase().includes(q)) ||
        (p.variant && p.variant.toLowerCase().includes(q))
    );
  }, [products, searchQuery]);

  const handleAddProduct = useCallback(
    (product: Product, options?: ProductSelectionOptions) => {
      const fifoBatch = pickFifoBatch(batches, product.id);
      const pricing = getEffectiveProductPrice(product);
      const activeComplements = options?.complements?.filter((c) => c.qty > 0);
      const trimmedNotes = options?.notes?.trim() || undefined;
      const complementsTotal = (activeComplements ?? []).reduce(
        (acc, c) => acc + c.unitPrice * c.qty,
        0
      );
      const unitPrice = Math.round((pricing.effectivePrice + complementsTotal) * 100) / 100;
      const addQty = Math.max(1, options?.qty ?? 1);
      const lineKey = buildCartLineKey(product.id, activeComplements, trimmedNotes);
      const complementsLabel = formatComplementsSummaryText(activeComplements);
      const baseDisplayName = product.variant
        ? `${product.name} (${product.variant})`
        : product.name;
      const extraDetails = [complementsLabel, trimmedNotes ? `Obs: ${trimmedNotes}` : '']
        .filter(Boolean)
        .join(' · ');
      const productName = extraDetails ? `${baseDisplayName} — ${extraDetails}` : baseDisplayName;
      const unitCost = fifoBatch
        ? fifoBatch.unitCost
        : typeof product.costPrice === 'number'
          ? product.costPrice
          : 0;

      setCart((prev) => {
        const existingIdx = prev.findIndex(
          (item) =>
            (item.lineKey ?? item.productId) === lineKey &&
            item.batchId === (fifoBatch?.id || '')
        );
        if (existingIdx >= 0) {
          const updated = [...prev];
          updated[existingIdx] = {
            ...updated[existingIdx],
            qty: updated[existingIdx].qty + addQty,
          };
          return updated;
        }

        return [
          ...prev,
          {
            key: `${product.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            lineKey,
            productId: product.id,
            productName,
            productSku: product.sku,
            imageUrl: product.imageUrl,
            unit: product.unit,
            qty: addQty,
            unitPrice,
            basePrice: pricing.basePrice,
            discountBadge: pricing.discountBadge,
            unitCost,
            lineDiscount: 0,
            batchId: fifoBatch?.id || '',
            lotCode: fifoBatch?.lotCode || '',
            complements: activeComplements,
            notes: trimmedNotes,
          },
        ];
      });
      playPosScanSuccess();
    },
    [batches]
  );

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && filteredCatalog.length > 0) {
      e.preventDefault();
      handleAddProduct(filteredCatalog[0]);
      setSearchQuery('');
    }
  };

  const sessionSummary = useMemo(
    () => summarizeSessionSales(sessionSales, openCashSession),
    [openCashSession, sessionSales]
  );

  const applyScannedCode = useCallback(
    (raw: string, source: 'camera' | 'manual') => {
      const code = normalizeBarcode(raw);
      if (!code) return;

      if (source === 'camera') {
        const verdict = shouldAcceptScan(scanGateRef.current, code, Date.now());
        scanGateRef.current = verdict.next;
        if (!verdict.accept) return;
      }

      const product = findProductByBarcode(products, code);
      if (!product) {
        playPosScanError();
        toast.error(t('pos.scanUnknown', { code }));
        return;
      }

      const existing = [...cart].reverse().find((row) => row.productId === product.id);
      const hasComplements = complementGroups.some(
        (group) => group.active && (group.productIds ?? []).includes(product.id)
      );

      if (hasComplements && existing) {
        handleAddProduct(product, {
          qty: 1,
          complements: existing.complements,
          notes: existing.notes,
        });
        return;
      }

      if (hasComplements) {
        setScanComplementProduct(product);
        return;
      }

      handleAddProduct(product);
    },
    [cart, complementGroups, handleAddProduct, products, t]
  );

  const handleBatchChange = (rowKey: string, batchId: string) => {
    const chosenBatch = batches.find((b) => b.id === batchId);
    setCart((prev) =>
      prev.map((row) => {
        if (row.key !== rowKey) return row;
        const prod = products.find((p) => p.id === row.productId);
        return {
          ...row,
          batchId: chosenBatch?.id || '',
          lotCode: chosenBatch?.lotCode || '',
          unitCost: chosenBatch ? chosenBatch.unitCost : prod?.costPrice ?? row.unitCost,
        };
      })
    );
  };

  const handleQtyChange = (rowKey: string, nextQty: number) => {
    const currentRow = cart.find((r) => r.key === rowKey);
    if (currentRow && nextQty > currentRow.qty) {
      playPosScanSuccess();
    }
    setCart((prev) =>
      prev.map((row) => {
        if (row.key !== rowKey) return row;
        const qty = Math.max(1, nextQty);
        const gross = qty * row.unitPrice;
        const lineDiscount = Math.min(gross, Math.max(0, row.lineDiscount));
        return { ...row, qty, lineDiscount };
      })
    );
  };

  const handleRemoveCartRow = (rowKey: string) => {
    setCart((prev) => prev.filter((row) => row.key !== rowKey));
  };

  const calculateMethodFee = useCallback(
    (method: PaymentMethod, amount: number, installments?: number) => {
      if (!enterprise || amount <= 0) return { feeRate: 0, feeAmount: 0 };
      let rate = 0;
      let fixed = 0;
      switch (method) {
        case 'credit_card': {
          const baseRate = Number(enterprise.creditCardFeeRate || 0);
          const extraRate =
            installments && installments > 1
              ? Number(enterprise.creditCardInstallmentFeeRate || 0) * (installments - 1)
              : 0;
          rate = baseRate + extraRate;
          break;
        }
        case 'debit_card':
          rate = Number(enterprise.debitCardFeeRate || 0);
          break;
        case 'pix':
          rate = Number(enterprise.pixFeeRate || 0);
          fixed = Number(enterprise.pixFeeFixed || 0);
          break;
        case 'credit_tab':
          rate = Number(enterprise.creditTabFeeRate || 0);
          break;
        case 'cash':
        default:
          rate = 0;
          fixed = 0;
          break;
      }
      const feeAmount = Math.round((amount * (rate / 100) + fixed) * 100) / 100;
      return { feeRate: rate, feeAmount };
    },
    [enterprise]
  );

  const enrichedPayments = useMemo(() => payments.map((p) => {
      const { feeRate, feeAmount } = calculateMethodFee(p.method, p.amount, p.installments);
      return {
        ...p,
        feeRate,
        feeAmount,
      };
    }), [payments, calculateMethodFee]);

  const totalPaymentFees = useMemo(
    () => enrichedPayments.reduce((acc, p) => acc + (p.feeAmount || 0), 0),
    [enrichedPayments]
  );

  const passFeesToCustomer = Boolean(enterprise?.passPaymentFeesToCustomer);
  const surchargeAmount = passFeesToCustomer ? totalPaymentFees : 0;
  const effectiveDeliveryFee = deliveryType === 'delivery' ? deliveryFee : 0;

  const cartSubtotal = useMemo(
    () =>
      Math.round(
        cart.reduce((acc, item) => {
          const gross =
            Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.unitPrice) || 0);
          const ld = Math.min(gross, Math.max(0, Number(item.lineDiscount) || 0));
          return acc + (gross - ld);
        }, 0) * 100
      ) / 100,
    [cart]
  );

  const loyaltyRewardPreview = useMemo(() => {
    if (!appliedLoyaltyCard?.redeemReward) {
      return { discountAmount: 0, label: '' };
    }
    return calculateClientRewardDiscount(appliedLoyaltyCard.loyaltyConfig, cartSubtotal);
  }, [appliedLoyaltyCard, cartSubtotal]);

  const loyaltyDiscountAmount = loyaltyRewardPreview.discountAmount;
  const totalOrderDiscount = Math.round((discountAmount + loyaltyDiscountAmount) * 100) / 100;

  const summary = useMemo(
    () =>
      calculatePosTotals({
        items: cart.map((c) => ({
          productId: c.productId,
          qty: c.qty,
          unitPrice: c.unitPrice,
          unitCost: c.unitCost,
          lineDiscount: c.lineDiscount,
        })),
        discountAmount: totalOrderDiscount,
        deliveryFee: effectiveDeliveryFee,
        surchargeAmount,
        payments: enrichedPayments,
        role: user?.role,
      }),
    [cart, totalOrderDiscount, effectiveDeliveryFee, surchargeAmount, enrichedPayments, user?.role]
  );

  const { catalogGross, lineDiscountsTotal } = useMemo(() => {
    let gross = 0;
    let lineDisc = 0;
    cart.forEach((item) => {
      const qty = Math.max(0, Number(item.qty) || 0);
      const price = Math.max(0, Number(item.unitPrice) || 0);
      const itemGross = qty * price;
      gross += itemGross;
      lineDisc += Math.min(itemGross, Math.max(0, Number(item.lineDiscount) || 0));
    });
    return {
      catalogGross: Math.round(gross * 100) / 100,
      lineDiscountsTotal: Math.round(lineDisc * 100) / 100,
    };
  }, [cart]);

  const manualDiscountAllowed =
    catalogGross > 0
      ? ((lineDiscountsTotal + discountAmount) / catalogGross) * 100 <=
        summary.maxAllowedDiscountPercent + 0.0001
      : true;

  const effectiveDiscountAllowed =
    loyaltyDiscountAmount > 0 ? manualDiscountAllowed : summary.discountAllowed;

  useEffect(() => {
    if (payments.length === 1) {
      if (payments[0].method !== 'cash') {
        if (payments[0].amount !== summary.total) {
          setPayments((prev) => [{ ...prev[0], amount: summary.total }]);
        }
      } else if (payments[0].amount === 0 && summary.total > 0) {
        setPayments((prev) => [{ ...prev[0], amount: summary.total }]);
      }
    }
  }, [payments, summary.total]);

  const handleApplyDiscount = () => {
    const val = Math.max(0, Number(discountInput) || 0);
    setDiscountAmount(val);
  };

  const handleCompleteSale = useCallback(async () => {
    if (!enterpriseId) {
      toast.error(t('pos.errorMissingEnterprise'));
      return;
    }
    if (!cart.length) {
      toast.error(t('pos.errorEmptyCart'));
      return;
    }
    if (!effectiveDiscountAllowed) {
      toast.error(
        t('pos.errorDiscountLimit', {
          percent: summary.combinedDiscountPercent,
          max: summary.maxAllowedDiscountPercent,
        })
      );
      return;
    }
    if (!summary.isPaymentComplete) {
      toast.error(t('pos.errorInsufficientPayment'));
      return;
    }
    if (summary.creditTabAmount > 0 && !selectedCustomer) {
      toast.error(
        t('pos.errorCreditTabRequiresCustomer', {
          defaultValue: 'Selecione ou cadastre um cliente para vender no Crediário / Fiado.',
        })
      );
      customerPicker.onTrue();
      return;
    }

    if (deliveryType === 'delivery') {
      if (!selectedCustomer) {
        toast.error('Para entrega / delivery, vincule ou cadastre um cliente com endereço.');
        customerPicker.onTrue();
        return;
      }
      const finalAddress = deliveryAddress.trim() || formatCustomerFullAddress(selectedCustomer);
      if (!finalAddress) {
        toast.error('Informe o endereço de entrega do cliente.');
        return;
      }
    }

    if (!openCashSession) {
      toast.error('Caixa fechado! Abra o caixa em Financeiro → Caixa antes de realizar vendas.');
      return;
    }

    setSubmitting(true);
    try {
      const saleItems: SaleItem[] = cart.map((c) => {
        const batch = batches.find((b) => b.id === c.batchId);
        const gross = c.qty * c.unitPrice;
        const ld = Math.min(gross, Math.max(0, Number(c.lineDiscount) || 0));
        return {
          productId: c.productId,
          productName: c.productName,
          productSku: c.productSku,
          unit: c.unit,
          qty: Number(c.qty),
          unitPrice: Number(c.unitPrice),
          unitCost: Number(c.unitCost),
          lineDiscount: ld > 0 ? ld : 0,
          lineTotal: Math.round((gross - ld) * 100) / 100,
          batchId: c.batchId || undefined,
          lotCode: c.lotCode || undefined,
          batchCurrentRemaining: batch?.remainingQty,
        };
      });

      const saleId = await createSale(enterpriseId, {
        code: generateSaleCode(),
        customerId: selectedCustomer?.id,
        customerName: selectedCustomer?.name,
        customerDocument: selectedCustomer?.document,
        customerPhone: selectedCustomer?.phone,
        customerEmail: selectedCustomer?.email,
        customerAddress: formatCustomerFullAddress(selectedCustomer) || undefined,
        customerCurrentDebt: selectedCustomer?.currentDebt,
        creditTabAmount: summary.creditTabAmount,
        sellerUid: user?.id,
        sellerEmail: user?.email,
        items: saleItems,
        subtotal: summary.subtotal,
        discountAmount: summary.discountAmount,
        discountPercent: summary.discountPercent,
        total: summary.total,
        totalCost: summary.totalCost,
        grossProfit: summary.grossProfit,
        payments: enrichedPayments.filter((p) => p.amount > 0),
        paidAmount: summary.paidAmount,
        changeAmount: summary.changeAmount,
        deliveryType,
        deliveryAddress:
          deliveryType === 'delivery'
            ? deliveryAddress.trim() || formatCustomerFullAddress(selectedCustomer) || undefined
            : undefined,
        deliveryFee: effectiveDeliveryFee,
        paymentFeeAmount: totalPaymentFees,
        feesPassedToCustomer: passFeesToCustomer,
        surchargeAmount,
        channel: 'pos',
        cashSessionId: openCashSession.id,
        notes: notes.trim() || undefined,
      });

      await enqueueNfceAfterSale(enterpriseId, saleId, enterprise?.nfceEnabled);

      const loyaltyToRecord = appliedLoyaltyCard;
      const saleFinalTotal = summary.total;

      toast.success(t('pos.createSuccess'));

      if (loyaltyToRecord) {
        try {
          const loyaltyResult = await recordPosLoyaltyTransactionCf({
            enterpriseId,
            phoneDigits: loyaltyToRecord.card.phoneDigits,
            customerName: loyaltyToRecord.card.customerName || selectedCustomer?.name,
            saleId,
            saleTotal: saleFinalTotal,
            redeemReward: loyaltyToRecord.redeemReward,
          });
          const updatedStamps =
            loyaltyResult.card?.stampsCount ?? loyaltyToRecord.card.stampsCount;
          const stampsGoal = loyaltyToRecord.loyaltyConfig.stampsGoal || 10;
          if (loyaltyToRecord.redeemReward) {
            toast.success(
              `Recompensa resgatada e fidelidade atualizada (${updatedStamps}/${stampsGoal} selos)!`
            );
          } else {
            toast.success(`Fidelidade atualizada: ${updatedStamps}/${stampsGoal} selos.`);
          }
        } catch (loyaltyError) {
          console.warn('recordPosLoyaltyTransactionCf failed:', loyaltyError);
          toast.warning(
            'Venda concluída! Pontuação fidelidade não pôde ser sincronizada offline.'
          );
        }
      }

      clearSavedPosCart();
      setCart([]);
      setSelectedCustomer(null);
      setAppliedLoyaltyCard(null);
      setSearchQuery('');
      setDiscountInput('');
      setDiscountAmount(0);
      setPayments([{ method: 'pix', amount: 0 }]);
      setDeliveryType('pickup');
      setDeliveryAddress('');
      setDeliveryFee(0);
      setNotes('');

      if (standalone) {
        setCompletedSaleId(saleId);
        loadData();
        listSales(enterpriseId).then(setSessionSales).catch(() => setSessionSales([]));
      } else {
        listSales(enterpriseId).then(setSessionSales).catch(() => setSessionSales([]));
        router.push(paths.dashboard.pos.saleDetails(saleId));
      }
    } catch (error) {
      console.error(error);
      toast.error(getFirebaseErrorMessage(error, t('pos.createError')));
    } finally {
      setSubmitting(false);
    }
  }, [
    appliedLoyaltyCard,
    batches,
    cart,
    customerPicker,
    deliveryAddress,
    deliveryType,
    effectiveDeliveryFee,
    effectiveDiscountAllowed,
    enterprise?.nfceEnabled,
    enterpriseId,
    enrichedPayments,
    loadData,
    notes,
    openCashSession,
    passFeesToCustomer,
    router,
    selectedCustomer,
    setSessionSales,
    standalone,
    summary,
    surchargeAmount,
    t,
    totalPaymentFees,
    user?.email,
    user?.id,
  ]);

  // Totals block matching OrderDetailsItems
  const renderOrderTotals = (
    <Stack
      spacing={2}
      alignItems="flex-end"
      sx={{ p: 3, textAlign: 'right', typography: 'body2' }}
    >
      <Stack direction="row">
        <Box sx={{ color: 'text.secondary' }}>{t('pos.fields.subtotal')}</Box>
        <Box sx={{ width: 160, typography: 'subtitle2' }}>{fCurrency(summary.subtotal)}</Box>
      </Stack>

      {(loyaltyDiscountAmount === 0 || discountAmount > 0) && (
        <Stack direction="row">
          <Box sx={{ color: 'text.secondary' }}>{t('pos.fields.discountAmount')}</Box>
          <Box
            sx={{
              width: 160,
              ...((loyaltyDiscountAmount > 0 ? discountAmount : summary.discountAmount) > 0 && {
                color: 'error.main',
              }),
            }}
          >
            {loyaltyDiscountAmount > 0
              ? `- ${fCurrency(discountAmount)} (${fPercent(
                  summary.subtotal > 0 ? (discountAmount / summary.subtotal) * 100 : 0
                )})`
              : summary.discountAmount > 0
                ? `- ${fCurrency(summary.discountAmount)} (${fPercent(summary.discountPercent)})`
                : '—'}
          </Box>
        </Stack>
      )}

      {appliedLoyaltyCard?.redeemReward &&
        (loyaltyDiscountAmount > 0 || Boolean(loyaltyRewardPreview.label)) && (
          <Stack direction="row">
            <Box sx={{ color: 'success.main' }}>
              Recompensa fidelidade
              {loyaltyRewardPreview.label ? ` (${loyaltyRewardPreview.label})` : ''}
            </Box>
            <Box sx={{ width: 160, color: 'success.main', typography: 'subtitle2' }}>
              {loyaltyDiscountAmount > 0 ? `- ${fCurrency(loyaltyDiscountAmount)}` : 'Brinde'}
            </Box>
          </Stack>
        )}

      {deliveryType === 'delivery' && deliveryFee > 0 && (
        <Stack direction="row">
          <Box sx={{ color: 'text.secondary' }}>Taxa de entrega</Box>
          <Box sx={{ width: 160 }}>+ {fCurrency(deliveryFee)}</Box>
        </Stack>
      )}

      {surchargeAmount > 0 && (
        <Stack direction="row">
          <Box sx={{ color: 'text.secondary' }}>Acréscimo (Taxa de pagamento)</Box>
          <Box sx={{ width: 160, color: 'warning.main' }}>+ {fCurrency(surchargeAmount)}</Box>
        </Stack>
      )}

      {!passFeesToCustomer && totalPaymentFees > 0 && (
        <Stack direction="row">
          <Box sx={{ color: 'text.disabled', typography: 'caption' }}>
            Taxa maquininha (despesa da loja DRE)
          </Box>
          <Box sx={{ width: 160, color: 'text.disabled', typography: 'caption' }}>
            - {fCurrency(totalPaymentFees)}
          </Box>
        </Stack>
      )}

      {canViewFinancialMargins && (
        <>
          <Stack direction="row">
            <Box sx={{ color: 'text.secondary' }}>{t('pos.fields.totalCost')}</Box>
            <Box sx={{ width: 160 }}>{fCurrency(summary.totalCost)}</Box>
          </Stack>

          <Stack direction="row">
            <Box sx={{ color: 'text.secondary' }}>{t('pos.fields.grossProfit')}</Box>
            <Box sx={{ width: 160, color: 'success.main', typography: 'subtitle2' }}>
              {fCurrency(summary.grossProfit)}
            </Box>
          </Stack>
        </>
      )}

      <Stack direction="row" sx={{ typography: 'h4' }}>
        <div>{t('pos.fields.total')}</div>
        <Box sx={{ width: 160, color: 'primary.main', typography: 'h4' }}>
          {fCurrency(summary.total)}
        </Box>
      </Stack>
    </Stack>
  );

  const wrapperSx = standalone
    ? {
        minHeight: '100dvh',
        width: '100%',
        bgcolor: 'background.default',
        px: { xs: 1.5, sm: 2.5, md: 3 },
        py: { xs: 1.5, sm: 2 },
      }
    : undefined;

  const ContentWrapper = standalone ? Box : DashboardContent;
  const contentWrapperProps = standalone
    ? { sx: wrapperSx }
    : { maxWidth: 'xl' as const, sx: focused ? { pt: 1, pb: 2 } : undefined };

  if (standalone && completedSaleId) {
    return (
      <SaleDetailsView
        saleId={completedSaleId}
        standalone
        onNewSale={() => setCompletedSaleId(null)}
      />
    );
  }

  return (
    <>
      <ContentWrapper {...contentWrapperProps}>
        {standalone ? (
          <Stack
            direction="row"
            alignItems="center"
            justifyContent="space-between"
            spacing={1.5}
            sx={{ mb: 1.5 }}
          >
            <Stack direction="row" alignItems="center" spacing={1}>
              <Iconify icon="solar:shop-2-bold-duotone" width={24} sx={{ color: 'primary.main' }} />
              <Typography variant="h6" sx={{ fontWeight: 800 }}>
                {isMobile ? 'PDV' : t('pos.checkoutHeading')}
              </Typography>
            </Stack>

            <Stack direction="row" spacing={1} alignItems="center">
              <Button
                size="small"
                variant="outlined"
                color="inherit"
                onClick={handleToggleBrowserFullscreen}
                startIcon={
                  <Iconify
                    icon={
                      isBrowserFullscreen
                        ? 'solar:quit-full-screen-bold'
                        : 'solar:full-screen-bold'
                    }
                    width={16}
                  />
                }
              >
                {isBrowserFullscreen ? 'Sair' : 'Tela cheia'}
              </Button>
              <Button
                size="small"
                variant="soft"
                color="inherit"
                component={RouterLink}
                href={paths.dashboard.pos.root}
                startIcon={<Iconify icon="eva:arrow-back-fill" width={16} />}
              >
                Voltar ao ERP
              </Button>
            </Stack>
          </Stack>
        ) : (
          <CustomBreadcrumbs
            heading={focused ? undefined : isMobile ? 'PDV' : t('pos.checkoutHeading')}
            links={
              focused
                ? []
                : [
                    { name: t('app.dashboard'), href: paths.dashboard.root },
                    { name: t('nav.pos'), href: paths.dashboard.pos.root },
                    { name: t('pos.checkoutHeading') },
                  ]
            }
            action={
              <Stack direction="row" spacing={isMobile ? 1 : 1.5} alignItems="center">
                <Tooltip title={t('pos.focusEnter')}>
                  <IconButton
                    onClick={handleOpenStandaloneTerminal}
                    aria-label={t('pos.focusEnter')}
                    sx={{
                      [`& .${svgColorClasses.root}`]: {
                        background: (theme) =>
                          `linear-gradient(135deg, ${theme.vars.palette.grey[500]} 0%, ${theme.vars.palette.grey[600]} 100%)`,
                      },
                    }}
                  >
                    <SvgColor
                      src={`${CONFIG.site.basePath}/assets/icons/setting/ic-full-screen.svg`}
                      sx={{ width: 18, height: 18 }}
                    />
                  </IconButton>
                </Tooltip>
              {!focused &&
                (isMobile ? (
                  <>
                    <Tooltip title={t('nav.cash', { defaultValue: 'Fechar Caixa' })}>
                      <IconButton
                        component={RouterLink}
                        href={paths.dashboard.cash.root}
                        aria-label={t('nav.cash', { defaultValue: 'Fechar Caixa' })}
                        sx={{
                          borderRadius: 1,
                          color: 'info.dark',
                          bgcolor: varAlpha(muiTheme.vars.palette.info.mainChannel, 0.16),
                          '&:hover': {
                            bgcolor: varAlpha(muiTheme.vars.palette.info.mainChannel, 0.24),
                          },
                        }}
                      >
                        <Iconify icon="solar:wad-of-money-bold" width={20} />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title={t('pos.viewSales')}>
                      <IconButton
                        component={RouterLink}
                        href={paths.dashboard.pos.sales}
                        aria-label={t('pos.viewSales')}
                        sx={{
                          borderRadius: 1,
                          border: `1px solid ${varAlpha(muiTheme.vars.palette.grey['500Channel'], 0.32)}`,
                        }}
                      >
                        <Iconify icon="solar:history-bold" width={20} />
                      </IconButton>
                    </Tooltip>
                  </>
                ) : (
                  <>
                    <Button
                      component={RouterLink}
                      href={paths.dashboard.cash.root}
                      variant="soft"
                      color="info"
                      startIcon={<Iconify icon="solar:wad-of-money-bold" />}
                    >
                      {t('nav.cash', { defaultValue: 'Fechar Caixa' })}
                    </Button>
                    <Button
                      component={RouterLink}
                      href={paths.dashboard.pos.sales}
                      variant="outlined"
                      startIcon={<Iconify icon="solar:history-bold" />}
                    >
                      {t('pos.viewSales')}
                    </Button>
                  </>
                ))}
            </Stack>
          }
          sx={{ mb: focused ? 1 : { xs: 3, md: 5 } }}
        />
        )}

        {cashChecked && !openCashSession && (
          <Alert
            severity="warning"
            sx={{ mb: 3 }}
            action={
              <Button
                component={RouterLink}
                href={paths.dashboard.cash.root}
                color="inherit"
                size="small"
                variant="outlined"
              >
                Abrir Caixa
              </Button>
            }
          >
            <strong>Caixa fechado!</strong> Abra uma sessão de caixa em{' '}
            <strong>Financeiro → Caixa</strong> antes de realizar qualquer venda no PDV.
          </Alert>
        )}

        {!enterpriseId && (
          <EmptyContent filled title={t('pos.errorMissingEnterprise')} sx={{ py: 10 }} />
        )}

        {enterpriseId && (
          <Grid container spacing={3}>
            {/* Left column (md=8): Barcode Search + Cart with IncrementerButton (- 1 +) */}
            <Grid xs={12} md={8}>
                <PosSessionSalesStrip
                  cashChecked={cashChecked}
                  cashOpen={Boolean(openCashSession)}
                  loading={sessionSalesLoading}
                  count={sessionSummary.count}
                  total={sessionSummary.total}
                />
                <Card>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ p: 2.5, pb: 0 }}>
                    <TextField
                      fullWidth
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={handleSearchKeyDown}
                      placeholder="Bipar EAN-13, código SKU ou pesquisar nome do produto e teclar Enter..."
                      InputProps={{
                        startAdornment: (
                          <InputAdornment position="start">
                            <Iconify icon="solar:barcode-scan-bold-duotone" sx={{ color: 'text.disabled' }} />
                          </InputAdornment>
                        ),
                      }}
                    />
                    <Button
                      variant="contained"
                      color="primary"
                      onClick={scanModal.onTrue}
                      startIcon={<Iconify icon="solar:camera-bold" />}
                      sx={{ flexShrink: 0 }}
                    >
                      {t('pos.scanButton')}
                    </Button>
                    <Button
                      variant="soft"
                      color="primary"
                      onClick={productCatalogModal.onTrue}
                      startIcon={<Iconify icon="solar:box-minimalistic-bold" />}
                      sx={{ flexShrink: 0 }}
                    >
                      Catálogo ({products.length})
                    </Button>
                  </Stack>

                  <CardHeader
                    title={t('pos.cartTitle')}
                    subheader={t('pos.cartSubheader')}
                    action={
                      cart.length > 0 ? (
                        <Button
                          size="small"
                          color="error"
                          startIcon={<Iconify icon="solar:trash-bin-trash-bold" />}
                          onClick={() => {
                            setCart([]);
                            setDiscountAmount(0);
                            setDiscountInput('');
                            setAppliedLoyaltyCard(null);
                          }}
                        >
                          {t('pos.clearCart')}
                        </Button>
                      ) : undefined
                    }
                    sx={{ mb: 3 }}
                  />

                  <Divider />

                  {!cart.length ? (
                    <EmptyContent title={t('pos.emptyCart')} sx={{ py: 8 }} />
                  ) : (
                    <Scrollbar>
                      {cart.map((row) => {
                        const productBatches = batches.filter(
                          (b) => b.productId === row.productId
                        );
                        const selectedBatch = batches.find((b) => b.id === row.batchId);
                        const availableQty = selectedBatch?.remainingQty;

                        return (
                          <Stack
                            key={row.key}
                            direction="row"
                            alignItems="center"
                            spacing={2}
                            sx={{
                              p: 3,
                              minWidth: 480,
                              borderBottom: (theme) =>
                                `dashed 2px ${theme.vars.palette.background.neutral}`,
                            }}
                          >
                            <Avatar
                              src={row.imageUrl}
                              variant="rounded"
                              sx={{
                                width: 48,
                                height: 48,
                                bgcolor: 'background.neutral',
                                color: 'text.secondary',
                              }}
                            >
                              <Iconify icon="solar:box-minimalistic-bold" width={24} />
                            </Avatar>

                            <ListItemText
                              primary={row.productName}
                              secondary={`${row.productSku} • ${row.unit}`}
                              primaryTypographyProps={{ typography: 'body2', fontWeight: 600 }}
                              secondaryTypographyProps={{
                                component: 'span',
                                color: 'text.disabled',
                                mt: 0.5,
                              }}
                              sx={{ flex: 1, minWidth: 160 }}
                            />

                            {productBatches.length > 0 && (
                              <TextField
                                select
                                size="small"
                                label={t('pos.fields.batch')}
                                value={row.batchId}
                                onChange={(e) => handleBatchChange(row.key, e.target.value)}
                                sx={{ width: 185 }}
                              >
                                <MenuItem value="">{t('pos.noBatchAvailable')}</MenuItem>
                                {productBatches.map((b) => (
                                  <MenuItem key={b.id} value={b.id}>
                                    {b.lotCode} ({b.remainingQty} {b.unit})
                                  </MenuItem>
                                ))}
                              </TextField>
                            )}

                            <Box
                              sx={{ alignSelf: 'center' }}
                              title={
                                typeof availableQty === 'number'
                                  ? `disp.: ${availableQty} ${row.unit}`
                                  : undefined
                              }
                            >
                              <IncrementerButton
                                size="medium"
                                quantity={row.qty}
                                onDecrease={() => handleQtyChange(row.key, row.qty - 1)}
                                onIncrease={() => handleQtyChange(row.key, row.qty + 1)}
                                onDelete={() => handleRemoveCartRow(row.key)}
                                disabledIncrease={
                                  typeof availableQty === 'number' && row.qty >= availableQty
                                }
                              />
                            </Box>

                            {/* Preço / desconto do cadastro — display igual ao catálogo (sem input). */}
                            <Stack
                              alignItems="flex-end"
                              justifyContent="center"
                              spacing={0.25}
                              sx={{ minWidth: 110, alignSelf: 'center' }}
                            >
                              {row.discountBadge && row.basePrice > row.unitPrice ? (
                                <>
                                  <Typography
                                    variant="caption"
                                    sx={{ textDecoration: 'line-through', color: 'text.disabled' }}
                                  >
                                    {fCurrency(row.basePrice)}
                                  </Typography>
                                  <Typography variant="subtitle2" color="success.main" sx={{ fontWeight: 700 }}>
                                    {fCurrency(row.unitPrice)}
                                  </Typography>
                                  <Label color="success" variant="soft" sx={{ height: 22 }}>
                                    {row.discountBadge}
                                  </Label>
                                </>
                              ) : (
                                <Typography variant="subtitle2" color="primary.main">
                                  {fCurrency(row.unitPrice)}
                                </Typography>
                              )}
                            </Stack>

                            {(() => {
                              const lineTotal = row.qty * row.unitPrice;
                              const lineSavings =
                                row.basePrice > row.unitPrice
                                  ? (row.basePrice - row.unitPrice) * row.qty
                                  : 0;

                              return (
                                <Stack
                                  alignItems="flex-end"
                                  justifyContent="center"
                                  spacing={0.25}
                                  sx={{ minWidth: 110, alignSelf: 'center' }}
                                >
                                  <Typography variant="subtitle2">{fCurrency(lineTotal)}</Typography>
                                  {lineSavings > 0 && (
                                    <Typography
                                      variant="caption"
                                      color="success.main"
                                      sx={{ fontWeight: 600 }}
                                    >
                                      {t('pos.lineSavings', {
                                        defaultValue: 'Economia {{amount}}',
                                        amount: fCurrency(lineSavings),
                                      })}
                                    </Typography>
                                  )}
                                </Stack>
                              );
                            })()}
                          </Stack>
                        );
                      })}
                    </Scrollbar>
                  )}

                  {renderOrderTotals}
                </Card>
            </Grid>

            {/* Right column (md=4): Customer + Discount (CheckoutSummary style) + Payment */}
            <Grid
              xs={12}
              md={4}
              sx={{
                position: { md: 'sticky' },
                top: { md: 88 },
                alignSelf: { md: 'flex-start' },
              }}
            >
              <Card>
                {/* Section 1: Customer Info */}
                <CardHeader
                  title={t('customers.customerInfo', { defaultValue: 'Cliente' })}
                  action={
                    <Stack direction="row" spacing={0.5} alignItems="center">
                      {enterprise?.onlineStore?.loyalty?.enabled && (
                        <Button
                          size="small"
                          variant={appliedLoyaltyCard ? 'contained' : 'soft'}
                          color={appliedLoyaltyCard ? 'success' : 'primary'}
                          startIcon={<Iconify icon="mdi:qrcode-scan" width={16} />}
                          onClick={loyaltyDialog.onTrue}
                          sx={{ mr: 0.5 }}
                        >
                          Fidelidade
                        </Button>
                      )}
                      {selectedCustomer && (
                        <IconButton
                          color="error"
                          title="Desvincular cliente"
                          onClick={() => {
                            setSelectedCustomer(null);
                            setPayments((prev) =>
                              prev.map((p) =>
                                p.method === 'credit_tab' ? { ...p, method: 'pix' } : p
                              )
                            );
                          }}
                        >
                          <Iconify icon="mingcute:close-line" />
                        </IconButton>
                      )}
                      <IconButton
                        color="primary"
                        onClick={customerPicker.onTrue}
                        title="Selecionar ou cadastrar cliente"
                      >
                        <Iconify
                          icon={selectedCustomer ? 'solar:pen-bold' : 'mingcute:add-line'}
                        />
                      </IconButton>
                    </Stack>
                  }
                />

                <Stack direction="row" sx={{ p: 3 }}>
                  <Avatar
                    alt={selectedCustomer?.name || 'Consumidor'}
                    sx={{ width: 48, height: 48, mr: 2 }}
                  >
                    {(selectedCustomer?.name || 'C').charAt(0).toUpperCase()}
                  </Avatar>

                  <Stack spacing={0.5} alignItems="flex-start" sx={{ typography: 'body2' }}>
                    <Typography variant="subtitle2">
                      {selectedCustomer?.name || 'Consumidor Final (Não identificado)'}
                    </Typography>

                    {selectedCustomer ? (
                      <>
                        {selectedCustomer.document && (
                          <Box sx={{ color: 'text.secondary' }}>
                            CPF/CNPJ: {selectedCustomer.document}
                          </Box>
                        )}
                        {selectedCustomer.phone && (
                          <Box sx={{ color: 'text.secondary' }}>
                            Tel: {selectedCustomer.phone}
                          </Box>
                        )}
                        {selectedCustomer.email && (
                          <Box sx={{ color: 'text.secondary' }}>{selectedCustomer.email}</Box>
                        )}
                        {formatCustomerFullAddress(selectedCustomer) && (
                          <Box sx={{ color: 'text.disabled', typography: 'caption' }}>
                            {formatCustomerFullAddress(selectedCustomer)}
                          </Box>
                        )}
                        {selectedCustomer.currentDebt > 0 && (
                          <Label color="error" variant="soft" sx={{ mt: 0.5 }}>
                            Débito anterior: {fCurrency(selectedCustomer.currentDebt)}
                          </Label>
                        )}
                      </>
                    ) : (
                      <Button
                        size="small"
                        color="primary"
                        startIcon={<Iconify icon="mingcute:add-line" />}
                        onClick={customerPicker.onTrue}
                        sx={{ mt: 0.5 }}
                      >
                        {t('customers.selectOrCreate', {
                          defaultValue: 'Vincular ou cadastrar cliente',
                        })}
                      </Button>
                    )}
                  </Stack>
                </Stack>

                {appliedLoyaltyCard && (
                  <Box sx={{ px: 3, pb: 2.5 }}>
                    <Stack
                      direction="row"
                      alignItems="center"
                      justifyContent="space-between"
                      spacing={1}
                      sx={{
                        p: 1.5,
                        borderRadius: 1.5,
                        bgcolor: varAlpha(
                          muiTheme.vars.palette[
                            appliedLoyaltyCard.redeemReward ? 'success' : 'primary'
                          ].mainChannel,
                          0.08
                        ),
                        border: (theme) =>
                          `1px dashed ${
                            theme.vars.palette[
                              appliedLoyaltyCard.redeemReward ? 'success' : 'primary'
                            ].main
                          }`,
                      }}
                    >
                      <Stack
                        spacing={0.25}
                        sx={{ minWidth: 0, cursor: 'pointer', flex: 1 }}
                        onClick={loyaltyDialog.onTrue}
                      >
                        <Stack direction="row" alignItems="center" spacing={0.75} flexWrap="wrap">
                          <Iconify
                            icon="solar:card-bold"
                            width={16}
                            sx={{
                              color: appliedLoyaltyCard.redeemReward
                                ? 'success.main'
                                : 'primary.main',
                            }}
                          />
                          <Typography variant="subtitle2" noWrap>
                            {appliedLoyaltyCard.card.customerName ||
                              appliedLoyaltyCard.card.phoneDigits}
                          </Typography>
                          <Label
                            color={appliedLoyaltyCard.redeemReward ? 'success' : 'primary'}
                            variant="soft"
                            sx={{ height: 20 }}
                          >
                            {appliedLoyaltyCard.card.stampsCount}/
                            {appliedLoyaltyCard.loyaltyConfig.stampsGoal || 10} selos
                          </Label>
                        </Stack>

                        {appliedLoyaltyCard.redeemReward ? (
                          <Typography variant="caption" color="success.dark" sx={{ fontWeight: 600 }}>
                            Resgate ativo: {loyaltyRewardPreview.label}
                            {loyaltyDiscountAmount > 0
                              ? ` (- ${fCurrency(loyaltyDiscountAmount)})`
                              : ''}
                          </Typography>
                        ) : (
                          <Typography variant="caption" color="text.secondary">
                            Cartão {appliedLoyaltyCard.card.cardCode} • pontuará ao finalizar
                          </Typography>
                        )}
                      </Stack>

                      <IconButton
                        size="small"
                        color="inherit"
                        title="Remover cartão fidelidade"
                        onClick={() => setAppliedLoyaltyCard(null)}
                      >
                        <Iconify icon="mingcute:close-line" width={16} />
                      </IconButton>
                    </Stack>
                  </Box>
                )}

                <Divider sx={{ borderStyle: 'dashed' }} />

                <CardHeader
                  title={t('customers.delivery', { defaultValue: 'Entrega' })}
                />
                {/* Section 2: Delivery, Payment (Billing style) & Discount (below Paid) */}
                <Stack spacing={2.5} sx={{ p: 3}}>
                  {/* Delivery / Pickup Selector with animated smooth indicator (Banking Overview / CustomTabs style) */}
                  <Stack spacing={1.5}>
                    <CustomTabs
                      value={deliveryType}
                      onChange={(_, val) => {
                        if (!val) return;
                        if (val === 'delivery' && !selectedCustomer) {
                          toast.info('Para entrega / delivery, vincule ou cadastre um cliente com endereço.');
                          customerPicker.onTrue();
                        }
                        setDeliveryType(val);
                        if (val === 'delivery') {
                          if (deliveryFee === 0 && enterprise?.defaultDeliveryFee) {
                            setDeliveryFee(Number(enterprise.defaultDeliveryFee));
                          }
                          if (!deliveryAddress && selectedCustomer) {
                            setDeliveryAddress(formatCustomerFullAddress(selectedCustomer) || '');
                          }
                        }
                      }}
                      variant="fullWidth"
                      sx={{
                        borderRadius: 1.5,
                        bgcolor: 'background.neutral',
                        height: 58,
                        minHeight: 58,
                        mb: deliveryType === 'delivery' ? 1 : 0
                      }}
                      slotProps={{
                        indicator: {
                          borderRadius: 1,
                          boxShadow: (theme) => theme.customShadows.z4,
                        },
                        tab: {
                          minHeight: 48,
                          py: 1,
                          typography: 'subtitle2',
                        },
                      }}
                    >
                      <Tab
                        value="pickup"
                        label="Retirada"
                        icon={<Iconify icon="solar:shop-bold" width={18} />}
                        iconPosition="start"
                      />
                      <Tab
                        value="delivery"
                        label="Delivery"
                        icon={<Iconify icon="solar:delivery-bold" width={18} />}
                        iconPosition="start"
                      />
                    </CustomTabs>

                    {deliveryType === 'delivery' && (
                      <Stack spacing={2}>
                        {selectedCustomer && !formatCustomerFullAddress(selectedCustomer) && (
                          <Alert severity="warning" sx={{ typography: 'caption', py: 0.5 }}>
                            O cliente selecionado não possui endereço completo no cadastro. Preencha o endereço abaixo.
                          </Alert>
                        )}

                        <TextField
                          fullWidth
                          type="number"
                          label="Taxa de entrega (R$)"
                          placeholder="0.00"
                          value={deliveryFee || ''}
                          onChange={(e) => setDeliveryFee(Math.max(0, Number(e.target.value)))}
                          InputLabelProps={{ shrink: true }}
                          inputProps={{ min: 0, step: 'any' }}
                          InputProps={{
                            startAdornment: (
                              <InputAdornment position="start">
                                <Box component="span" sx={{ color: 'text.disabled' }}>
                                  R$
                                </Box>
                              </InputAdornment>
                            ),
                          }}
                        />

                        <TextField
                          fullWidth
                          label="Endereço de entrega"
                          placeholder="Rua, número, complemento, bairro, cidade..."
                          value={deliveryAddress}
                          onChange={(e) => setDeliveryAddress(e.target.value)}
                          InputLabelProps={{ shrink: true }}
                          helperText={
                            selectedCustomer && formatCustomerFullAddress(selectedCustomer)
                              ? 'Endereço cadastrado do cliente'
                              : 'Informe o endereço completo para envio'
                          }
                        />
                      </Stack>
                    )}
                  </Stack>
                </Stack>
                <Divider sx={{ borderStyle: 'dashed' }} />
                <CardHeader
                  title={t('customers.payment_methods', { defaultValue: 'Formas de pagamento' })}
                />
                <Stack spacing={2.5} sx={{ p: 3 }}>
                  {/* Payment Methods (Account Billing reference style) */}
                  {payments.map((payment, idx) => {
                    const supportsInstallments =
                      payment.method === 'credit_card' || payment.method === 'credit_tab';
                    const currentInstallments = payment.installments || 1;
                    const baseInstallmentAmount =
                      payment.amount > 0 ? payment.amount : summary.total;

                    return (
                      <Stack key={idx} spacing={1.5}>
                        <Grid container spacing={{ xs: 0.5, md: 2 }} alignItems="center">
                          <Grid xs={12} md={3} sx={{ color: 'text.secondary', typography: 'body2' }}>
                            {payments.length > 1 ? `Pagamento ${idx + 1}` : 'Pagar com'}
                          </Grid>
                          <Grid xs={12} md={9}>
                            <Stack
                              direction="row"
                              alignItems="center"
                              justifyContent="space-between"
                              spacing={0.5}
                            >
                              <TextField
                                select
                                fullWidth
                                size="small"
                                value={payment.method}
                                onChange={(e) => {
                                  const method = e.target.value as PaymentMethod;
                                  if (method === 'credit_tab' && !selectedCustomer) return;
                                  const next = [...payments];
                                  const installmentMethods =
                                    method === 'credit_card' || method === 'credit_tab';
                                  next[idx] = {
                                    ...next[idx],
                                    method,
                                    amount:
                                      payments.length === 1
                                        ? summary.total
                                        : next[idx].amount || summary.total,
                                    installments: installmentMethods
                                      ? next[idx].installments || 1
                                      : undefined,
                                  };
                                  setPayments(next);
                                }}
                                SelectProps={{
                                  renderValue: (selected) => {
                                    const method = selected as PaymentMethod;
                                    const meta = PAYMENT_METHOD_BRANDS[method];
                                    const label = t(`pos.paymentMethods.${method}`, {
                                      defaultValue: meta.defaultLabel,
                                    });
                                    return (
                                      <Stack direction="row" alignItems="center" spacing={1}>
                                        <PaymentMethodIcon method={method} size={22} />
                                        <span>{label}</span>
                                        <PaymentBrandLogos method={method} size={18} />
                                      </Stack>
                                    );
                                  },
                                }}
                              >
                                {PAYMENT_METHODS.map((method) => {
                                  const meta = PAYMENT_METHOD_BRANDS[method];
                                  const label = t(`pos.paymentMethods.${method}`, {
                                    defaultValue: meta.defaultLabel,
                                  });
                                  const disabled =
                                    method === 'credit_tab' && !selectedCustomer;
                                  return (
                                    <MenuItem key={method} value={method} disabled={disabled}>
                                      <Stack direction="row" alignItems="center" spacing={1}>
                                        <PaymentMethodIcon method={method} size={22} />
                                        <Box>
                                          <Typography variant="body2">{label}</Typography>
                                          {disabled && (
                                            <Typography variant="caption" color="text.secondary">
                                              {t('pos.creditTabNeedsCustomer')}
                                            </Typography>
                                          )}
                                        </Box>
                                        <PaymentBrandLogos method={method} size={18} />
                                      </Stack>
                                    </MenuItem>
                                  );
                                })}
                              </TextField>

                              {payments.length > 1 && (
                                <IconButton
                                  size="small"
                                  color="error"
                                  onClick={() => setPayments(payments.filter((_, i) => i !== idx))}
                                >
                                  <Iconify icon="solar:trash-bin-trash-bold" width={18} />
                                </IconButton>
                              )}
                            </Stack>
                          </Grid>
                        </Grid>

                        {/* Installments (1x to 12x) with minInstallmentAmount rule */}
                        {supportsInstallments && (() => {
                          const minInstallment = enterprise?.minInstallmentAmount ?? 15;
                          const availableInstallments = Array.from({ length: 12 }, (_, i) => i + 1).filter(
                            (n) => n === 1 || baseInstallmentAmount / n >= minInstallment
                          );
                          const safeInstallments = availableInstallments.includes(currentInstallments)
                            ? currentInstallments
                            : 1;

                          return (
                            <Grid container spacing={{ xs: 0.5, md: 2 }} alignItems="center">
                              <Grid xs={12} md={4} sx={{ color: 'text.secondary', typography: 'body2' }}>
                                Parcelas
                              </Grid>
                              <Grid xs={12} md={8}>
                                <TextField
                                  select
                                  fullWidth
                                  size="small"
                                  value={safeInstallments}
                                  onChange={(e) => {
                                    const next = [...payments];
                                    next[idx] = {
                                      ...next[idx],
                                      installments: Number(e.target.value),
                                    };
                                    setPayments(next);
                                  }}
                                >
                                  {availableInstallments.map((n) => {
                                    const perInstallment = baseInstallmentAmount / n;
                                    return (
                                      <MenuItem key={n} value={n}>
                                        {n}x de {fCurrency(perInstallment)}
                                        {n === 1 ? ' (À vista)' : ''}
                                      </MenuItem>
                                    );
                                  })}
                                </TextField>
                              </Grid>
                            </Grid>
                          );
                        })()}

                        {/* Paid / Received Amount: only when cash, or for non-cash split payments if multiple payments */}
                        {payment.method === 'cash' && (
                          <TextField
                            fullWidth
                            type="number"
                            label={t('pos.fields.paymentAmount', { defaultValue: 'Valor recebido (R$)' })}
                            placeholder="0.00"
                            value={payment.amount || ''}
                            onChange={(e) => {
                              const next = [...payments];
                              next[idx] = {
                                ...next[idx],
                                amount: Math.max(0, Number(e.target.value)),
                              };
                              setPayments(next);
                            }}
                            InputLabelProps={{ shrink: true }}
                            inputProps={{ min: 0, step: 'any' }}
                            InputProps={{
                              startAdornment: (
                                <InputAdornment position="start">
                                  <Box component="span" sx={{ color: 'text.disabled' }}>
                                    R$
                                  </Box>
                                </InputAdornment>
                              ),
                            }}
                          />
                        )}

                        {payments.length > 1 && payment.method !== 'cash' && (
                          <TextField
                            fullWidth
                            type="number"
                            label="Valor deste pagamento (R$)"
                            placeholder="0.00"
                            value={payment.amount || ''}
                            onChange={(e) => {
                              const next = [...payments];
                              next[idx] = {
                                ...next[idx],
                                amount: Math.max(0, Number(e.target.value)),
                              };
                              setPayments(next);
                            }}
                            InputLabelProps={{ shrink: true }}
                            inputProps={{ min: 0, step: 'any' }}
                            InputProps={{
                              startAdornment: (
                                <InputAdornment position="start">
                                  <Box component="span" sx={{ color: 'text.disabled' }}>
                                    R$
                                  </Box>
                                </InputAdornment>
                              ),
                            }}
                          />
                        )}
                      </Stack>
                    );
                  })}

                  <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <Button
                      size="small"
                      color="primary"
                      startIcon={<Iconify icon="mingcute:add-line" />}
                      onClick={() =>
                        setPayments([
                          ...payments,
                          { method: 'cash', amount: summary.remainingToPay },
                        ])
                      }
                    >
                      {t('pos.addPayment')}
                    </Button>
                  </Box>

                  {/* Discount input positioned BELOW Received Amount */}
                  <TextField
                    fullWidth
                    type="number"
                    label="Desconto (R$)"
                    placeholder="0.00"
                    value={discountInput}
                    onChange={(e) => setDiscountInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleApplyDiscount();
                      }
                    }}
                    InputLabelProps={{ shrink: true }}
                    InputProps={{
                      startAdornment: (
                        <InputAdornment position="start">
                          <Box component="span" sx={{ color: 'text.disabled' }}>
                            R$
                          </Box>
                        </InputAdornment>
                      ),
                      endAdornment: (
                        <InputAdornment position="end">
                          <Button
                            color="primary"
                            onClick={handleApplyDiscount}
                            sx={{ mr: -0.5 }}
                          >
                            Aplicar
                          </Button>
                        </InputAdornment>
                      ),
                    }}
                  />

                  {!effectiveDiscountAllowed && (
                    <Alert severity="error">
                      {t('pos.errorDiscountLimit', {
                        percent: summary.combinedDiscountPercent,
                        max: summary.maxAllowedDiscountPercent,
                      })}
                    </Alert>
                  )}

                  <Divider sx={{ borderStyle: 'dashed' }} />

                  <Stack spacing={1} sx={{ typography: 'h6' }}>
                    <Stack direction="row" justifyContent="space-between">
                      <Box component="span" sx={{ color: 'text.secondary' }}>
                        {t('pos.fields.paidAmount')}
                      </Box>
                      <Typography variant="h4">{fCurrency(summary.paidAmount)}</Typography>
                    </Stack>

                    {summary.remainingToPay > 0 && (
                      <Stack direction="row" justifyContent="space-between">
                        <Box component="span" sx={{ color: 'error.main' }}>
                          {t('pos.fields.remainingToPay')}
                        </Box>
                        <Typography variant="h6" color="error.main">
                          {fCurrency(summary.remainingToPay)}
                        </Typography>
                      </Stack>
                    )}

                    <Stack direction="row" justifyContent="space-between">
                      <Box component="span" sx={{ color: 'success.main' }}>
                        {t('pos.fields.changeAmount')}
                      </Box>
                      <Typography variant="h4" color="success.main">
                        {fCurrency(summary.changeAmount)}
                      </Typography>
                    </Stack>
                  </Stack>

                  <TextField
                    fullWidth
                    label={t('pos.fields.notes')}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    multiline
                    rows={2}
                  />

                  <LoadingButton
                    fullWidth
                    size="large"
                    variant="contained"
                    color="primary"
                    loading={submitting}
                    disabled={
                      !cart.length || !effectiveDiscountAllowed || !summary.isPaymentComplete
                    }
                    onClick={handleCompleteSale}
                  >
                    {t('pos.finalizeSubmit')}
                  </LoadingButton>
                </Stack>
              </Card>
            </Grid>
          </Grid>
        )}
      </ContentWrapper>

      {/* Customer Search & Selection Modal */}
      <CustomerListDialog
        title={t('nav.customers', { defaultValue: 'Clientes' })}
        open={customerPicker.value}
        onClose={customerPicker.onFalse}
        selected={(id) => selectedCustomer?.id === id}
        onSelect={(cust) => setSelectedCustomer(cust)}
        list={customers}
        action={
          <Button
            size="small"
            variant="soft"
            color="primary"
            startIcon={<Iconify icon="mingcute:add-line" />}
            onClick={() => {
              customerPicker.onFalse();
              quickCustomerModal.onTrue();
            }}
            sx={{ alignSelf: 'flex-end' }}
          >
            {t('customers.newCustomer', { defaultValue: 'Novo cliente' })}
          </Button>
        }
      />

      {/* Quick Customer Create Modal */}
      <CustomerQuickNewDialog
        open={quickCustomerModal.value}
        onClose={quickCustomerModal.onFalse}
        onCreated={(created) => {
          setCustomers((prev) => [...prev, created]);
          setSelectedCustomer(created);
        }}
      />

      {/* Product Catalog Modal */}
      <ProductListDialog
        open={productCatalogModal.value}
        onClose={productCatalogModal.onFalse}
        products={products}
        batches={batches}
        complementGroups={complementGroups}
        cartQtyByProductId={cart.reduce<Record<string, number>>((acc, row) => {
          acc[row.productId] = (acc[row.productId] ?? 0) + row.qty;
          return acc;
        }, {})}
        onSelectProduct={(prod, options) => {
          handleAddProduct(prod, options);
          toast.success(`${prod.name} adicionado ao carrinho`);
        }}
      />

      {/* POS Loyalty Card Scanner & Redemption Dialog */}
      {enterpriseId && (
        <PosLoyaltyCardDialog
          open={loyaltyDialog.value}
          onClose={loyaltyDialog.onFalse}
          enterpriseId={enterpriseId}
          subtotal={cartSubtotal}
          currentCard={appliedLoyaltyCard}
          onApply={(applied) => {
            setAppliedLoyaltyCard(applied);
            toast.success(
              applied.redeemReward
                ? `Cartão fidelidade vinculado com resgate (${applied.rewardLabel}).`
                : `Cartão fidelidade ${applied.card.cardCode} vinculado à venda.`
            );
          }}
          onClear={() => setAppliedLoyaltyCard(null)}
        />
      )}

      {/* Camera Barcode Scan Dialog */}
      <PosBarcodeScanDialog
        open={scanModal.value}
        paused={Boolean(scanComplementProduct)}
        rows={cart.map((row) => ({
          key: row.key,
          productName: row.productName,
          qty: row.qty,
          unitPrice: row.unitPrice,
          imageUrl: row.imageUrl,
        }))}
        onClose={scanModal.onFalse}
        onCode={applyScannedCode}
        onCameraIdle={() => {
          scanGateRef.current = markScanAbsent(scanGateRef.current);
        }}
        onIncrease={(rowKey) => {
          const row = cart.find((item) => item.key === rowKey);
          if (row) handleQtyChange(rowKey, row.qty + 1);
        }}
        onDecrease={(rowKey) => {
          const row = cart.find((item) => item.key === rowKey);
          if (!row) return;
          if (row.qty <= 1) handleRemoveCartRow(rowKey);
          else handleQtyChange(rowKey, row.qty - 1);
        }}
        onClear={() => {
          setCart([]);
          setDiscountAmount(0);
          setDiscountInput('');
          setAppliedLoyaltyCard(null);
        }}
      />

      {/* Complements dialog triggered by camera scan */}
      <PosProductComplementsDialog
        open={Boolean(scanComplementProduct)}
        product={scanComplementProduct}
        groups={complementGroups}
        onClose={() => setScanComplementProduct(null)}
        onConfirm={({ product, qty, complements, notes: itemNotes }) => {
          handleAddProduct(product, { qty, complements, notes: itemNotes });
          setScanComplementProduct(null);
        }}
      />

    </>
  );
}
