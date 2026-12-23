/**
 * Local model servers (Ollama, LM Studio, llama.cpp and similar) speak the
 * OpenAI chat API on this machine and need no API key.
 */

/** The host and port of a base URL when it points at this machine, otherwise undefined. */
export function localEndpoint(baseUrl: string | undefined): string | undefined {
  const trimmed = baseUrl?.trim();
  if (!trimmed) return undefined;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
  const host = url.hostname.toLowerCase();
  const loopback = host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(host);
  return loopback ? url.host : undefined;
}

/** The OpenAI SDK refuses an empty key; local servers ignore whatever is sent. */
export const LOCAL_PLACEHOLDER_KEY = 'local-model-no-key';
