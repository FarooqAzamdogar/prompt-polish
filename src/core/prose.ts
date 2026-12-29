/** Both the literal detector and the local editor use these placeholders. */
export const TOKEN = /\[\[PP_[a-z0-9]+_\d+\]\]/g;

// An escaped quote is part of the message. If the author is still typing a
// quote, leave it alone up to the line break, without swallowing the next line.
const QUOTATION = /(?<!\\)"(?:[^"\\\r\n]|\\[^\r\n])*"?|“[^“”\r\n]*”?/g;

/**
 * Keep reported speech together through every pass, including sentence sorting.
 * A quotation can itself contain technical placeholders. Restore the outer
 * quotation first, then let the original literal validator check those tokens.
 */
export function shieldQuotations(text: string) {
  const quotes: string[] = [];
  if (!/["“]/.test(text)) return { text, quotes, restore: (value: string) => value };
  const used = new Set(Array.from(text.matchAll(/\[\[PP_(quote\d*)_/g), (m) => m[1]));
  let nonce = 'quote';
  for (let i = 0; used.has(nonce); i++) nonce = 'quote' + i;
  const masked = text.replace(QUOTATION, (quote) => '[[PP_' + nonce + '_' + quotes.push(quote) + ']]');
  const pattern = new RegExp('\\[\\[PP_' + nonce + '_(\\d+)\\]\\]', 'g');
  return {
    text: masked,
    quotes,
    restore: (value: string) => value.replace(pattern, (match, n: string) => quotes[Number(n) - 1] ?? match),
  };
}

/** Apply a text rule to prose only, never across a placeholder or quoted example. */
export function mapProse(text: string, fn: (prose: string, index: number) => string): string {
  const shield = shieldQuotations(text);
  let out = '';
  let last = 0;
  for (const match of shield.text.matchAll(TOKEN)) {
    if (match.index > last) out += fn(shield.text.slice(last, match.index), last);
    out += match[0];
    last = match.index + match[0].length;
  }
  return shield.restore(out + (last < shield.text.length ? fn(shield.text.slice(last), last) : ''));
}
