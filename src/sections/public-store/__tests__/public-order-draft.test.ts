import type { OnlineOrderDraftPayload } from 'src/api/firestore/online-orders';

import { vi, it, expect, describe, afterEach, beforeEach } from 'vitest';

import {
  saveLinkedDraftId,
  readLinkedDraftId,
  clearLinkedDraftId,
  mapDraftToCartLines,
  resolveDraftPayment,
  mergeLookupAddresses,
  buildDraftAddressSeed,
  mapDraftToSavedAddress,
  resolveDraftDeliveryType,
  shouldApplyLookupAddress,
  extractDraftDeliveryAddress,
} from '../public-order-draft';

// ----------------------------------------------------------------------

const DRAFT: OnlineOrderDraftPayload = {
  draftId: 'd-1',
  slug: 'super-acai',
  deliveryType: 'delivery',
  items: [
    {
      productId: 'p1',
      name: 'Açaí 500ml',
      qty: 2,
      unitPrice: 25,
      lineTotal: 50,
      notes: 'Sem banana',
      complements: [
        {
          groupId: 'g1',
          groupName: 'Adicionais',
          optionId: 'o1',
          optionName: 'Granola',
          qty: 1,
          unitPrice: 3,
        },
      ],
    },
  ],
  warnings: ['Preço atualizado'],
  subtotal: 50,
  deliveryFee: 6,
  total: 56,
};

describe('mapDraftToCartLines', () => {
  it('hydrates cart lines preserving complements, notes and catalog imageUrl', () => {
    const lines = mapDraftToCartLines(DRAFT, [
      { id: 'p1', name: 'Açaí 500ml', salePrice: 22, imageUrl: 'https://img/p1.webp' },
    ]);

    expect(lines).toHaveLength(1);
    expect(lines[0].qty).toBe(2);
    expect(lines[0].imageUrl).toBe('https://img/p1.webp');
    expect(lines[0].complements?.[0].optionName).toBe('Granola');
    expect(lines[0].notes).toBe('Sem banana');
  });

  it('keeps the draft unit price and splits the base price from the complements', () => {
    const [line] = mapDraftToCartLines(DRAFT, []);

    expect(line.unitPrice).toBe(25);
    expect(line.baseUnitPrice).toBe(22);
    expect(line.imageUrl).toBeUndefined();
  });

  it('gives each combination its own key and merges identical ones', () => {
    const [item] = DRAFT.items;
    const lines = mapDraftToCartLines(
      { ...DRAFT, items: [item, { ...item, notes: 'Com banana' }, { ...item, qty: 1 }] },
      []
    );

    expect(lines.map((l) => l.qty)).toEqual([3, 2]);
    expect(new Set(lines.map((l) => l.lineKey)).size).toBe(2);
  });
});

describe('resolveDraftPayment', () => {
  const store = {
    pixKey: 'chave',
    acceptOnlinePix: true,
    paymentMethodsOnDelivery: ['cash' as const, 'pix' as const],
  };

  it('uses online PIX in the online checkout and on-delivery PIX at the table', () => {
    expect(resolveDraftPayment('pix', store, false)).toEqual({ channel: 'online', method: 'pix' });
    expect(resolveDraftPayment('pix', store, true)).toEqual({
      channel: 'on_delivery',
      method: 'pix',
    });
  });

  it('ignores missing or unaccepted methods', () => {
    expect(resolveDraftPayment('cash', store, false)?.channel).toBe('on_delivery');
    expect(resolveDraftPayment('credit_card', store, false)).toBeNull();
    expect(resolveDraftPayment(null, store, false)).toBeNull();
  });
});

describe('resolveDraftDeliveryType', () => {
  it('only returns a type the store still accepts', () => {
    const store = { acceptDelivery: false, acceptPickup: true };
    expect(resolveDraftDeliveryType('pickup', store)).toBe('pickup');
    expect(resolveDraftDeliveryType('delivery', store)).toBeNull();
  });
});

