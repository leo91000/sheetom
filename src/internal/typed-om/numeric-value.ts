import { toUsvString } from "./usv-string.js";
import { assertInternalConstructor, constructInternally } from "../webidl-construction.js";
import { CSSStyleValue, registerStyleValue, serializeStyleValue } from "./style-value.js";
import { parseNumericSyntax, type NumericSyntax } from "./numeric-syntax.js";
import { serializeTypedNumber } from "./serialize-number.js";
import { combineTypes, invertType, normalizeUnit, typeOfUnit, unitDefinition, type CSSNumericType } from "./numeric-type.js";

export type CSSNumberish = number | CSSNumericValue;
/** The operator represented by a typed CSS calculation. */
export type CSSMathOperator = "sum" | "product" | "negate" | "invert" | "min" | "max" | "clamp";
type UnitEntry = Map<string, number>;
type Term = { coefficient: number; units: UnitEntry };

function finiteNumber(value: number): number {
  const number = +value;
  if (!Number.isFinite(number)) throw new TypeError("Expected a finite number");
  return number;
}

function numberish(value: CSSNumberish): CSSNumericValue {
  return typeof value === "object" && value !== null
    ? requireNumeric(value)
    : new CSSUnitValue(value as number, "number");
}

function requireNumeric(value: CSSNumericValue): CSSNumericValue {
  if (!types.has(value)) throw new TypeError("Expected a CSSNumericValue");
  return value;
}

function brand(prototype: object, name: string): void {
  for (const key of Object.keys(Object.getOwnPropertyDescriptors(prototype))) {
    if (key !== "constructor") Object.defineProperty(prototype, key, { enumerable: true });
  }
  Object.defineProperty(prototype, Symbol.toStringTag, { value: name, configurable: true });
}

const types = new WeakMap<CSSNumericValue, CSSNumericType>();
const unitValues = new WeakMap<CSSUnitValue, number>();
const expressions = new WeakMap<CSSMathValue, { operator: CSSMathOperator; args: readonly CSSNumericValue[] }>();

/** A stylesheet-independent numeric CSS value. */
export class CSSNumericValue extends CSSStyleValue {
  protected constructor() {
    super();
    if (new.target === CSSNumericValue) assertInternalConstructor("CSSNumericValue");
  }

  /** Parse context-independent CSS numeric syntax. */
  static override parse(cssText: string): CSSNumericValue {
    if (arguments.length === 0) throw new TypeError("CSSNumericValue.parse requires CSS text");
    const source = toUsvString(cssText);
    const syntax = parseNumericSyntax(source);
    try {
      return reifyNumeric(syntax);
    } catch (error) {
      if (error instanceof TypeError || error instanceof RangeError) {
        throw new SyntaxError("Invalid CSS numeric expression");
      }
      throw error;
    }
  }

  add(...values: CSSNumberish[]): CSSNumericValue {
    return operate("sum", this, values.map(numberish));
  }

  sub(...values: CSSNumberish[]): CSSNumericValue {
    return operate("sum", this, values.map(value => negate(numberish(value))));
  }

  mul(...values: CSSNumberish[]): CSSNumericValue {
    return operate("product", this, values.map(numberish));
  }

  div(...values: CSSNumberish[]): CSSNumericValue {
    return operate("product", this, values.map(value => invert(numberish(value))));
  }

  min(...values: CSSNumberish[]): CSSNumericValue {
    return operate("min", this, values.map(numberish));
  }

  max(...values: CSSNumberish[]): CSSNumericValue {
    return operate("max", this, values.map(numberish));
  }

  equals(...values: CSSNumberish[]): boolean {
    requireNumeric(this);
    return values.map(numberish).every(value => equalValues(this, value));
  }

  to(unit: string): CSSUnitValue {
    if (arguments.length === 0) throw new TypeError("Expected a CSS numeric unit");
    const target = normalizeUnit(unit);
    if (this instanceof CSSUnitValue && this.unit === target) return rawUnitValue(this.value, target);
    const terms = sumValue(requireNumeric(this));
    const first = terms[0];
    if (!first || terms.length !== 1) throw new TypeError("Expected a single convertible term");
    return toUnit(first, target);
  }

