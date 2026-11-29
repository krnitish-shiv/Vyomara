/** Public API of the web tools (fetch_url, web_search, news_headlines) and the built-in search. */
export { type WebClientPort, type WebPage, type WebSearchResult } from './ports.ts';
export { isPrivateHost, registerWebTools } from './register.ts';
export { BUILT_IN_SEARCH_HOSTS, builtInSearch, encyclopediaQuery } from './search.ts';
