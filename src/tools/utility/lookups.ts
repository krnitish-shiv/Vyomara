/** Public JSON lookups: weather, exchange rates, software versions. */
import { ToolFailure } from '../contracts.ts';
import { tidy } from './calc.ts';
import { isRecord } from './shared.ts';

// ── Weather ────────────────────────────────────────────────────────────────

const WEATHER_CODES: Readonly<Record<number, string>> = {
  0: 'clear sky', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'freezing fog',
  51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 56: 'freezing drizzle', 57: 'heavy freezing drizzle',
  61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'heavy freezing rain',
  71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains', 80: 'light showers', 81: 'showers',
  82: 'violent showers', 85: 'snow showers', 86: 'heavy snow showers', 95: 'thunderstorm',
  96: 'thunderstorm with hail', 99: 'thunderstorm with heavy hail',
};

type FetchRaw = (url: string, signal: AbortSignal) => Promise<string>;

async function getJson(fetchRaw: FetchRaw, url: string, signal: AbortSignal): Promise<unknown> {
  const body = await fetchRaw(url, signal);
  try {
    return JSON.parse(body);
  } catch {
    throw new ToolFailure(`${new URL(url).hostname} did not answer with data.`, 'tool-failed');
  }
}

export async function weather(fetchRaw: FetchRaw, place: string, days: number, signal: AbortSignal): Promise<Record<string, unknown>> {
  const geo = await getJson(fetchRaw, `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1&language=en&format=json`, signal);
  const found = isRecord(geo) && Array.isArray(geo.results) && isRecord(geo.results[0]) ? geo.results[0] : undefined;
  if (!found || typeof found.latitude !== 'number' || typeof found.longitude !== 'number') {
    throw new ToolFailure(`No place called "${place}" was found. Try the city name in English.`, 'not-found');
  }
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${found.latitude}&longitude=${found.longitude}`
    + '&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m'
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset'
    + `&timezone=auto&forecast_days=${days}`;
  const data = await getJson(fetchRaw, url, signal);
  if (!isRecord(data) || !isRecord(data.current) || !isRecord(data.daily)) throw new ToolFailure('The weather service answered without a forecast.', 'tool-failed');
  const current = data.current;
  const daily = data.daily as Record<string, unknown[]>;
  const forecast = (daily.time ?? []).map((day, index) => ({
    date: day,
    weather: WEATHER_CODES[Number(daily.weather_code?.[index])] ?? 'unknown',
    minC: daily.temperature_2m_min?.[index],
    maxC: daily.temperature_2m_max?.[index],
    rainChancePercent: daily.precipitation_probability_max?.[index],
    sunrise: String(daily.sunrise?.[index] ?? '').slice(11),
    sunset: String(daily.sunset?.[index] ?? '').slice(11),
  }));
  return {
    status: 'fetched',
    source: 'Open-Meteo',
    place: [found.name, found.admin1, found.country].filter(part => typeof part === 'string').join(', '),
    localTime: current.time,
    now: {
      weather: WEATHER_CODES[Number(current.weather_code)] ?? 'unknown',
      temperatureC: current.temperature_2m,
      feelsLikeC: current.apparent_temperature,
      humidityPercent: current.relative_humidity_2m,
      precipitationMm: current.precipitation,
      windKmh: current.wind_speed_10m,
    },
    forecast,
  };
}

// ── Exchange rates ─────────────────────────────────────────────────────────

export async function exchange(fetchRaw: FetchRaw, amount: number, from: string, to: string, signal: AbortSignal): Promise<Record<string, unknown>> {
  const data = await getJson(fetchRaw, `https://api.frankfurter.dev/v1/latest?base=${from}&symbols=${to}`, signal).catch((error: unknown) => {
    if (error instanceof ToolFailure && /HTTP 404|HTTP 422/u.test(error.message)) {
      throw new ToolFailure(`Rates for ${from} or ${to} are not available. Supported: major currencies such as INR, USD, EUR, GBP, JPY, AUD, CAD, SGD, CNY (not crypto).`, 'not-found');
    }
    throw error;
  });
  const rate = isRecord(data) && isRecord(data.rates) ? data.rates[to] : undefined;
  if (typeof rate !== 'number') throw new ToolFailure(`No rate from ${from} to ${to} is available.`, 'not-found');
  return {
    status: 'fetched',
    source: 'European Central Bank reference rates (frankfurter.dev)',
    rateDate: isRecord(data) ? data.date : undefined,
    rate: `1 ${from} = ${rate} ${to}`,
    amount: `${amount} ${from}`,
    result: `${tidy(amount * rate)} ${to}`,
    note: 'Reference rates, published once a working day; banks and cards charge a margin on top.',
  };
}

