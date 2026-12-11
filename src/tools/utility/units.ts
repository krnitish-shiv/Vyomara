/** Unit conversion, including temperatures. */
import { ToolFailure } from '../contracts.ts';
import { tidy } from './calc.ts';

// ── Units ──────────────────────────────────────────────────────────────────

interface Unit { readonly kind: string; readonly factor: number; readonly name: string }

const UNIT_TABLE: readonly [kind: string, factor: number, name: string, aliases: string][] = [
  ['length', 1, 'm', 'm meter meters metre metres'],
  ['length', 1_000, 'km', 'km kilometer kilometers kilometre kilometres'],
  ['length', 0.01, 'cm', 'cm centimeter centimeters centimetre centimetres'],
  ['length', 0.001, 'mm', 'mm millimeter millimeters millimetre millimetres'],
  ['length', 1_609.344, 'mi', 'mi mile miles'],
  ['length', 0.9144, 'yd', 'yd yard yards'],
  ['length', 0.3048, 'ft', 'ft foot feet'],
  ['length', 0.0254, 'in', 'in inch inches'],
  ['length', 1_852, 'nmi', 'nmi nautical_mile nautical_miles'],
  ['mass', 1, 'kg', 'kg kilogram kilograms kilo kilos'],
  ['mass', 0.001, 'g', 'g gram grams gm'],
  ['mass', 0.000_001, 'mg', 'mg milligram milligrams'],
  ['mass', 1_000, 't', 't tonne tonnes ton tons metric_ton'],
  ['mass', 100, 'quintal', 'quintal quintals'],
  ['mass', 0.453_592_37, 'lb', 'lb lbs pound pounds'],
  ['mass', 0.028_349_523_125, 'oz', 'oz ounce ounces'],
  ['mass', 6.350_293_18, 'st', 'st stone stones'],
  ['volume', 1, 'L', 'l liter liters litre litres'],
  ['volume', 0.001, 'mL', 'ml milliliter milliliters millilitre millilitres'],
  ['volume', 1_000, 'm³', 'm3 cubic_meter cubic_meters'],
  ['volume', 3.785_411_784, 'gal', 'gal gallon gallons us_gallon'],
  ['volume', 0.236_588_236_5, 'cup', 'cup cups'],
  ['volume', 0.029_573_529_6, 'fl oz', 'floz fl_oz fluid_ounce fluid_ounces'],
  ['area', 1, 'm²', 'm2 sqm sq_m square_meter square_meters'],
  ['area', 1_000_000, 'km²', 'km2 sqkm sq_km square_kilometer square_kilometers'],
  ['area', 0.092_903_04, 'ft²', 'ft2 sqft sq_ft square_foot square_feet'],
  ['area', 4_046.856_422_4, 'acre', 'acre acres'],
  ['area', 10_000, 'ha', 'ha hectare hectares'],
  ['speed', 1, 'm/s', 'm/s mps meters_per_second'],
  ['speed', 1_000 / 3_600, 'km/h', 'km/h kmh kmph kph'],
  ['speed', 1_609.344 / 3_600, 'mph', 'mph miles_per_hour'],
  ['speed', 1_852 / 3_600, 'kn', 'kn knot knots'],
  ['data', 1, 'B', 'b byte bytes'],
  ['data', 1e3, 'KB', 'kb kilobyte kilobytes'],
  ['data', 1e6, 'MB', 'mb megabyte megabytes'],
  ['data', 1e9, 'GB', 'gb gigabyte gigabytes'],
  ['data', 1e12, 'TB', 'tb terabyte terabytes'],
  ['data', 1_024, 'KiB', 'kib'],
  ['data', 1_048_576, 'MiB', 'mib'],
  ['data', 1_073_741_824, 'GiB', 'gib'],
  ['time', 1, 's', 's sec secs second seconds'],
  ['time', 0.001, 'ms', 'ms millisecond milliseconds'],
  ['time', 60, 'min', 'min mins minute minutes'],
  ['time', 3_600, 'h', 'h hr hrs hour hours'],
  ['time', 86_400, 'day', 'd day days'],
  ['time', 604_800, 'week', 'wk week weeks'],
  ['time', 31_557_600, 'year', 'yr year years'],
];
const UNITS = new Map<string, Unit>();
for (const [kind, factor, name, aliases] of UNIT_TABLE) {
  for (const alias of aliases.split(' ')) UNITS.set(alias, { kind, factor, name });
}
const TEMPERATURES: Readonly<Record<string, string>> = {
  c: 'C', celsius: 'C', centigrade: 'C', '°c': 'C', f: 'F', fahrenheit: 'F', '°f': 'F', k: 'K', kelvin: 'K',
};

export function convertUnits(value: number, from: string, to: string): { value: number; from: string; to: string } {
  const key = (unit: string): string => unit.trim().toLowerCase().replace(/\s+/gu, '_').replace(/^square_/u, 'square_').replace(/²/gu, '2').replace(/³/gu, '3');
  const fromTemp = TEMPERATURES[key(from)];
  const toTemp = TEMPERATURES[key(to)];
  if (fromTemp && toTemp) {
    const celsius = fromTemp === 'C' ? value : fromTemp === 'F' ? (value - 32) * 5 / 9 : value - 273.15;
    const result = toTemp === 'C' ? celsius : toTemp === 'F' ? celsius * 9 / 5 + 32 : celsius + 273.15;
    return { value: tidy(result), from: `°${fromTemp}`.replace('°K', 'K'), to: `°${toTemp}`.replace('°K', 'K') };
  }
  const source = UNITS.get(key(from));
  const target = UNITS.get(key(to));
  if (!source || !target) {
    throw new ToolFailure(`Unknown unit "${!source ? from : to}". Supported: length, mass, volume, area, speed, data size, time, and temperature (C, F, K).`, 'unsupported-operation');
  }
  if (source.kind !== target.kind) {
    throw new ToolFailure(`Cannot convert ${source.kind} (${source.name}) to ${target.kind} (${target.name}).`, 'unsupported-operation');
  }
  return { value: tidy(value * source.factor / target.factor), from: source.name, to: target.name };
}
