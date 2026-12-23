import { PolishError } from '../core/errors';

const PROMPT_KEY = '"improvedPrompt"';

const SIMPLE_ESCAPES: Record<string, string> = {
  '"': '"',
  '\\': '\\',
  '/': '/',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
};

/**
 * Collects the streamed reply, within a size bound, and decodes as much of
 * the "improvedPrompt" string as has safely arrived so the panel can show a
 * preview. The preview is unverified: only the complete reply is validated.
 */
export class StreamAccumulator {
  private buffer = '';

  constructor(private readonly maxChars: number) {}

  push(delta: string): void {
    if (this.buffer.length + delta.length > this.maxChars) {
      throw new PolishError(
        'invalid_output',
        "The model's reply was far longer than expected, so it was stopped. Your text is intact. You can try again.",
        ['retry'],
      );
    }
    this.buffer += delta;
  }

  get text(): string {
    return this.buffer;
  }

  /** The decoded value of "improvedPrompt" so far. */
  preview(): { text: string; complete: boolean } {
    return decodePartialPrompt(this.buffer);
  }
}

/**
 * Decodes the JSON string value of "improvedPrompt" from an incomplete JSON
 * document. An escape sequence or surrogate pair that is cut off at the end
 * of the buffer is held back until the rest arrives.
 */
export function decodePartialPrompt(buffer: string): { text: string; complete: boolean } {
  const keyAt = buffer.indexOf(PROMPT_KEY);
  if (keyAt === -1) {
    return { text: '', complete: false };
  }
  let i = keyAt + PROMPT_KEY.length;
  while (i < buffer.length && /\s/.test(buffer[i])) i++;
  if (buffer[i] !== ':') {
    return { text: '', complete: false };
  }
  i++;
  while (i < buffer.length && /\s/.test(buffer[i])) i++;
  if (buffer[i] !== '"') {
    return { text: '', complete: false };
  }
  i++;

  let text = '';
  while (i < buffer.length) {
    const ch = buffer[i];
    if (ch === '"') {
      return { text, complete: true };
    }
    if (ch !== '\\') {
      text += ch;
      i++;
      continue;
    }
    const next = buffer[i + 1];
    if (next === undefined) {
      break; // lone backslash at the end: wait for more
    }
    if (next === 'u') {
      const hex = buffer.slice(i + 2, i + 6);
      if (hex.length < 4) {
        break; // \uXXXX not complete yet
      }
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
        break; // invalid escape: stop the preview here; final validation will reject it
      }
      text += String.fromCharCode(parseInt(hex, 16));
      i += 6;
      continue;
    }
    const decoded = SIMPLE_ESCAPES[next];
    if (decoded === undefined) {
      break;
    }
    text += decoded;
    i += 2;
  }

  // A high surrogate whose partner has not arrived yet cannot be displayed.
  const last = text.charCodeAt(text.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) {
    text = text.slice(0, -1);
  }
  return { text, complete: false };
}
