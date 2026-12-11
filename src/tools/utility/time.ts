/** Time zones by city and describing a moment in a zone. */

// ── Time ───────────────────────────────────────────────────────────────────

/** Common places people name instead of an IANA time zone. */
const CITY_ZONES: Readonly<Record<string, string>> = {
  india: 'Asia/Kolkata', ist: 'Asia/Kolkata', delhi: 'Asia/Kolkata', 'new delhi': 'Asia/Kolkata', mumbai: 'Asia/Kolkata',
  bangalore: 'Asia/Kolkata', bengaluru: 'Asia/Kolkata', kolkata: 'Asia/Kolkata', chennai: 'Asia/Kolkata', hyderabad: 'Asia/Kolkata',
  pune: 'Asia/Kolkata', patna: 'Asia/Kolkata', utc: 'UTC', gmt: 'UTC',
  london: 'Europe/London', uk: 'Europe/London', paris: 'Europe/Paris', berlin: 'Europe/Berlin', germany: 'Europe/Berlin',
  amsterdam: 'Europe/Amsterdam', madrid: 'Europe/Madrid', rome: 'Europe/Rome', moscow: 'Europe/Moscow', istanbul: 'Europe/Istanbul',
  dubai: 'Asia/Dubai', uae: 'Asia/Dubai', riyadh: 'Asia/Riyadh', karachi: 'Asia/Karachi', pakistan: 'Asia/Karachi',
  dhaka: 'Asia/Dhaka', bangladesh: 'Asia/Dhaka', kathmandu: 'Asia/Kathmandu', nepal: 'Asia/Kathmandu', colombo: 'Asia/Colombo',
  singapore: 'Asia/Singapore', bangkok: 'Asia/Bangkok', jakarta: 'Asia/Jakarta', 'hong kong': 'Asia/Hong_Kong',
  shanghai: 'Asia/Shanghai', beijing: 'Asia/Shanghai', china: 'Asia/Shanghai', tokyo: 'Asia/Tokyo', japan: 'Asia/Tokyo',
  seoul: 'Asia/Seoul', korea: 'Asia/Seoul', sydney: 'Australia/Sydney', melbourne: 'Australia/Melbourne', auckland: 'Pacific/Auckland',
  'new york': 'America/New_York', nyc: 'America/New_York', boston: 'America/New_York', toronto: 'America/Toronto',
  chicago: 'America/Chicago', texas: 'America/Chicago', dallas: 'America/Chicago', denver: 'America/Denver',
  'los angeles': 'America/Los_Angeles', la: 'America/Los_Angeles', 'san francisco': 'America/Los_Angeles',
  seattle: 'America/Los_Angeles', california: 'America/Los_Angeles', vancouver: 'America/Vancouver',
  'mexico city': 'America/Mexico_City', 'sao paulo': 'America/Sao_Paulo', brazil: 'America/Sao_Paulo',
  'buenos aires': 'America/Argentina/Buenos_Aires', johannesburg: 'Africa/Johannesburg', nairobi: 'Africa/Nairobi',
  cairo: 'Africa/Cairo', lagos: 'Africa/Lagos',
};

export function resolveTimeZone(name: string): string | undefined {
  const key = name.trim().toLowerCase();
  const zone = CITY_ZONES[key] ?? name.trim();
  try {
    // Validate only: ICU may report an older alias (Asia/Calcutta for Asia/Kolkata).
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return CITY_ZONES[key] ?? (Intl.supportedValuesOf('timeZone').find(item => item.toLowerCase() === key) ?? zone);
  } catch {
    return undefined;
  }
}

export function describeTime(at: Date, timeZone?: string): Record<string, string> {
  const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const part = (options: Intl.DateTimeFormatOptions): string => new Intl.DateTimeFormat('en-GB', { timeZone: zone, ...options }).format(at);
  const offset = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' })
    .formatToParts(at).find(item => item.type === 'timeZoneName')?.value ?? '';
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  return {
    timeZone: zone,
    utcOffset: offset.replace('GMT', 'UTC') || 'UTC',
    date: ymd,
    weekday: part({ weekday: 'long' }),
    time: part({ hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase(),
    time24: part({ hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }),
    readable: part({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  };
}