describe('extractDraftDeliveryAddress', () => {
  const baseDraft: OnlineOrderDraftPayload = {
    ...DRAFT,
    customerName: 'Maria',
    customerPhone: '55999999999',
  };

  it('marks a full structured address as complete and builds savedAddress', () => {
    const draft: OnlineOrderDraftPayload = {
      ...baseDraft,
      customerAddressFields: {
        cep: '69000000',
        street: 'Rua das Flores',
        number: '100',
        neighborhood: 'Centro',
        city: 'Manaus',
        state: 'AM',
      },
    };

    const extracted = extractDraftDeliveryAddress(draft);

    expect(extracted.hasAddressData).toBe(true);
    expect(extracted.isComplete).toBe(true);
    expect(extracted.incompleteNotice).toBeUndefined();
    expect(extracted.partialFields.street).toBe('Rua das Flores');
    expect(extracted.savedAddress).toEqual({
      id: 'draft-d-1',
      label: 'Endereço do pedido',
      cep: '69000000',
      street: 'Rua das Flores',
      number: '100',
      neighborhood: 'Centro',
      city: 'Manaus',
      state: 'AM',
    });
    expect(mapDraftToSavedAddress(draft)).toEqual(extracted.savedAddress);
  });

  it('treats partial fields without number as incomplete with a notice', () => {
    const draft: OnlineOrderDraftPayload = {
      ...baseDraft,
      customerAddressFields: {
        street: 'Rua das Flores',
        neighborhood: 'Centro',
      },
    };

    const extracted = extractDraftDeliveryAddress(draft);

    expect(extracted.hasAddressData).toBe(true);
    expect(extracted.isComplete).toBe(false);
    expect(extracted.savedAddress).toBeNull();
    expect(extracted.partialFields).toEqual({
      street: 'Rua das Flores',
      neighborhood: 'Centro',
    });
    expect(extracted.incompleteNotice).toContain('número');
    expect(extracted.incompleteNotice).toContain('cidade');
  });

  it('detects free-text customerAddress as address data and asks to complete fields', () => {
    const draft: OnlineOrderDraftPayload = {
      ...baseDraft,
      customerAddress: 'Próximo ao mercado São João',
    };

    const extracted = extractDraftDeliveryAddress(draft);

    expect(extracted.hasAddressData).toBe(true);
    expect(extracted.isComplete).toBe(false);
    expect(extracted.savedAddress).toBeNull();
    expect(extracted.partialFields).toEqual({});
    expect(extracted.incompleteNotice).toContain('Próximo ao mercado São João');
    expect(extracted.incompleteNotice).toContain('rua');
  });

  it('returns no address data for pickup drafts without address', () => {
    const draft: OnlineOrderDraftPayload = {
      ...baseDraft,
      deliveryType: 'pickup',
    };

    const extracted = extractDraftDeliveryAddress(draft);

    expect(extracted.hasAddressData).toBe(false);
    expect(extracted.isComplete).toBe(false);
    expect(extracted.savedAddress).toBeNull();
    expect(extracted.incompleteNotice).toBeUndefined();
  });

  it('returns no address data when delivery has neither text nor fields', () => {
    const extracted = extractDraftDeliveryAddress(baseDraft);

    expect(extracted.hasAddressData).toBe(false);
    expect(extracted.isComplete).toBe(false);
    expect(extracted.savedAddress).toBeNull();
    expect(extracted.incompleteNotice).toBeUndefined();
  });

  it('requires a 2-letter state (UF) for completeness so missing or full-name state triggers notice', () => {
    const missingState = extractDraftDeliveryAddress({
      ...baseDraft,
      customerAddressFields: {
        street: 'Rua das Flores',
        number: '100',
        neighborhood: 'Centro',
        city: 'Manaus',
      },
    });
    expect(missingState.hasAddressData).toBe(true);
    expect(missingState.isComplete).toBe(false);
    expect(missingState.savedAddress).toBeNull();
    expect(missingState.incompleteNotice).toContain('UF');

    const fullStateName = extractDraftDeliveryAddress({
      ...baseDraft,
      customerAddressFields: {
        street: 'Rua das Flores',
        number: '100',
        neighborhood: 'Centro',
        city: 'Manaus',
        state: 'Amazonas',
      },
    });
    expect(fullStateName.isComplete).toBe(false);
    expect(fullStateName.incompleteNotice).toContain('UF');
  });
});

