import type { PublicStorefrontProduct } from 'src/api/firestore/online-orders';

import { vi, it, expect, describe, beforeEach } from 'vitest';

import {
  reconcileReorderEntry,
  saveRecentReorderEntry,
  loadRecentReorderEntries,
  syncRecentReorderEntries,
} from '../public-reorder-storage';

// ----------------------------------------------------------------------

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe('public-reorder-storage', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  it('salva, deduplica por id e mantém no máximo 5 pedidos recentes ordenados', () => {
    for (let i = 1; i <= 7; i += 1) {
      saveRecentReorderEntry('super-acai', {
        id: `ord-${i}`,
        createdAt: `2026-12-22T10:0${i}:00.000Z`,
        total: i * 10,
        items: [{ productId: `p-${i}`, name: `Produto ${i}`, qty: 1, unitPrice: i * 10 }],
      });
    }

    const list = loadRecentReorderEntries('super-acai');
    expect(list).toHaveLength(5);
    expect(list[0].id).toBe('ord-7');
    expect(list[4].id).toBe('ord-3');

    // Deduplicação real pelo mesmo id mantendo a versão mais recente
    saveRecentReorderEntry('super-acai', {
      id: 'ord-7',
      createdAt: '2026-12-22T11:00:00.000Z',
      total: 99,
      items: [{ productId: 'p-7', name: 'Produto 7 Atualizado', qty: 2, unitPrice: 49.5 }],
    });
    const deduped = loadRecentReorderEntries('super-acai');
    expect(deduped).toHaveLength(5);
    expect(deduped[0].total).toBe(99);
  });

  it('mescla pedidos sincronizados do servidor sem perder os locais', () => {
    saveRecentReorderEntry('super-acai', {
      id: 'local-1',
      createdAt: '2026-12-22T12:00:00.000Z',
      total: 40,
      items: [{ productId: 'p-1', name: 'Açaí', qty: 1, unitPrice: 40 }],
    });

    const merged = syncRecentReorderEntries('super-acai', [
      {
        id: 'srv-1',
        createdAt: '2026-12-22T11:00:00.000Z',
        total: 25,
        items: [{ productId: 'p-2', name: 'Suco', qty: 1, unitPrice: 25 }],
      },
    ]);

    expect(merged.map((m) => m.id)).toEqual(['local-1', 'srv-1']);
  });

  it('reconcilia itens com o catálogo atual atualizando preço/foto e pulando removidos', () => {
    const catalog: PublicStorefrontProduct[] = [
      { id: 'p-1', name: 'Açaí 500ml', salePrice: 35, imageUrl: 'https://img/p1.jpg' },
    ];

    const reconciled = reconcileReorderEntry(
      {
        id: 'ord-1',
        createdAt: '2026-12-22T12:00:00.000Z',
        total: 50,
        items: [
          {
            productId: 'p-1',
            name: 'Açaí 500ml antigo',
            qty: 2,
            unitPrice: 25,
            complements: [
              {
                groupId: 'g1',
                groupName: 'Adicional',
                optionId: 'o1',
                optionName: 'Ninho',
                qty: 1,
                unitPrice: 5,
              },
            ],
          },
          { productId: 'p-removido', name: 'Item fora', qty: 1, unitPrice: 10 },
        ],
      },
      catalog
    );

    expect(reconciled.skippedCount).toBe(1);
    expect(reconciled.validItems).toHaveLength(1);
    expect(reconciled.validItems[0].unitPrice).toBe(40);
    expect(reconciled.validItems[0].imageUrl).toBe('https://img/p1.jpg');
    expect(reconciled.currentTotal).toBe(80);
  });
});