  toSum(...units: string[]): CSSMathSum {
    const targets = units.map(normalizeUnit);
    let terms = sumValue(requireNumeric(this));
    if (targets.length === 0) {
      const unitValues = terms.map(termToUnit);
      unitValues.sort((a, b) => (a.unit < b.unit ? -1 : Number(a.unit > b.unit)));
      return new CSSMathSum(...unitValues);
    }
    const values: CSSUnitValue[] = [];
    for (const unit of targets) {
      const { canonical, scale } = unitDefinition(unit);
      let sum = 0;
      terms = terms.filter(term => {
        if (unit !== "number" ? term.units.size !== 1 || term.units.get(canonical) !== 1 : term.units.size !== 0) {
          return true;
        }
        sum += term.coefficient / scale;
        return false;
      });
      values.push(rawUnitValue(sum, unit));
    }
    if (terms.length !== 0) throw new TypeError("CSS numeric terms could not be converted");
    return new CSSMathSum(...values);
  }

  type(): CSSNumericType {
    return { ...types.get(requireNumeric(this)) };
  }
}
brand(CSSNumericValue.prototype, "CSSNumericValue");

/** A numeric value and its authored CSS unit. */
export class CSSUnitValue extends CSSNumericValue {
  readonly #unit: string;

  constructor(value: number, unit: string) {
    super();
    if (arguments.length < 2) throw new TypeError("CSSUnitValue requires a value and unit");
    unitValues.set(this, finiteNumber(value));
    this.#unit = normalizeUnit(unit);
    types.set(this, typeOfUnit(this.#unit));
    registerStyleValue(this, () => serializeUnit(this));
  }

  get value(): number {
    if (!unitValues.has(this)) throw new TypeError("Illegal CSSUnitValue receiver");
    return unitValues.get(this)!;
  }

  set value(value: number) {
    if (!unitValues.has(this)) throw new TypeError("Illegal CSSUnitValue receiver");
    unitValues.set(this, finiteNumber(value));
  }

  get unit(): string {
    return this.#unit;
  }
}
brand(CSSUnitValue.prototype, "CSSUnitValue");

function rawUnitValue(value: number, unit: string): CSSUnitValue {
  const scalar = new CSSUnitValue(0, unit);
  unitValues.set(scalar, value);
  return scalar;
}

function serializeUnit(value: CSSUnitValue): string {
  const suffix = value.unit === "number" ? "" : value.unit === "percent" ? "%" : value.unit;
  const text = serializeTypedNumber(value.value);
  if (Number.isFinite(value.value)) return text + suffix;
  return suffix ? `${text} * 1${suffix}` : text;
}

/** A read-only indexed list of operands in a typed calculation. */
export class CSSNumericArray implements Iterable<CSSNumericValue> {
  readonly [index: number]: CSSNumericValue | undefined;
  readonly #values: readonly CSSNumericValue[];

  private constructor(values: readonly CSSNumericValue[]) {
    assertInternalConstructor("CSSNumericArray");
    this.#values = values;
    for (const [index, value] of values.entries()) {
      Object.defineProperty(this, index, { value, enumerable: true });
    }
  }

  get length(): number { return this.#values.length; }
  entries(): ArrayIterator<[number, CSSNumericValue]> { return this.#values.entries(); }
  keys(): ArrayIterator<number> { return this.#values.keys(); }
  values(): ArrayIterator<CSSNumericValue> { return this.#values.values(); }
  [Symbol.iterator](): ArrayIterator<CSSNumericValue> { return this.values(); }
  forEach(callback: (value: CSSNumericValue, index: number, list: CSSNumericArray) => void, thisArg?: unknown): void {
    if (typeof callback !== "function") throw new TypeError("Expected a callback");
    this.#values.forEach((value, index) => Reflect.apply(callback, thisArg, [value, index, this]));
  }
}
brand(CSSNumericArray.prototype, "CSSNumericArray");

/** Base class for a typed calculation. */
export class CSSMathValue extends CSSNumericValue {
  protected constructor(operator: CSSMathOperator, args: readonly CSSNumericValue[]) {
    super();
    if (new.target === CSSMathValue) assertInternalConstructor("CSSMathValue");
    if (args.length === 0) throw new SyntaxError("A CSS calculation must have an operand");
    const firstType = args[0]!.type();
    let type = operator === "invert" ? invertType(firstType) : firstType;
    for (const arg of args.slice(1)) type = combineTypes(type, arg.type(), operator === "product");
    types.set(this, type);
    expressions.set(this, { operator, args });
    registerStyleValue(this, () => serializeMath(this, false));
  }

  get operator(): CSSMathOperator {
    return expressions.get(this)!.operator;
  }
}
brand(CSSMathValue.prototype, "CSSMathValue");

const numericArrays = new WeakMap<CSSMathValue, CSSNumericArray>();

function operandsOf(value: CSSMathValue): CSSNumericArray {
  const args = expressions.get(value)?.args;
  if (!args) throw new TypeError("Illegal CSSMathValue receiver");
  let array = numericArrays.get(value);
  if (!array) {
    array = constructInternally(() => Reflect.construct(CSSNumericArray, [args]) as CSSNumericArray);
    numericArrays.set(value, array);
  }
  return array;
}

export class CSSMathSum extends CSSMathValue {
  constructor(...values: CSSNumberish[]) { super("sum", values.map(numberish)); }
  get values(): CSSNumericArray { return operandsOf(this); }
}
export class CSSMathProduct extends CSSMathValue {
  constructor(...values: CSSNumberish[]) { super("product", values.map(numberish)); }
  get values(): CSSNumericArray { return operandsOf(this); }
}
export class CSSMathMin extends CSSMathValue {
  constructor(...values: CSSNumberish[]) { super("min", values.map(numberish)); }
  get values(): CSSNumericArray { return operandsOf(this); }
}
export class CSSMathMax extends CSSMathValue {
  constructor(...values: CSSNumberish[]) { super("max", values.map(numberish)); }
  get values(): CSSNumericArray { return operandsOf(this); }
}

export class CSSMathNegate extends CSSMathValue {
  constructor(value: CSSNumberish) {
    if (arguments.length === 0) throw new TypeError("CSSMathNegate requires an operand");
    super("negate", [numberish(value)]);
  }
  get value(): CSSNumericValue { return expressions.get(this)!.args[0]!; }
}

export class CSSMathInvert extends CSSMathValue {
  constructor(value: CSSNumberish) {
    if (arguments.length === 0) throw new TypeError("CSSMathInvert requires an operand");
    super("invert", [numberish(value)]);
  }
  get value(): CSSNumericValue { return expressions.get(this)!.args[0]!; }
}

export class CSSMathClamp extends CSSMathValue {
  constructor(lower: CSSNumberish, value: CSSNumberish, upper: CSSNumberish) {
    if (arguments.length < 3) throw new TypeError("CSSMathClamp requires three operands");
    super("clamp", [numberish(lower), numberish(value), numberish(upper)]);
  }
  get lower(): CSSNumericValue { return expressions.get(this)!.args[0]!; }
  get value(): CSSNumericValue { return expressions.get(this)!.args[1]!; }
  get upper(): CSSNumericValue { return expressions.get(this)!.args[2]!; }
}
for (const constructor of [CSSMathSum, CSSMathProduct, CSSMathMin, CSSMathMax, CSSMathNegate, CSSMathInvert, CSSMathClamp]) {
  brand(constructor.prototype, constructor.name);
}

function reifyNumeric(syntax: NumericSyntax): CSSNumericValue {
  if (syntax.kind === "unit") return new CSSUnitValue(syntax.value, syntax.unit);
  if (syntax.kind === "constant") {
    const constants = { pi: Math.PI, e: Math.E, infinity: Infinity, "-infinity": -Infinity, nan: NaN };
    return rawUnitValue(constants[syntax.name], "number");
  }
  const args = syntax.operands.map(reifyNumeric);
  const first = args[0]!;
  switch (syntax.operator) {
    case "calc": return first instanceof CSSMathValue ? first : new CSSMathSum(first);
    case "sum": return first.add(...args.slice(1));
    case "subtract": return negate(first);
    case "multiply": return first.mul(...args.slice(1));
    case "divide":
      return first instanceof CSSUnitValue && first.unit === "number"
        ? rawUnitValue(1 / first.value, "number") : invert(first);
    case "min": return first.min(...args.slice(1));
    case "max": return first.max(...args.slice(1));
    case "clamp": {
      const center = args[1]!;
      const upper = args[2]!;
      if (first instanceof CSSUnitValue && center instanceof CSSUnitValue && upper instanceof CSSUnitValue
        && first.unit === center.unit && first.unit === upper.unit) {
        return rawUnitValue(Math.max(first.value, Math.min(center.value, upper.value)), first.unit);
      }
      return new CSSMathClamp(first, center, upper);
    }
  }
}

function negate(value: CSSNumericValue): CSSNumericValue {
  if (value instanceof CSSUnitValue) return rawUnitValue(-value.value, value.unit);
  if (value instanceof CSSMathNegate) return value.value;
  return new CSSMathNegate(value);
}

function invert(value: CSSNumericValue): CSSNumericValue {
  if (value instanceof CSSMathInvert) return value.value;
  if (value instanceof CSSUnitValue && value.unit === "number") {
    if (value.value === 0) throw new RangeError("Cannot divide by zero");
    return new CSSUnitValue(1 / value.value, "number");
  }
  return new CSSMathInvert(value);
}

function operate(operator: "sum" | "product" | "min" | "max", left: CSSNumericValue, right: CSSNumericValue[]): CSSNumericValue {
  const expression = expressions.get(requireNumeric(left) as CSSMathValue);
  const args = [...(expression?.operator === operator ? expression.args : [left]), ...right];
  const first = args[0];
  if (operator === "product" && args.every(value => value instanceof CSSUnitValue)) {
    const dimensions = args.filter(value => value.unit !== "number");
    if (dimensions.length <= 1) {
      return rawUnitValue(args.reduce((product, value) => product * value.value, 1), dimensions[0]?.unit ?? "number");
    }
  }
  if (operator !== "product" && first instanceof CSSUnitValue && args.every(value => value instanceof CSSUnitValue && value.unit === first.unit)) {
    const combine = operator === "sum" ? (a: number, b: number) => a + b : operator === "min" ? Math.min : Math.max;
    return rawUnitValue(args.slice(1).reduce((value, arg) => combine(value, (arg as CSSUnitValue).value), first.value), first.unit);
  }
  const Constructor = { sum: CSSMathSum, product: CSSMathProduct, min: CSSMathMin, max: CSSMathMax }[operator];
  return new Constructor(...args);
}

function serializeMath(value: CSSNumericValue, nested: boolean): string {
  const expression = expressions.get(value as CSSMathValue);
  if (!expression) return serializeStyleValue(value);
  const { operator, args } = expression;
  if (operator === "min" || operator === "max" || operator === "clamp") {
    return `${operator}(${args.map(arg => serializeMath(arg, true)).join(", ")})`;
  }
  let css = "";
  for (const [index, arg] of args.entries()) {
    if (operator === "sum" && index > 0 && arg instanceof CSSMathNegate) {
      css += ` - ${serializeMath(arg.value, true)}`;
    } else if (operator === "product" && index > 0 && arg instanceof CSSMathInvert) {
      css += ` / ${serializeMath(arg.value, true)}`;
    } else {
      const prefix = operator === "negate" ? "-" : operator === "invert" ? "1 / " :
        index === 0 ? "" : operator === "sum" ? " + " : " * ";
      css += prefix + serializeMath(arg, true);
    }
  }
  return `${nested ? "" : "calc"}(${css})`;
}

function equalValues(a: CSSNumericValue, b: CSSNumericValue): boolean {
  if (a instanceof CSSUnitValue) {
    return b instanceof CSSUnitValue && a.unit === b.unit && a.value === b.value;
  }
  const left = expressions.get(a as CSSMathValue);
  const right = expressions.get(b as CSSMathValue);
  return left !== undefined && right !== undefined && left.operator === right.operator
    && left.args.length === right.args.length && left.args.every((arg, i) => equalValues(arg, right.args[i]!));
}

function combineUnitPowers(a: UnitEntry, b: UnitEntry): UnitEntry {
  const merged = new Map(a);
  for (const [unit, power] of b) {
    const exponent = (merged.get(unit) ?? 0) + power;
    if (exponent === 0) merged.delete(unit);
    else merged.set(unit, exponent);
  }
  return merged;
}

function termsHaveSameUnits(a: Term, b: Term): boolean {
  return a.units.size === b.units.size && [...a.units].every(([unit, power]) => b.units.get(unit) === power);
}

function sumValue(value: CSSNumericValue): Term[] {
  if (value instanceof CSSUnitValue) {
    const { canonical, scale } = unitDefinition(value.unit);
    return [{ coefficient: value.value * scale, units: canonical === "number" ? new Map() : new Map([[canonical, 1]]) }];
  }
  const { operator, args } = expressions.get(value as CSSMathValue)!;
  const argTerms = args.map(sumValue);
  switch (operator) {
    case "sum": {
      const terms: Term[] = [];
      for (const term of argTerms.flat()) {
        const existing = terms.find(candidate => termsHaveSameUnits(candidate, term));
        if (existing) existing.coefficient += term.coefficient;
        else terms.push(term);
      }
      return terms;
    }
    case "product":
      return argTerms.reduce((left, right) => left.flatMap(a => right.map(b => ({
        coefficient: a.coefficient * b.coefficient,
        units: combineUnitPowers(a.units, b.units),
      }))));
    case "negate":
      return argTerms[0]!.map(term => ({ ...term, coefficient: -term.coefficient }));
    case "invert": {
      if (argTerms[0]!.length !== 1) throw new TypeError("Cannot invert a multi-term CSS sum");
      const [term] = argTerms[0]!;
      return [{ coefficient: 1 / term!.coefficient, units: new Map([...term!.units].map(([unit, power]) => [unit, -power])) }];
    }
    case "min":
    case "max":
    case "clamp": {
      const terms = argTerms.map(terms => terms[0]!);
      const [first, middle, last] = terms;
      if (!first || argTerms.some((terms, index) => terms.length !== 1 || !termsHaveSameUnits(first, terms[index]!))) {
        throw new TypeError("CSS math terms have incompatible units");
      }
      const coefficients = terms.map(term => term.coefficient);
      const reduction = operator === "min" ? Math.min(...coefficients) : operator === "max" ? Math.max(...coefficients)
        : Math.max(first.coefficient, Math.min(middle!.coefficient, last!.coefficient));
      return [{ coefficient: reduction, units: first.units }];
    }
  }
}

function termToUnit(term: Term): CSSUnitValue {
  if (term.units.size === 0) return rawUnitValue(term.coefficient, "number");
  const [unit, exponent] = term.units.entries().next().value!;
  if (term.units.size !== 1 || exponent !== 1) throw new TypeError("Cannot represent compound CSS units as a unit value");
  return rawUnitValue(term.coefficient, unit);
}

function toUnit(term: Term, unit: string): CSSUnitValue {
  const { canonical, scale } = unitDefinition(unit);
  const compatible = unit === "number" ? term.units.size === 0 : term.units.size === 1 && term.units.get(canonical) === 1;
  if (!compatible) throw new TypeError("Cannot convert between these CSS numeric units");
  return rawUnitValue(term.coefficient / scale, unit);
}

/** Construct an authored scalar through the CSS numeric factory namespace. */
function numericFactory(unit: string): (value: number) => CSSUnitValue {
  return { [unit](value: number) { return new CSSUnitValue(value, unit); } }[unit]!;
}

export const numericFactories = {
  Hz: numericFactory("Hz"),
  Q: numericFactory("Q"),
  cap: numericFactory("cap"),
  ch: numericFactory("ch"),
  cm: numericFactory("cm"),
  cqb: numericFactory("cqb"),
  cqh: numericFactory("cqh"),
  cqi: numericFactory("cqi"),
  cqmax: numericFactory("cqmax"),
  cqmin: numericFactory("cqmin"),
  cqw: numericFactory("cqw"),
  deg: numericFactory("deg"),
  dpcm: numericFactory("dpcm"),
  dpi: numericFactory("dpi"),
  dppx: numericFactory("dppx"),
  dvb: numericFactory("dvb"),
  dvh: numericFactory("dvh"),
  dvi: numericFactory("dvi"),
  dvmax: numericFactory("dvmax"),
  dvmin: numericFactory("dvmin"),
  dvw: numericFactory("dvw"),
  em: numericFactory("em"),
  ex: numericFactory("ex"),
  fr: numericFactory("fr"),
  grad: numericFactory("grad"),
  ic: numericFactory("ic"),
  in: numericFactory("in"),
  kHz: numericFactory("kHz"),
  lh: numericFactory("lh"),
  lvb: numericFactory("lvb"),
  lvh: numericFactory("lvh"),
  lvi: numericFactory("lvi"),
  lvmax: numericFactory("lvmax"),
  lvmin: numericFactory("lvmin"),
  lvw: numericFactory("lvw"),
  mm: numericFactory("mm"),
  ms: numericFactory("ms"),
  number: numericFactory("number"),
  pc: numericFactory("pc"),
  percent: numericFactory("percent"),
  pt: numericFactory("pt"),
  px: numericFactory("px"),
  rad: numericFactory("rad"),
  rcap: numericFactory("rcap"),
  rch: numericFactory("rch"),
  rem: numericFactory("rem"),
  rex: numericFactory("rex"),
  ric: numericFactory("ric"),
  rlh: numericFactory("rlh"),
  s: numericFactory("s"),
  svb: numericFactory("svb"),
  svh: numericFactory("svh"),
  svi: numericFactory("svi"),
  svmax: numericFactory("svmax"),
  svmin: numericFactory("svmin"),
  svw: numericFactory("svw"),
  turn: numericFactory("turn"),
  vb: numericFactory("vb"),
  vh: numericFactory("vh"),
  vi: numericFactory("vi"),
  vmax: numericFactory("vmax"),
  vmin: numericFactory("vmin"),
  vw: numericFactory("vw"),
};
