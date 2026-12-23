import type {
  PublicStorefront,
  PublicStorefrontComplementGroup,
} from 'src/api/firestore/online-orders';

import { it, vi, expect, describe, afterEach } from 'vitest';

import {
  type WebMcpTool,
  resolveModelContext,
  registerStorefrontWebMcpTools,
} from '../use-storefront-webmcp';

// ----------------------------------------------------------------------

const requiredGroup = {
  id: 'g1',
  name: 'Tamanho',
  active: true,
  required: true,
  allowMultiple: false,
  minSelections: 1,
  maxSelections: 1,
  allowRepeat: false,
  pricingMode: 'per_option',
  uniformPrice: 0,
  options: [{ id: 'o1', name: 'Grande', price: 3, active: true }],
  productIds: ['p2'],
  sortOrder: 0,
} as PublicStorefrontComplementGroup;

const store: PublicStorefront = {
  storeName: 'Super Açaí',
  isOpen: true,
  estimatedMinutes: 30,
  deliveryFee: 5,
  acceptDelivery: true,
  acceptPickup: true,
  paymentMethodsOnDelivery: ['pix'],
  products: [
    { id: 'p1', name: 'Açaí 500ml', category: 'Açaí', salePrice: 22 },
    { id: 'p2', name: 'Suco', category: 'Bebidas', salePrice: 8 },
  ],
  complementGroups: [requiredGroup],
};

function setup(tableCode?: string) {
  const tools = new Map<string, WebMcpTool>();
  const signals: AbortSignal[] = [];
  const modelContext = {
    registerTool: vi.fn((tool: WebMcpTool, options?: { signal?: AbortSignal }) => {
      tools.set(tool.name, tool);
      if (options?.signal) signals.push(options.signal);
    }),
    unregisterTool: vi.fn((name: string) => {
      tools.delete(name);
    }),
  };
  const onAddProduct = vi.fn(() => ({ ok: true, message: 'Adicionado' }));
  const onOpenCheckout = vi.fn(() => ({ ok: true, message: 'Aberto' }));
  const cleanup = registerStorefrontWebMcpTools(modelContext, {
    store,
    slug: 'super-acai',
    tableCode,
    onAddProduct,
    onOpenCheckout,
  });
  const call = async (name: string, input: Record<string, unknown> = {}) => {
    const result = await tools.get(name)!.execute(input);
    return { isError: result.isError, text: result.content[0].text };
  };
  return { tools, signals, modelContext, onAddProduct, onOpenCheckout, cleanup, call };
}

describe('registerStorefrontWebMcpTools', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('registers the three storefront tools and removes them on cleanup', () => {
    const { tools, signals, modelContext, cleanup } = setup();
    expect(Array.from(tools.keys())).toEqual(['list_menu_items', 'add_to_cart', 'open_checkout']);

    cleanup();

    expect(tools.size).toBe(0);
    expect(modelContext.unregisterTool).toHaveBeenCalledTimes(3);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
  });

  it('is a no-op when modelContext is missing or incomplete', () => {
    const params = { store, slug: 's', onAddProduct: vi.fn(), onOpenCheckout: vi.fn() };
    expect(() => registerStorefrontWebMcpTools(undefined, params)()).not.toThrow();
    expect(() => registerStorefrontWebMcpTools({}, params)()).not.toThrow();
  });

  it('does not register tools before the store is loaded', () => {
    const registerTool = vi.fn();
    registerStorefrontWebMcpTools(
      { registerTool },
      { store: null, slug: 's', onAddProduct: vi.fn(), onOpenCheckout: vi.fn() }
    );
    expect(registerTool).not.toHaveBeenCalled();
  });

  it('survives browsers that throw or reject on registration', async () => {
    const params = { store, slug: 's', onAddProduct: vi.fn(), onOpenCheckout: vi.fn() };
    const throwing = {
      registerTool: () => {
        throw new Error('NotAllowedError');
      },
    };
    const rejecting = { registerTool: () => Promise.reject(new Error('InvalidStateError')) };

    expect(() => registerStorefrontWebMcpTools(throwing, params)()).not.toThrow();
    expect(() => registerStorefrontWebMcpTools(rejecting, params)()).not.toThrow();
    // An unhandled rejection here would fail the Vitest run.
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });

  it('lists menu items with accent-insensitive search', async () => {
    const { call } = setup();
    const { items, total } = JSON.parse((await call('list_menu_items', { query: 'acai' })).text);

    expect(total).toBe(1);
    expect(items[0]).toMatchObject({
      productId: 'p1',
      price: 22,
      requiresOptions: false,
      path: '/p/super-acai/produto/acai-500ml',
    });
  });

  it('uses table paths in table mode', async () => {
    const { call } = setup('mesa-7');
    const { items } = JSON.parse((await call('list_menu_items', { category: 'bebidas' })).text);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      requiresOptions: true,
      path: '/p/super-acai/mesa/mesa-7/produto/suco',
    });
  });

  it('adds a product to the cart, defaulting quantity to 1', async () => {
    const { call, onAddProduct } = setup();

    expect((await call('add_to_cart', { productId: 'p1' })).isError).toBeUndefined();
    expect(onAddProduct).toHaveBeenCalledWith(store.products[0], 1, undefined);

    await call('add_to_cart', { productId: 'p1', quantity: 2, notes: ' sem granola ' });
    expect(onAddProduct).toHaveBeenLastCalledWith(store.products[0], 2, 'sem granola');
  });

  it.each([
    ['unknown product', { productId: 'nope' }],
    ['required options', { productId: 'p2' }],
    ['zero quantity', { productId: 'p1', quantity: 0 }],
    ['fractional quantity', { productId: 'p1', quantity: 1.5 }],
    ['excessive quantity', { productId: 'p1', quantity: 100 }],
  ])('rejects add_to_cart with %s', async (_label, input) => {
    const { call, onAddProduct } = setup();

    expect((await call('add_to_cart', input)).isError).toBe(true);
    expect(onAddProduct).not.toHaveBeenCalled();
  });

  it('reports refusals from the storefront as tool errors', async () => {
    const { call, onOpenCheckout } = setup();
    onOpenCheckout.mockReturnValueOnce({ ok: false, message: 'Carrinho vazio' });

    expect(await call('open_checkout')).toEqual({ isError: true, text: 'Carrinho vazio' });
    expect((await call('open_checkout')).isError).toBeUndefined();
  });

  it('resolves modelContext from navigator, then document, else undefined', () => {
    const fromNavigator = { registerTool: vi.fn() };
    const fromDocument = { registerTool: vi.fn() };

    vi.stubGlobal('navigator', {});
    vi.stubGlobal('document', {});
    expect(resolveModelContext()).toBeUndefined();

    vi.stubGlobal('document', { modelContext: fromDocument });
    expect(resolveModelContext()).toBe(fromDocument);

    vi.stubGlobal('navigator', { modelContext: fromNavigator });
    expect(resolveModelContext()).toBe(fromNavigator);
  });
});
