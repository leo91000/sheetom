/** A base dimension in Typed OM's numeric type system. */
export type CSSNumericBaseType = "length" | "angle" | "time" | "frequency" | "resolution" | "flex" | "percent";

const baseTypes: readonly CSSNumericBaseType[] = ["length", "angle", "time", "frequency", "resolution", "flex", "percent"];
type PercentHint = Exclude<CSSNumericBaseType, "percent">;

/** The dimensional exponents and percentage hint of a Typed OM numeric value. */
export type CSSNumericType = Partial<Record<CSSNumericBaseType, number>> & { percentHint?: Exclude<CSSNumericBaseType, "percent"> };

type Unit = { kind: CSSNumericBaseType | undefined; canonical: string; scale: number };
const units = new Map<string, Unit>();

function registerUnit(kind: CSSNumericBaseType | undefined, unit: string, canonical = unit, scale = 1): void {
  units.set(unit, { kind, canonical, scale });
}

registerUnit(undefined, "number");
registerUnit("percent", "percent");
registerUnit("length", "px");
registerUnit("length", "cm", "px", 96 / 2.54);
registerUnit("length", "mm", "px", 96 / 25.4);
registerUnit("length", "q", "px", 96 / 101.6);
registerUnit("length", "in", "px", 96);
registerUnit("length", "pc", "px", 16);
registerUnit("length", "pt", "px", 96 / 72);
for (const unit of ["cap", "ch", "em", "ex", "ic", "lh", "rcap", "rch", "rem", "rex", "ric", "rlh",
  "cqb", "cqh", "cqi", "cqmax", "cqmin", "cqw"]) {
  registerUnit("length", unit);
}
for (const prefix of ["", "s", "l", "d"]) {
  for (const unit of ["vb", "vh", "vi", "vmax", "vmin", "vw"]) {
    registerUnit("length", prefix + unit);
  }
}
registerUnit("angle", "deg");
registerUnit("angle", "rad", "deg", 180 / Math.PI);
registerUnit("angle", "grad", "deg", 0.9);
registerUnit("angle", "turn", "deg", 360);
registerUnit("time", "s");
registerUnit("time", "ms", "s", 0.001);
registerUnit("frequency", "hz");
registerUnit("frequency", "khz", "hz", 1000);
registerUnit("resolution", "dppx");
registerUnit("resolution", "x", "dppx");
registerUnit("resolution", "dpi", "dppx", 1 / 96);
registerUnit("resolution", "dpcm", "dppx", 2.54 / 96);
registerUnit("flex", "fr");

export function normalizeUnit(input: string): string {
  const name = `${input}`.toLowerCase();
  const normalized = name === "%" ? "percent" : name;
  if (!units.has(normalized)) throw new TypeError(`Invalid CSS numeric unit ${name}`);
  return normalized;
}

export function unitDefinition(unit: string): Unit {
  return units.get(unit)!;
}

export function typeOfUnit(unit: string): CSSNumericType {
  const { kind } = unitDefinition(unit);
  return kind === undefined ? {} : { [kind]: 1 };
}

function withHint(type: CSSNumericType, hint: PercentHint): CSSNumericType {
  const { percent, ...other } = type;
  if (percent !== undefined) other[hint] = (other[hint] ?? 0) + percent;
  other.percentHint = hint;
  return other;
}

function matchingExponents(a: CSSNumericType, b: CSSNumericType): boolean {
  return baseTypes.every(base => (a[base] ?? 0) === (b[base] ?? 0));
}

function combineExponents(a: CSSNumericType, b: CSSNumericType, product: boolean): CSSNumericType {
  const entries: CSSNumericType = {};
  for (const base of baseTypes) {
    const left = a[base];
    const right = b[base];
    if (left === undefined && right === undefined) continue;
    entries[base] = product ? (left ?? 0) + (right ?? 0) : (left ?? right)!;
  }
  if (a.percentHint !== undefined) entries.percentHint = a.percentHint;
  return entries;
}

export function combineTypes(a: CSSNumericType, b: CSSNumericType, product: boolean): CSSNumericType {
  if (a.percentHint && b.percentHint && a.percentHint !== b.percentHint) {
    throw new TypeError("CSS numeric percentage hints are incompatible");
  }
  const hint = a.percentHint ?? b.percentHint;
  if (hint) {
    a = withHint(a, hint);
    b = withHint(b, hint);
  }
  if (product || matchingExponents(a, b)) return combineExponents(a, b, product);
  if (!hint && (a.percent || b.percent)) {
    for (const base of baseTypes) {
      if (base === "percent") continue;
      const left = withHint(a, base);
      const right = withHint(b, base);
      if (matchingExponents(left, right)) return combineExponents(left, right, false);
    }
  }
  throw new TypeError("CSS numeric dimensions are incompatible");
}

export function invertType(type: CSSNumericType): CSSNumericType {
  const inverted = { ...type };
  for (const base of baseTypes) {
    const exponent = type[base];
    if (exponent !== undefined) inverted[base] = -exponent;
  }
  return inverted;
}
