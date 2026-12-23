import type { PublicStorefront, PublicStorefrontProduct } from 'src/api/firestore/online-orders';

import { useRef, useEffect } from 'react';

import { paths } from 'src/routes/paths';

import { normalizeSearchText } from 'src/utils/smart-product-search';

import { validateGroupSelection } from 'src/sections/inventory/product/complement-rules';

import { buildProductSlug } from './public-product-slug';

// ----------------------------------------------------------------------

type WebMcpToolResult = {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
};

export type WebMcpTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean };
  execute: (input?: Record<string, unknown>) => Promise<WebMcpToolResult>;
};

/** API experimental: versões antigas usam `unregisterTool`, as atuais usam `AbortSignal`. */
export type WebMcpModelContext = {
  registerTool?: (tool: WebMcpTool, options?: { signal?: AbortSignal }) => unknown;
  unregisterTool?: (name: string) => unknown;
};

type StorefrontActionResult = { ok: boolean; message: string };

export type StorefrontWebMcpParams = {
  store: PublicStorefront | null;
  slug: string;
  /** Presente no modo Mesa (`/p/:slug/mesa/:tableCode`). */
  tableCode?: string;
  onAddProduct: (
    product: PublicStorefrontProduct,
    qty: number,
    notes?: string
  ) => StorefrontActionResult;
  onOpenCheckout: () => StorefrontActionResult;
};

const MAX_QTY = 99;
const MAX_NOTES_LENGTH = 280;

function toResult({ ok, message }: StorefrontActionResult): WebMcpToolResult {
  return { content: [{ type: 'text', text: message }], ...(ok ? {} : { isError: true }) };
}

function toError(message: string): WebMcpToolResult {
  return toResult({ ok: false, message });
}

function requiresOptions(store: PublicStorefront, productId: string): boolean {
  return (store.complementGroups || []).some(
    (group) =>
      group.active !== false &&
      group.productIds.includes(productId) &&
      group.options.some((option) => option.active) &&
      !validateGroupSelection(group, {}).valid
  );
}

function buildTools(store: PublicStorefront, params: StorefrontWebMcpParams): WebMcpTool[] {
  const { slug, tableCode, onAddProduct, onOpenCheckout } = params;

  const productPath = (product: PublicStorefrontProduct) => {
    const productSlug = buildProductSlug(product, store.products);
    return tableCode
      ? paths.publicStore.tableProduct(slug, tableCode, productSlug)
      : paths.publicStore.product(slug, productSlug);
  };

  return [
    {
      name: 'list_menu_items',
      description: `Lista os itens do cardápio de ${store.storeName} com preços em BRL. Aceita busca por texto e filtro por categoria.`,
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Texto para buscar no nome ou na descrição' },
          category: { type: 'string', description: 'Nome exato da categoria' },
        },
      },
      annotations: { readOnlyHint: true },
      execute: async (input = {}) => {
        const tokens = normalizeSearchText(String(input.query ?? ''))
          .split(/\s+/)
          .filter(Boolean);
        const category = normalizeSearchText(String(input.category ?? ''));

        const items = store.products
          .filter((product) => {
            if (category && normalizeSearchText(product.category) !== category) return false;
            const haystack = normalizeSearchText(
              `${product.name} ${product.description || ''} ${product.category || ''}`
            );
            return tokens.every((token) => haystack.includes(token));
          })
          .map((product) => ({
            productId: product.id,
            name: product.name,
            category: product.category,
            description: product.description,
            price: product.salePrice,
            requiresOptions: requiresOptions(store, product.id),
            path: productPath(product),
          }));

        return toResult({
          ok: true,
          message: JSON.stringify({
            storeName: store.storeName,
            isOpen: store.isOpen,
            currency: 'BRL',
            total: items.length,
            items,
          }),
        });
      },
    },
    {
      name: 'add_to_cart',
      description:
        'Adiciona um produto à sacola. Itens com requiresOptions=true precisam ser montados na página do produto.',
      inputSchema: {
        type: 'object',
        properties: {
          productId: { type: 'string', description: 'productId retornado por list_menu_items' },
          quantity: { type: 'integer', minimum: 1, maximum: MAX_QTY, default: 1 },
          notes: {
            type: 'string',
            maxLength: MAX_NOTES_LENGTH,
            description: 'Observações do item',
          },
        },
        required: ['productId'],
      },
      execute: async (input = {}) => {
        const product = store.products.find((item) => item.id === input.productId);
        if (!product) {
          return toError('Produto não encontrado. Use list_menu_items para obter o productId.');
        }

        const quantity = input.quantity ?? 1;
        if (
          typeof quantity !== 'number' ||
          !Number.isInteger(quantity) ||
          quantity < 1 ||
          quantity > MAX_QTY
        ) {
          return toError(`A quantidade deve ser um número inteiro entre 1 e ${MAX_QTY}.`);
        }

        if (requiresOptions(store, product.id)) {
          return toError(
            `"${product.name}" exige a escolha de complementos. Abra ${productPath(product)} para montar o item.`
          );
        }

        const notes =
          typeof input.notes === 'string'
            ? input.notes.trim().slice(0, MAX_NOTES_LENGTH) || undefined
            : undefined;

        return toResult(onAddProduct(product, quantity, notes));
      },
    },
    {
      name: 'open_checkout',
      description:
        'Abre a tela de finalização com os itens da sacola. Não envia o pedido: o cliente revisa e confirma.',
      inputSchema: { type: 'object', properties: {} },
      execute: async () => toResult(onOpenCheckout()),
    },
  ];
}

