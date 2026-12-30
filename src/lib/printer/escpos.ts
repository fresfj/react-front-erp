const ESC_INIT = [0x1b, 0x40];
const FEED_AND_CUT = [0x1d, 0x56, 0x41, 0x10];

export function normalizeTicketText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function encodeEscPosTicket(text: string): Uint8Array {
  const normalized = normalizeTicketText(text);
  const body = new TextEncoder().encode(`${normalized}\n\n`);
  const bytes = new Uint8Array(ESC_INIT.length + body.length + FEED_AND_CUT.length);
  bytes.set(ESC_INIT, 0);
  bytes.set(body, ESC_INIT.length);
  bytes.set(FEED_AND_CUT, ESC_INIT.length + body.length);
  return bytes;
}

export function extractTicketTextFromElement(element: HTMLElement | null): string {
  if (!element) return '';
  return normalizeTicketText(element.innerText || element.textContent || '');
}
