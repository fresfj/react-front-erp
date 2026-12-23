import type { PublicStorefront, PublicStorefrontProduct } from 'src/api/firestore/online-orders';

import { useMemo } from 'react';
import { Helmet } from 'react-helmet-async';

// ----------------------------------------------------------------------

const SCHEMA_DAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export function buildStoreSeoDescription(store: PublicStorefront): string {
  if (store.description && store.description.trim()) {
    return store.description.trim();
  }

  const modes: string[] = [];
  if (store.acceptDelivery) modes.push('Delivery');
  if (store.acceptPickup) modes.push('Retirada no balcão');

  const cityPart = [store.address?.city, store.address?.state].filter(Boolean).join(' - ');
  const categories = Array.from(
    new Set((store.products || []).map((p) => p.category).filter(Boolean))
  ).slice(0, 4);

  const catPart = categories.length ? ` Confira: ${categories.join(', ')}.` : '';

  return `Faça seu pedido online em ${store.storeName}${cityPart ? ` (${cityPart})` : ''}.${
    modes.length ? ` ${modes.join(' e ')}.` : ''
  }${catPart}`.trim();
}

export function buildStoreSharePayload(store: PublicStorefront, slug: string) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const storeUrl = `${origin}/p/${slug}`;
  const description = buildStoreSeoDescription(store);
  const title = `${store.storeName} — Cardápio Online`;

  const whatsappText = `*${store.storeName}*\n${description}\n\nPeça online agora:\n${storeUrl}`;

  return {
    title,
    description,
    storeUrl,
    whatsappText,
    whatsappShareUrl: `https://wa.me/?text=${encodeURIComponent(whatsappText)}`,
  };
}

/** Escapa `<` para impedir que conteúdo da loja feche a tag `<script>` (paridade com o backend). */
export function serializeJsonLd(jsonLd: object): string {
  return JSON.stringify(jsonLd).replace(/</g, '\\u003c');
}

const DEFAULT_MENU_SECTION = 'Cardápio';
const MAX_MENU_ITEMS = 80;
const MAX_CUISINES = 6;

function buildOffer(store: PublicStorefront, product: PublicStorefrontProduct) {
  return {
    '@type': 'Offer',
    priceCurrency: 'BRL',
    price: Number(product.salePrice || 0).toFixed(2),
    availability: store.isOpen ? 'https://schema.org/InStock' : 'https://schema.org/PreOrder',
  };
}

function buildMenuItem(store: PublicStorefront, product: PublicStorefrontProduct) {
  return {
    '@type': 'MenuItem',
    name: product.name,
    ...(product.description ? { description: product.description } : {}),
    ...(product.imageUrl ? { image: product.imageUrl } : {}),
    offers: buildOffer(store, product),
  };
}

/** Espelha `buildStoreMenuJsonLd` de `functions/online-orders-domain.js`. */
export function buildStoreJsonLd(store: PublicStorefront, slug: string, origin: string) {
  const canonicalUrl = `${origin}/p/${slug}`;
  const image = store.bannerUrl || store.logoUrl;

  const openingHoursSpecification = (store.openingHours || [])
    .filter((h) => !h.closed && h.open && h.close)
    .map((h) => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: SCHEMA_DAYS[Number(h.day)] || 'Monday',
      opens: h.open,
      closes: h.close,
    }));

  const sections = new Map<string, ReturnType<typeof buildMenuItem>[]>();
  (store.products || []).slice(0, MAX_MENU_ITEMS).forEach((product) => {
    const name = product.category?.trim() || DEFAULT_MENU_SECTION;
    const items = sections.get(name) || [];
    items.push(buildMenuItem(store, product));
    sections.set(name, items);
  });

  const servesCuisine = Array.from(sections.keys())
    .filter((name) => name !== DEFAULT_MENU_SECTION)
    .slice(0, MAX_CUISINES);

  return {
    '@context': 'https://schema.org',
    '@type': 'FoodEstablishment',
    name: store.storeName,
    description: buildStoreSeoDescription(store),
    url: canonicalUrl,
    ...(image ? { image } : {}),
    ...(store.logoUrl ? { logo: store.logoUrl } : {}),
    ...(store.whatsapp ? { telephone: store.whatsapp } : {}),
    ...(servesCuisine.length ? { servesCuisine } : {}),
    acceptsReservations: false,
    ...(store.address?.street || store.address?.city
      ? {
          address: {
            '@type': 'PostalAddress',
            streetAddress: [store.address.street, store.address.number].filter(Boolean).join(', '),
            addressLocality: store.address.city || '',
            addressRegion: store.address.state || '',
            postalCode: store.address.zipCode || '',
            addressCountry: 'BR',
          },
        }
      : {}),
    ...(openingHoursSpecification.length ? { openingHoursSpecification } : {}),
    hasMenu: {
      '@type': 'Menu',
      name: `Cardápio ${store.storeName}`,
      hasMenuSection: Array.from(sections, ([name, hasMenuItem]) => ({
        '@type': 'MenuSection',
        name,
        hasMenuItem,
      })),
    },
    potentialAction: {
      '@type': 'OrderAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${canonicalUrl}?utm_source=search_action`,
        actionPlatform: [
          'http://schema.org/DesktopWebPlatform',
          'http://schema.org/MobileWebPlatform',
        ],
      },
    },
  };
}

