/**
 * formSheet: product complements. Writes the selection into the in-memory
 * table draft, then returns to the menu sheet.
 */

import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';

import type { ComplementGroup } from '@/api/complements';
import { listComplementGroups } from '@/api/complements';
import type { WaiterProduct } from '@/api/products';
import { listActiveProducts } from '@/api/products';
import { useWaiterSession } from '@/auth/session';
import { ComplementsSheet } from '@/components/complements-sheet';
import { FormSheetHeader } from '@/components/form-sheet-header';
import { SheetAuthGate } from '@/components/sheet-auth-gate';
import { SheetStatus } from '@/components/sheet-status';
import { useDismissFormSheet } from '@/hooks/use-dismiss-form-sheet';
import { useI18n } from '@/i18n';
import {
  canRenderComplementsPicker,
  groupsLoadStateAfterFetch,
  type GroupsLoadState,
} from '@/lib/complements-gate';
import { hasSheetParams } from '@/lib/form-sheet-nav';
import { loadReadCache } from '@/lib/read-cache';
import { firstSearchParam } from '@/lib/route-params';
import { addProductToTableCart } from '@/lib/table-cart';
import { shouldApplyCachedList, tableMenuProducts } from '@/lib/table-menu';

// ----------------------------------------------------------------------

export default function ComplementsScreen() {
  return (
    <SheetAuthGate>
      <ComplementsBody />
    </SheetAuthGate>
  );
}

function ComplementsBody() {
  const params = useLocalSearchParams<{
    productId?: string | string[];
    tableId?: string | string[];
  }>();
  const tableId = firstSearchParam(params.tableId);
  const productId = firstSearchParam(params.productId);
  const { enterpriseId } = useWaiterSession();
  const { t } = useI18n();

  const [product, setProduct] = useState<WaiterProduct | null>(null);
  const [groups, setGroups] = useState<ComplementGroup[]>([]);
  const [groupsState, setGroupsState] = useState<GroupsLoadState>('loading');
  const [productSettled, setProductSettled] = useState(false);
  const liveProductSettled = useRef(false);

  const close = useDismissFormSheet(tableId);

  useEffect(() => {
    if (!enterpriseId || !productId) {
      return undefined;
    }

    let cancelled = false;
    liveProductSettled.current = false;

    loadReadCache<WaiterProduct[]>(enterpriseId, 'products')
      .then((cached) => {
        if (cancelled || !shouldApplyCachedList(liveProductSettled.current) || !cached) return;
        const match = tableMenuProducts(cached).find((row) => row.id === productId) ?? null;
        if (match) {
          setProduct((current) =>
            shouldApplyCachedList(liveProductSettled.current) ? match : current
          );
        }
      })
      .catch(() => {});

    Promise.all([listActiveProducts(enterpriseId), listComplementGroups(enterpriseId)])
      .then(([prods, complementGroups]) => {
        if (cancelled) return;
        liveProductSettled.current = true;
        setProduct(tableMenuProducts(prods).find((row) => row.id === productId) ?? null);
        setGroups(
          complementGroups.filter((g) => g.productIds.includes(productId) && g.active)
        );
        setGroupsState(groupsLoadStateAfterFetch({ ok: true }));
        setProductSettled(true);
      })
      .catch(() => {
        if (cancelled) return;
        liveProductSettled.current = true;
        setGroupsState(groupsLoadStateAfterFetch({ ok: false }));
        setProductSettled(true);
      });

    return () => {
      cancelled = true;
    };
  }, [enterpriseId, productId]);

  if (!hasSheetParams({ productId, tableId }, ['productId'])) {
    return (
      <SheetStatus
        title={t('tables.complements')}
        tableId={tableId}
        message={t('sheet.missingParams')}
        onClose={close}
      />
    );
  }

  if (groupsState === 'error') {
    return (
      <SheetStatus
        title={t('tables.complements')}
        tableId={tableId}
        message={t('tables.error.groupsLoad')}
        onClose={close}
      />
    );
  }

  if (
    !canRenderComplementsPicker({
      groupsState,
      productSettled,
      hasProduct: Boolean(product),
    })
  ) {
    if (productSettled && groupsState === 'ready' && !product) {
      return (
        <SheetStatus
          title={t('tables.complements')}
          tableId={tableId}
          message={t('tables.noProducts')}
          onClose={close}
        />
      );
    }

    return (
      <SheetStatus
        title={t('tables.complements')}
        tableId={tableId}
        loading
        onClose={close}
      />
    );
  }

  if (!product) {
    return (
      <SheetStatus
        title={t('tables.complements')}
        tableId={tableId}
        message={t('tables.noProducts')}
        onClose={close}
      />
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <FormSheetHeader title={t('tables.complements')} tableId={tableId} onClose={close} />
      <ComplementsSheet
        product={product}
        groups={groups}
        hideHeader
        onConfirm={(selections) => {
          if (groupsState !== 'ready') return;
          addProductToTableCart(tableId, product, selections);
          close();
        }}
        onCancel={close}
      />
    </View>
  );
}
