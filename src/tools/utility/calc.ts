/** A safe arithmetic expression evaluator (no eval). */
import { ToolFailure } from '../contracts.ts';

// ── Calculator ─────────────────────────────────────────────────────────────

const FUNCTIONS: Readonly<Record<string, (...values: number[]) => number>> = {
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2, exp: Math.exp,
  sin: value => Math.sin(value * Math.PI / 180), cos: value => Math.cos(value * Math.PI / 180), tan: value => Math.tan(value * Math.PI / 180),
  min: Math.min, max: Math.max, pow: Math.pow,
};
const CONSTANTS: Readonly<Record<string, number>> = { pi: Math.PI, e: Math.E };

/**
 * Evaluates arithmetic without eval: + - * / ^, "mod", parentheses, postfix
 * % (percent) and ! (factorial), functions (degrees for trig), pi and e, and
 * phrases like "15% of 2400". Thousands separators are allowed.
 */
export function evaluateExpression(source: string): number {
  const prepared = source
    .toLowerCase()
    .replace(/×/gu, '*')
    .replace(/(?<=[\d)]\s*)x(?=\s*[\d(.])/gu, '*')
    .replace(/÷/gu, '/')
    .replace(/(\d),(?=\d{2,3}\b)/gu, '$1')
    .replace(/(\d+(?:\.\d+)?)\s*%\s*of\b/gu, '($1/100)*');
  const tokens = prepared.match(/\d+(?:\.\d+)?(?:e[+-]?\d+)?|\.\d+|[a-z_][a-z0-9_]*|\*\*|[-+*/^%!(),]/gu) ?? [];
  if (tokens.join('').replace(/\s/gu, '') !== prepared.replace(/\s/gu, '')) {
    throw new ToolFailure('The expression has characters a calculator cannot read. Use numbers, + - * / ^, %, parentheses, and functions like sqrt().', 'unsupported-operation');
  }
  let index = 0;
  const peek = (): string | undefined => tokens[index];
  const take = (expected?: string): string => {
    const token = tokens[index];
    if (token === undefined || (expected !== undefined && token !== expected)) {
      throw new ToolFailure(`The expression is incomplete near "${token ?? 'the end'}".`, 'unsupported-operation');
    }
    index += 1;
    return token;
  };
  const expression = (): number => {
    let value = term();
    while (peek() === '+' || peek() === '-') value = take() === '+' ? value + term() : value - term();
    return value;
  };
  const term = (): number => {
    let value = power();
    while (peek() === '*' || peek() === '/' || peek() === 'mod') {
      const operator = take();
      const right = power();
      value = operator === '*' ? value * right : operator === '/' ? value / right : value % right;
    }
    return value;
  };
  const power = (): number => {
    const base = unary();
    if (peek() === '^' || peek() === '**') {
      take();
      return base ** power();
    }
    return base;
  };
  const unary = (): number => {
    if (peek() === '-') { take(); return -unary(); }
    if (peek() === '+') { take(); return unary(); }
    return postfix();
  };
  const postfix = (): number => {
    let value = primary();
    while (peek() === '%' || peek() === '!') {
      if (take() === '%') value /= 100;
      else {
        if (!Number.isInteger(value) || value < 0 || value > 170) throw new ToolFailure('Factorial needs a whole number from 0 to 170.', 'unsupported-operation');
        let product = 1;
        for (let factor = 2; factor <= value; factor += 1) product *= factor;
        value = product;
      }
    }
    return value;
  };
  const primary = (): number => {
    const token = take();
    if (token === '(') {
      const value = expression();
      take(')');
      return value;
    }
    if (/^(?:\d|\.)/u.test(token)) return Number(token);
    if (Object.hasOwn(CONSTANTS, token)) return CONSTANTS[token] as number;
    const fn = FUNCTIONS[token];
    if (fn) {
      take('(');
      const values = [expression()];
      while (peek() === ',') { take(); values.push(expression()); }
      take(')');
      return fn(...values);
    }
    throw new ToolFailure(`Unknown name "${token}" in the expression.`, 'unsupported-operation');
  };
  const result = expression();
  if (index < tokens.length) throw new ToolFailure(`Unexpected "${tokens[index]}" in the expression.`, 'unsupported-operation');
  if (!Number.isFinite(result)) throw new ToolFailure('The result is not a finite number (for example, division by zero).', 'unsupported-operation');
  return result;
}

export function tidy(value: number): number {
  return Number.parseFloat(value.toPrecision(12));
}