// ── Software versions ──────────────────────────────────────────────────────

export type Ecosystem = 'npm' | 'pypi' | 'github' | 'homebrew';
export const REGISTRY_HOSTS: Readonly<Record<Ecosystem, string>> = {
  npm: 'registry.npmjs.org', pypi: 'pypi.org', github: 'api.github.com', homebrew: 'formulae.brew.sh',
};

export async function softwareVersion(fetchRaw: FetchRaw, name: string, ecosystem: Ecosystem, signal: AbortSignal): Promise<Record<string, unknown>> {
  if (ecosystem === 'github') {
    const repo = name.replace(/^https?:\/\/github\.com\//u, '').replace(/\/$/u, '');
    if (!/^[\w.-]+\/[\w.-]+$/u.test(repo)) throw new ToolFailure('For GitHub, pass the repository as owner/name, e.g. facebook/react-native.', 'unsupported-operation');
    const releases = await getJson(fetchRaw, `https://api.github.com/repos/${repo}/releases?per_page=10`, signal);
    const latest = Array.isArray(releases) ? releases.find(item => isRecord(item) && !item.draft && !item.prerelease) : undefined;
    if (!isRecord(latest)) throw new ToolFailure(`${repo} has no published GitHub releases.`, 'not-found');
    return { status: 'fetched', source: 'GitHub releases', name: repo, version: latest.tag_name, released: String(latest.published_at ?? '').slice(0, 10), url: latest.html_url };
  }
  if (ecosystem === 'pypi') {
    const data = await getJson(fetchRaw, `https://pypi.org/pypi/${encodeURIComponent(name)}/json`, signal);
    const info = isRecord(data) && isRecord(data.info) ? data.info : undefined;
    if (!info) throw new ToolFailure(`PyPI has no package called "${name}".`, 'not-found');
    const files = isRecord(data) && Array.isArray(data.urls) ? data.urls : [];
    const uploaded = files.map(file => (isRecord(file) ? String(file.upload_time ?? '') : '')).sort()[0];
    return { status: 'fetched', source: 'PyPI', name: info.name, version: info.version, ...(uploaded ? { released: uploaded.slice(0, 10) } : {}), url: `https://pypi.org/project/${String(info.name)}/` };
  }
  if (ecosystem === 'homebrew') {
    const data = await getJson(fetchRaw, `https://formulae.brew.sh/api/formula/${encodeURIComponent(name)}.json`, signal);
    const versions = isRecord(data) && isRecord(data.versions) ? data.versions : undefined;
    if (!versions) throw new ToolFailure(`Homebrew has no formula called "${name}".`, 'not-found');
    return { status: 'fetched', source: 'Homebrew', name, version: versions.stable, url: `https://formulae.brew.sh/formula/${name}` };
  }
  // npm: exact package name first ("React Native" → react-native), then the registry's own search.
  const exact = name.trim().toLowerCase().replace(/\s+/gu, '-');
  const search = await getJson(fetchRaw, `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(exact)}&size=5`, signal);
  const packages = isRecord(search) && Array.isArray(search.objects)
    ? search.objects.map(item => (isRecord(item) && isRecord(item.package) ? item.package : undefined)).filter(isRecord)
    : [];
  const chosen = packages.find(item => item.name === exact) ?? packages[0];
  if (!chosen || typeof chosen.name !== 'string') throw new ToolFailure(`npm has no package matching "${name}".`, 'not-found');
  const latest = await getJson(fetchRaw, `https://registry.npmjs.org/${chosen.name.replace('/', '%2F')}/latest`, signal);
  return {
    status: 'fetched',
    source: 'npm registry',
    name: chosen.name,
    version: isRecord(latest) ? latest.version : chosen.version,
    ...(typeof chosen.date === 'string' ? { released: chosen.date.slice(0, 10) } : {}),
    url: `https://www.npmjs.com/package/${chosen.name}`,
    ...(chosen.name !== exact ? { note: `No package is named exactly "${exact}"; this is the closest match.` } : {}),
    ...(packages.length > 1 ? { otherMatches: packages.filter(item => item !== chosen).slice(0, 3).map(item => `${String(item.name)} ${String(item.version)}`) } : {}),
  };
}