describe('buildDraftAddressSeed', () => {
  it('formats cep and falls back to reference as complement when complement is missing', () => {
    expect(
      buildDraftAddressSeed({
        cep: '69000000',
        street: 'Av. Constantino Nery',
        neighborhood: 'Centro',
        reference: 'Em frente à praça',
      })
    ).toEqual({
      cep: '69000-000',
      street: 'Av. Constantino Nery',
      neighborhood: 'Centro',
      complement: 'Ref.: Em frente à praça',
    });
  });

  it('keeps explicit complement over reference', () => {
    expect(
      buildDraftAddressSeed({
        street: 'Rua A',
        complement: 'Apto 202',
        reference: 'Portão azul',
      })
    ).toEqual({
      street: 'Rua A',
      complement: 'Apto 202',
    });
  });
});

describe('shouldApplyLookupAddress', () => {
  it('blocks local_profile (phone change / onVerified) when draft address is locked', () => {
    expect(
      shouldApplyLookupAddress({
        source: 'local_profile',
        draftAddressLocked: true,
        hasSavedAddresses: false,
      })
    ).toBe(false);
  });

  it('blocks server_lookup when draft address is locked', () => {
    expect(
      shouldApplyLookupAddress({
        source: 'server_lookup',
        draftAddressLocked: true,
        hasSavedAddresses: false,
      })
    ).toBe(false);
    expect(
      shouldApplyLookupAddress({
        source: 'server_lookup',
        draftAddressLocked: true,
        hasSavedAddresses: true,
      })
    ).toBe(false);
  });

  it('applies local_profile only when unlocked and no saved addresses exist', () => {
    expect(
      shouldApplyLookupAddress({
        source: 'local_profile',
        draftAddressLocked: false,
        hasSavedAddresses: false,
      })
    ).toBe(true);
    expect(
      shouldApplyLookupAddress({
        source: 'local_profile',
        draftAddressLocked: false,
        hasSavedAddresses: true,
      })
    ).toBe(false);
  });

  it('applies server_lookup when unlocked regardless of existing saved addresses', () => {
    expect(
      shouldApplyLookupAddress({
        source: 'server_lookup',
        draftAddressLocked: false,
        hasSavedAddresses: false,
      })
    ).toBe(true);
    expect(
      shouldApplyLookupAddress({
        source: 'server_lookup',
        draftAddressLocked: false,
        hasSavedAddresses: true,
      })
    ).toBe(true);
  });
});

describe('mergeLookupAddresses', () => {
  const draftAddr = {
    id: 'draft-d-1',
    label: 'Endereço do pedido',
    cep: '69000000',
    street: 'Rua do Rascunho',
    number: '10',
    neighborhood: 'Centro',
    city: 'Manaus',
    state: 'AM',
  };
  const savedAddr = {
    id: 'addr-1',
    label: 'Casa',
    cep: '69010000',
    street: 'Rua Antiga',
    number: '55',
    neighborhood: 'Adrianópolis',
    city: 'Manaus',
    state: 'AM',
    isDefault: true,
  };

  it('keeps draft address cards ahead of lookup addresses while locked', () => {
    expect(mergeLookupAddresses([draftAddr], [savedAddr], true)).toEqual([draftAddr, savedAddr]);
  });

  it('replaces with lookup addresses when unlocked', () => {
    expect(mergeLookupAddresses([draftAddr], [savedAddr], false)).toEqual([savedAddr]);
  });
});

describe('linked draft storage', () => {
  beforeEach(() => {
    const map = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => map.set(key, value),
      removeItem: (key: string) => map.delete(key),
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('isolates the online cart from each table', () => {
    saveLinkedDraftId('super-acai', '', 'd-1');
    saveLinkedDraftId('super-acai', '5', 'd-2');
    clearLinkedDraftId('super-acai', '');

    expect(readLinkedDraftId('super-acai', '')).toBeNull();
    expect(readLinkedDraftId('super-acai', '5')).toBe('d-2');
  });

  it('never throws when storage is blocked', () => {
    const blocked = () => {
      throw new Error('denied');
    };
    vi.stubGlobal('sessionStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });

    expect(() => saveLinkedDraftId('super-acai', '', 'd-1')).not.toThrow();
    expect(() => clearLinkedDraftId('super-acai', '')).not.toThrow();
    expect(readLinkedDraftId('super-acai', '')).toBeNull();
  });
});
