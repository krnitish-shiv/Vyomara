/** The built-in web search: Wikipedia for facts, Google News RSS for current events. */
import { decodeXmlText, parseFeed } from '../../core/text/rss.ts';
import { ToolFailure } from '../contracts.ts';
import type { WebSearchResult } from './ports.ts';

/**
 * Words about recency or question phrasing ("latest", "version", "kya hai")
 * make Wikipedia's full-text search match the wrong articles; the subject
 * alone ("react native") finds its article. News search keeps the full query.
 */
const SEARCH_FILLER = /\b(?:what|which|who|when|where|is|are|was|the|a|an|of|for|in|on|about|tell|me|please|current|currently|latest|newest|new|recent|version|versions|release|released|today|now|available|right|kya|hai|hain|ka|ki|ke|batao|bataiye|abhi|aaj|20\d\d)\b/giu;

export function encyclopediaQuery(query: string): string {
  const subject = query.replace(SEARCH_FILLER, ' ').replace(/[?!.,]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  return subject === '' ? query : subject;
}

/** The approval label for the built-in search, which asks two public sources. */
export const BUILT_IN_SEARCH_HOSTS = 'wikipedia.org + news.google.com';

/**
 * Search without a search engine of our own: Wikipedia's search API for
 * facts and Google News RSS for current events, both public interfaces
 * meant for programs. Results from each are interleaved.
 */
export async function builtInSearch(
  query: string,
  fetchRaw: (url: string, signal: AbortSignal) => Promise<string>,
  signal: AbortSignal,
): Promise<WebSearchResult[]> {
  const wikiUrl = (words: string): string => `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&utf8=1&srlimit=5&srsearch=${encodeURIComponent(words)}`;
  const news = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-IN&gl=IN&ceid=IN:en`;
  const subject = encyclopediaQuery(query);
  let [wikiText, newsText] = await Promise.all([
    fetchRaw(wikiUrl(subject), signal).catch(() => ''),
    fetchRaw(news, signal).catch(() => ''),
  ]);
  // A misspelt leftover word ("availble") can empty the subject search: try the whole query instead.
  if (subject !== query && !/"title"/u.test(wikiText)) wikiText = await fetchRaw(wikiUrl(query), signal).catch(() => wikiText);
  const wikiResults: WebSearchResult[] = [];
  try {
    const payload = JSON.parse(wikiText) as { query?: { search?: { title?: unknown; snippet?: unknown }[] } };
    for (const item of payload.query?.search ?? []) {
      if (typeof item.title !== 'string') continue;
      wikiResults.push({
        title: `${item.title} (Wikipedia)`,
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /gu, '_'))}`,
        snippet: typeof item.snippet === 'string' ? decodeXmlText(item.snippet).slice(0, 300) : '',
      });
    }
  } catch {
    // No Wikipedia results.
  }
  const newsResults: WebSearchResult[] = parseFeed(newsText, 6).map(item => ({
    title: item.source ? `${item.title} (${item.source})` : item.title,
    url: item.url,
    snippet: item.published ? `News, ${item.published.slice(0, 10)}` : 'News',
  }));
  const merged: WebSearchResult[] = [];
  for (let index = 0; index < Math.max(wikiResults.length, newsResults.length); index += 1) {
    const fromWiki = wikiResults[index];
    const fromNews = newsResults[index];
    if (fromWiki) merged.push(fromWiki);
    if (fromNews) merged.push(fromNews);
  }
  if (merged.length === 0 && wikiText === '' && newsText === '') {
    throw new ToolFailure('The search sources could not be reached. Check the internet connection.', 'tool-failed');
  }
  return merged;
}
