/** Registers the web tools: fetch_url, web_search, news_headlines; blocks private hosts. */
import type { AppConfig } from '../../config/config.ts';
import { parseFeed } from '../../core/text/rss.ts';
import { type Tool, ToolFailure, type ToolRegistry } from '../contracts.ts';
import type { ActionToolPorts } from '../actions/ports.ts';
import { dropNulls, isRecord, onlyKeys, validateWebUrl } from '../actions/validation.ts';
import { BUILT_IN_SEARCH_HOSTS, builtInSearch } from './search.ts';

interface NewsInput {
  readonly topic?: string;
  readonly language?: 'en' | 'hi';
  readonly count?: number;
}

function newsInputError(value: unknown): string | undefined {
  if (!isRecord(value)) return 'Arguments must be a JSON object.';
  if (Object.keys(value).some(key => !['topic', 'language', 'count'].includes(key))) return 'Use only topic, language, and count.';
  if (value.topic !== undefined && (typeof value.topic !== 'string' || value.topic.length > 120)) return 'topic must be short text.';
  if (value.language !== undefined && value.language !== 'en' && value.language !== 'hi') return 'language must be "en" or "hi".';
  if (value.count !== undefined && (!Number.isInteger(value.count) || (value.count as number) < 1 || (value.count as number) > 20)) return 'count must be 1 to 20.';
  return undefined;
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

interface FetchInput {
  readonly url: string;
  readonly offset?: number;
}

interface SearchInput {
  readonly query: string;
}

function fetchInputError(value: unknown): string | undefined {
  if (!isRecord(value)) return 'Arguments must be a JSON object.';
  const keys = onlyKeys(value, ['url', 'offset']);
  if (keys) return keys;
  if (typeof value.url !== 'string' || value.url.length > 4_096) return 'url must be a web address.';
  const invalid = validateWebUrl(value.url);
  if (invalid) return invalid;
  if (isPrivateHost(new URL(value.url).hostname)) return 'Local and private network addresses cannot be fetched.';
  if (value.offset !== undefined && (typeof value.offset !== 'number' || !Number.isSafeInteger(value.offset) || value.offset < 0)) {
    return 'offset must be a non-negative integer (a character position from an earlier result).';
  }
  return undefined;
}

function searchInputError(value: unknown): string | undefined {
  if (!isRecord(value)) return 'Arguments must be a JSON object.';
  const keys = onlyKeys(value, ['query']);
  if (keys) return keys;
  if (typeof value.query !== 'string' || value.query.trim() === '' || value.query.length > 400) {
    return 'query must be non-empty search text of at most 400 characters.';
  }
  return undefined;
}

/** Register fetch_url and, when a search backend is configured, web_search. */
export function registerWebTools(
  registry: ToolRegistry,
  config: AppConfig,
  ports: ActionToolPorts,
): void {
  const { approval, approvalMemory, web } = ports;
  if (!web) return;
  const windowChars = Math.max(1_000, config.maxToolOutputChars - 4_000);

  const approve = async (operation: 'fetch' | 'search', target: string, host: string, signal: AbortSignal): Promise<boolean> => {
    if (approvalMemory?.hasHost(host)) return true;
    const decision = await approval.request({ kind: 'web', operation, target, host }, signal);
    if (decision === 'always') approvalMemory?.allowHost(host);
    return decision !== false;
  };

  const fetchUrl: Tool<FetchInput, Record<string, unknown>> = {
    id: 'fetch_url',
    effect: 'network',
    description: 'Read a public web page YOURSELF (after approval): returns its text, title, and links so you can answer from it. Use whenever the user wants information from a page or site ("padh ke batao", "check karo", "what does the docs say"). Long pages are split: call again with offset = nextOffset.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Full http(s) address.', maxLength: 4_096 },
        offset: { type: 'integer', description: 'Optional character offset from a previous truncated result.', minimum: 0 },
      },
      required: ['url'],
      additionalProperties: false,
    },
    normalizeInput: dropNulls,
    validateInput: (value): value is FetchInput => fetchInputError(value) === undefined,
    inputError: fetchInputError,
    validateOutput: (value): value is Record<string, unknown> => isRecord(value) && typeof value.status === 'string',
    async run(input, signal) {
      const url = new URL(input.url);
      if (!await approve('fetch', url.href, url.hostname, signal)) {
        return { status: 'rejected', url: url.href };
      }
      const page = await web.fetchPage(url.href, signal);
      const offset = Math.min(input.offset ?? 0, page.text.length);
      const content = page.text.slice(offset, offset + windowChars);
      const nextOffset = offset + content.length;
      return {
        status: 'fetched',
        url: page.url,
        title: page.title,
        content,
        totalChars: page.text.length,
        truncated: nextOffset < page.text.length,
        ...(nextOffset < page.text.length ? { nextOffset } : {}),
        ...(offset === 0 ? { links: page.links.slice(0, 25) } : {}),
      };
    },
  };
  registry.register(fetchUrl);

  const fetchRaw = web.fetchRaw?.bind(web);

  if (fetchRaw) {
    const newsTool: Tool<NewsInput, Record<string, unknown>> = {
      id: 'news_headlines',
      effect: 'network',
      description: 'Get current news headlines (after approval) from Google News: titles, publishers, times, and links. Use for "aaj ki news", "latest headlines", "what happened with X today". Optional topic narrows it (e.g. "cricket", "AI", "Delhi"); language "hi" gives Hindi news. Answer in chat with a short list, each headline as a Markdown link [headline](url) followed by publisher and time (never paste the long URL itself); fetch_url an article only if the user wants details.',
      parameters: {
        type: 'object',
        properties: {
          topic: { type: 'string', description: 'Optional topic or search words.', maxLength: 120 },
          language: { type: 'string', description: 'Optional: "en" (default) or "hi".', maxLength: 2 },
          count: { type: 'integer', description: 'Optional number of headlines (default 10).', minimum: 1, maximum: 20 },
        },
        additionalProperties: false,
      },
      normalizeInput: dropNulls,
      validateInput: (value): value is NewsInput => newsInputError(value) === undefined,
      inputError: newsInputError,
      validateOutput: (value): value is Record<string, unknown> => isRecord(value) && typeof value.status === 'string',
      async run(input, signal) {
        const language = input.language ?? 'en';
        const locale = language === 'hi' ? 'hl=hi&gl=IN&ceid=IN:hi' : 'hl=en-IN&gl=IN&ceid=IN:en';
        const topic = input.topic?.trim();
        const url = topic
          ? `https://news.google.com/rss/search?q=${encodeURIComponent(topic)}&${locale}`
          : `https://news.google.com/rss?${locale}`;
        if (!await approve('fetch', url, 'news.google.com', signal)) return { status: 'rejected', url };
        const items = parseFeed(await fetchRaw(url, signal), input.count ?? 10);
        return { status: 'fetched', source: 'Google News', ...(topic ? { topic } : {}), fetchedAt: new Date().toISOString(), headlines: items };
      },
    };
    registry.register(newsTool);
  }

  const searchHost = web.searchHost;
  if (searchHost === undefined && !fetchRaw) return;
  const builtIn = searchHost === undefined;
  const webSearch: Tool<SearchInput, Record<string, unknown>> = {
    id: 'web_search',
    effect: 'network',
    description: builtIn
      ? 'Search the web (after the user approves): returns titles, URLs, and snippets from Wikipedia (facts, people, places, topics) and Google News (current events). Then use fetch_url to read the most relevant pages before answering, and cite the URLs you used.'
      : 'Search the web (after the user approves) and return result titles, URLs, and snippets, like a search engine. Use it for anything you do not know or that may have changed: docs, versions, prices, how-tos, people, places, news. Then use fetch_url to read the 1–3 most relevant pages before answering, and cite the URLs you used.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Search words.', maxLength: 400 } },
      required: ['query'],
      additionalProperties: false,
    },
    normalizeInput: dropNulls,
    validateInput: (value): value is SearchInput => searchInputError(value) === undefined,
    inputError: searchInputError,
    validateOutput: (value): value is Record<string, unknown> => isRecord(value) && typeof value.status === 'string',
    async run(input, signal) {
      const query = input.query.trim();
      const host = searchHost ?? BUILT_IN_SEARCH_HOSTS;
      if (!await approve('search', query, host, signal)) return { status: 'rejected', query };
      if (builtIn && fetchRaw) {
        return { status: 'searched', query, results: (await builtInSearch(query, fetchRaw, signal)).slice(0, 10) };
      }
      try {
        return { status: 'searched', query, results: (await web.search(query, signal)).slice(0, 10) };
      } catch (error) {
        // The search engine may be unreachable or ask for a bot check; facts and news
        // still come from Wikipedia and Google News, with their own approval.
        if (!fetchRaw || !(error instanceof ToolFailure)) throw error;
        if (!await approve('search', query, BUILT_IN_SEARCH_HOSTS, signal)) throw error;
        const results = await builtInSearch(query, fetchRaw, signal);
        return {
          status: 'searched',
          query,
          results: results.slice(0, 10),
          note: `${host} was unavailable (${error.message}) so these results come from ${BUILT_IN_SEARCH_HOSTS}.`,
        };
      }
    },
  };
  registry.register(webSearch);
}
