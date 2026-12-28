const test = require('node:test');
const assert = require('node:assert/strict');

const {
  DEFAULT_PUBLIC_STOREFRONT_ORIGIN,
  isBackendHost,
  resolveStorefrontBaseUrl,
} = require('./storefront-url');

test.beforeEach(() => {
  delete process.env.PUBLIC_STOREFRONT_BASE_URL;
});

test('isBackendHost detects Cloud Functions and Cloud Run hosts', () => {
  assert.equal(
    isBackendHost('https://us-central1-checkout-shop-b5bb3.cloudfunctions.net'),
    true
  );
  assert.equal(isBackendHost('https://wallethttpgateway-xxxxx.a.run.app'), true);
  assert.equal(isBackendHost('https://app.ds3i.com.br'), false);
});

test('resolveStorefrontBaseUrl prefers PUBLIC_STOREFRONT_BASE_URL', () => {
  process.env.PUBLIC_STOREFRONT_BASE_URL = ' https://cardapio.exemplo.com// ';
  assert.equal(
    resolveStorefrontBaseUrl({
      headers: { 'x-forwarded-host': 'us-central1-checkout-shop-b5bb3.cloudfunctions.net' },
    }),
    'https://cardapio.exemplo.com'
  );
});

test('resolveStorefrontBaseUrl replaces Cloud Functions hosts with the public storefront', () => {
  assert.equal(
    resolveStorefrontBaseUrl({
      headers: {
        'x-forwarded-proto': 'https',
        'x-forwarded-host': 'us-central1-checkout-shop-b5bb3.cloudfunctions.net',
      },
    }),
    DEFAULT_PUBLIC_STOREFRONT_ORIGIN
  );
});

test('resolveStorefrontBaseUrl keeps a public storefront request host', () => {
  assert.equal(
    resolveStorefrontBaseUrl({
      headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'app.ds3i.com.br' },
    }),
    'https://app.ds3i.com.br'
  );
});

test('resolveStorefrontBaseUrl falls back when the request host is missing', () => {
  assert.equal(resolveStorefrontBaseUrl(undefined), DEFAULT_PUBLIC_STOREFRONT_ORIGIN);
});