export function buildProductJsonLd(
  store: PublicStorefront,
  product: PublicStorefrontProduct,
  slug: string,
  productSlug: string,
  origin: string
) {
  const url = `${origin}/p/${slug}/produto/${productSlug}`;

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    url,
    ...(product.description ? { description: product.description } : {}),
    ...(product.imageUrl ? { image: product.imageUrl } : {}),
    ...(product.category ? { category: product.category } : {}),
    offers: {
      ...buildOffer(store, product),
      url,
      seller: { '@type': 'FoodEstablishment', name: store.storeName, url: `${origin}/p/${slug}` },
    },
  };
}

// ----------------------------------------------------------------------

function getOrigin(): string {
  return typeof window !== 'undefined' ? window.location.origin : '';
}

type SeoHeadProps = {
  title: string;
  description: string;
  canonicalUrl: string;
  llmsUrl: string;
  siteName: string;
  image?: string;
  imageAlt: string;
  preloadImage?: string;
  jsonLd: object;
};

function SeoHead({
  title,
  description,
  canonicalUrl,
  llmsUrl,
  siteName,
  image,
  imageAlt,
  preloadImage,
  jsonLd,
}: SeoHeadProps) {
  return (
    <Helmet>
      <html lang="pt-BR" />
      <title>{title}</title>
      <meta name="description" content={description} />
      <meta name="robots" content="index, follow" />
      <link rel="canonical" href={canonicalUrl} />
      <link
        rel="alternate"
        type="text/markdown"
        href={llmsUrl}
        title="Cardápio estruturado para IA"
      />

      {/* Open Graph (WhatsApp, Facebook, LinkedIn, Telegram) */}
      <meta property="og:type" content="website" />
      <meta property="og:locale" content="pt_BR" />
      <meta property="og:site_name" content={siteName} />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:url" content={canonicalUrl} />
      {image && <meta property="og:image" content={image} />}
      {image && <meta property="og:image:secure_url" content={image} />}
      {image && <meta property="og:image:width" content="1200" />}
      {image && <meta property="og:image:height" content="630" />}
      {image && <meta property="og:image:alt" content={imageAlt} />}

      {/* Twitter Card */}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      {image && <meta name="twitter:image" content={image} />}

      {/* Preload da imagem principal para otimizar LCP */}
      {preloadImage && <link rel="preload" as="image" href={preloadImage} />}

      {/* JSON-LD Estruturado (Google Rich Results + agentes de IA) */}
      <script type="application/ld+json">{serializeJsonLd(jsonLd)}</script>
    </Helmet>
  );
}

type PublicStoreSeoHeadProps = {
  store: PublicStorefront;
  slug: string;
};

export function PublicStoreSeoHead({ store, slug }: PublicStoreSeoHeadProps) {
  const origin = getOrigin();
  const canonicalUrl = `${origin}/p/${slug}`;
  const jsonLd = useMemo(() => buildStoreJsonLd(store, slug, origin), [origin, slug, store]);

  return (
    <SeoHead
      title={`${store.storeName} — Cardápio Online e Delivery`}
      description={jsonLd.description}
      canonicalUrl={canonicalUrl}
      llmsUrl={`${canonicalUrl}/llms.txt`}
      siteName={store.storeName}
      image={store.bannerUrl || store.logoUrl}
      imageAlt={store.storeName}
      preloadImage={store.bannerUrl}
      jsonLd={jsonLd}
    />
  );
}

type PublicProductSeoHeadProps = PublicStoreSeoHeadProps & {
  product: PublicStorefrontProduct;
  productSlug: string;
};

export function PublicProductSeoHead({
  store,
  product,
  slug,
  productSlug,
}: PublicProductSeoHeadProps) {
  const origin = getOrigin();
  const jsonLd = useMemo(
    () => buildProductJsonLd(store, product, slug, productSlug, origin),
    [origin, product, productSlug, slug, store]
  );

  return (
    <SeoHead
      title={`${product.name} - ${store.storeName}`}
      description={product.description?.trim() || buildStoreSeoDescription(store)}
      canonicalUrl={jsonLd.url}
      llmsUrl={`${origin}/p/${slug}/llms.txt`}
      siteName={store.storeName}
      image={product.imageUrl || store.bannerUrl || store.logoUrl}
      imageAlt={product.name}
      preloadImage={product.imageUrl}
      jsonLd={jsonLd}
    />
  );
}
