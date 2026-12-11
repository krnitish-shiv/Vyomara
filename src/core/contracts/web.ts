/** The web client port (pages, search, raw feeds) and the private-host rule every fetch obeys. */

export interface WebPage {
  readonly url: string;
  readonly title: string;
  readonly text: string;
  readonly links: readonly { readonly text: string; readonly url: string }[];
}

export interface WebSearchResult {
  readonly title: string;
  readonly url: string;
  readonly snippet: string;
}


export interface WebClientPort {
  /** The host that receives search queries, or undefined when search is not configured. */
  readonly searchHost: string | undefined;
  fetchPage(url: string, signal: AbortSignal): Promise<WebPage>;
  search(query: string, signal: AbortSignal): Promise<readonly WebSearchResult[]>;
  /** Raw feed/API text (RSS, JSON) from a public host; enables news and the built-in search. */
  fetchRaw?(url: string, signal: AbortSignal): Promise<string>;
}

/** Hosts Vyomara must never fetch on the model's behalf (loopback, private, link-local). */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/gu, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (host === '0.0.0.0' || host === '::' || host === '::1') return true;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(host);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  if (host.includes(':')) {
    return /^(?:fc|fd|fe8|fe9|fea|feb)/u.test(host) || host.startsWith('::ffff:');
  }
  return false;
}
