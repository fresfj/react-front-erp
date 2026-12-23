import { vi, it, expect, describe, beforeEach } from 'vitest';

import {
  readStoredUtm,
  buildSampleUtmUrl,
  parseUtmFromSearch,
  captureUtmFromSearch,
} from '../public-utm';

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

describe('public-utm', () => {
  beforeEach(() => {
    vi.stubGlobal('sessionStorage', createMemoryStorage());
  });

  it('parses and normalizes utm params from query string', () => {
    const parsed = parseUtmFromSearch(
      '?utm_source=Instagram&utm_medium=Bio&utm_campaign=Acai_Verao&utm_content=Btn1&utm_term=Acai'
    );
    expect(parsed).toEqual({
      source: 'instagram',
      medium: 'bio',
      campaign: 'acai_verao',
      content: 'btn1',
      term: 'acai',
    });
  });

  it('returns null when query string has no utm params', () => {
    expect(parseUtmFromSearch('?foo=bar')).toBeNull();
    expect(parseUtmFromSearch('')).toBeNull();
  });

  it('preserves first-touch utm across internal navigation without query params', () => {
    captureUtmFromSearch('minha-loja', '?utm_source=whatsapp&utm_campaign=promo_sexta');
    captureUtmFromSearch('minha-loja', '');
    expect(readStoredUtm('minha-loja')).toEqual({
      source: 'whatsapp',
      campaign: 'promo_sexta',
    });
  });

  it('records external referrer only when no utm params exist and ignores same-host referrer', () => {
    captureUtmFromSearch('loja-a', '', 'https://app.ds3i.com.br/p/loja-a', 'app.ds3i.com.br');
    expect(readStoredUtm('loja-a')).toBeUndefined();

    captureUtmFromSearch('loja-b', '', 'https://l.instagram.com/?u=abc', 'app.ds3i.com.br');
    expect(readStoredUtm('loja-b')).toEqual({ referrer: 'l.instagram.com' });
  });

  it('builds a clean sample UTM URL for the store', () => {
    expect(buildSampleUtmUrl('https://app.ds3i.com.br/', 'acai-raiz')).toBe(
      'https://app.ds3i.com.br/p/acai-raiz?utm_source=instagram&utm_medium=bio&utm_campaign=cardapio'
    );
  });
});
