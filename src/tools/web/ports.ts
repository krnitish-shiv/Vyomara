/** Ports and shapes for fetching pages and searching the web. */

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