// ----------------------------------------------------------------------

export function resolveModelContext(): WebMcpModelContext | undefined {
  const fromNavigator =
    typeof navigator !== 'undefined'
      ? (navigator as { modelContext?: WebMcpModelContext }).modelContext
      : undefined;
  if (fromNavigator) return fromNavigator;

  return typeof document !== 'undefined'
    ? (document as { modelContext?: WebMcpModelContext }).modelContext
    : undefined;
}

/** Registra as tools da vitrine e retorna o cleanup. Nunca lança: a loja funciona sem WebMCP. */
export function registerStorefrontWebMcpTools(
  modelContext: WebMcpModelContext | undefined,
  params: StorefrontWebMcpParams
): () => void {
  if (!params.store || typeof modelContext?.registerTool !== 'function') return () => {};

  const controller = new AbortController();
  const registeredNames: string[] = [];

  buildTools(params.store, params).forEach((tool) => {
    try {
      const pending = modelContext.registerTool?.(tool, { signal: controller.signal });
      registeredNames.push(tool.name);
      Promise.resolve(pending).catch(() => {
        // registro recusado pelo navegador (permissão, nome duplicado ou abort)
      });
    } catch {
      // API experimental indisponível neste contexto
    }
  });

  return () => {
    controller.abort();
    registeredNames.forEach((name) => {
      try {
        // Pode lançar ou rejeitar se o AbortSignal já tiver removido a tool
        Promise.resolve(modelContext.unregisterTool?.(name)).catch(() => {});
      } catch {
        // tool já removida
      }
    });
  };
}

export function useStorefrontWebMcp(params: StorefrontWebMcpParams): void {
  const { store, slug, tableCode } = params;

  // Os callbacks mudam a cada render; a ref evita registrar as tools novamente
  const paramsRef = useRef(params);
  useEffect(() => {
    paramsRef.current = params;
  });

  useEffect(
    () =>
      registerStorefrontWebMcpTools(resolveModelContext(), {
        store,
        slug,
        tableCode,
        onAddProduct: (...args) => paramsRef.current.onAddProduct(...args),
        onOpenCheckout: () => paramsRef.current.onOpenCheckout(),
      }),
    [slug, store, tableCode]
  );
}
