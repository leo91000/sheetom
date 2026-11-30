import { assertInternalConstructor } from "../webidl-construction.js";
import { CSSKeywordValue } from "./keyword-value.js";
import { CSSNumericValue, CSSUnitValue, type CSSNumberish, numericFactories as CSS } from "./numeric-value.js";
import { serializeTypedNumber } from "./serialize-number.js";
import { CSSStyleValue, registerStyleValue } from "./style-value.js";

type Coordinate = "length" | "length-percentage" | "angle" | "number";
type TransformState = { is2D: boolean; fixedDimension: boolean; serialize: () => string; matrix: () => CSSMatrix };

function numeric(value: CSSNumericValue, expected: Coordinate): CSSNumericValue {
  const type = CSSNumericValue.prototype.type.call(value);
  const dimensions = Object.entries(type).filter(([name, exponent]) => name !== "percentHint" && exponent !== 0);
  const allowed = expected === "number" ? dimensions.length === 0 && !type.percentHint
    : expected === "length-percentage" ? dimensions.length === 1 && (type.length === 1 || type.percent === 1)
      : dimensions.length === 1 && type[expected] === 1 && !type.percentHint;
  if (!allowed) throw new TypeError(`Expected a CSS ${expected}`);
  return value;
}

function number(value: CSSNumberish): CSSNumericValue {
  return numeric(typeof value === "object" && value !== null ? value : CSS.number(value), "number");
}

type MatrixEntry = `m${1 | 2 | 3 | 4}${1 | 2 | 3 | 4}`;

/** The matrix fields used by Typed OM, including on runtimes without Geometry Interfaces. */
export type CSSMatrix = Record<`m${1 | 2 | 3 | 4}${1 | 2 | 3 | 4}` | "a" | "b" | "c" | "d" | "e" | "f", number> & {
  readonly is2D: boolean;
  readonly isIdentity: boolean;
  toFloat64Array(): Float64Array;
};

const matrixEntries = Array.from({ length: 16 }, (_, i) => `m${Math.floor(i / 4) + 1}${i % 4 + 1}` as MatrixEntry);
const matrixAliases = { a: 0, b: 1, c: 4, d: 5, e: 12, f: 13 } as const;
const affineIndices = Object.values(matrixAliases);

function identityMatrix(): number[] {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function makeMatrix(values: number[], is2D: boolean): CSSMatrix {
  if (typeof globalThis.DOMMatrix === "function") {
    return new globalThis.DOMMatrix(is2D ? affineIndices.map(index => values[index]!) : values);
  }
  const identity = identityMatrix();
  const matrix = {
    get is2D() {
      return is2D && values.every((entry, i) => affineIndices.includes(i as typeof affineIndices[number]) || entry === identity[i]);
    },
    get isIdentity() { return values.every((entry, i) => entry === identity[i]); },
    toFloat64Array() { return new Float64Array(values); },
  } as CSSMatrix;
  function accessor(index: number): PropertyDescriptor {
    return { get: () => values[index], set: (value: number) => { values[index] = +value; }, enumerable: true };
  }
  matrixEntries.forEach((name, index) => Object.defineProperty(matrix, name, accessor(index)));
  for (const [name, index] of Object.entries(matrixAliases)) Object.defineProperty(matrix, name, accessor(index));
  return matrix;
}

function affineMatrix(values: readonly number[]): CSSMatrix {
  const matrix = identityMatrix();
  affineIndices.forEach((index, i) => { matrix[index] = values[i]!; });
  return makeMatrix(matrix, true);
}

function product(a: readonly number[], b: readonly number[]): number[] {
  return matrixEntries.map((_, index) => {
    const row = index % 4;
    const column = Math.floor(index / 4) * 4;
    return a[row]! * b[column]! + a[row + 4]! * b[column + 1]!
      + a[row + 8]! * b[column + 2]! + a[row + 12]! * b[column + 3]!;
  });
}

const states = new WeakMap<CSSTransformComponent, TransformState>();
function state(component: CSSTransformComponent): TransformState {
  const result = states.get(component);
  if (!result) throw new TypeError("Illegal CSSTransformComponent receiver");
  return result;
}

/** Base class for a typed CSS transform function. */
export class CSSTransformComponent {
  protected constructor(is2D: boolean, serialize: () => string, matrix: () => CSSMatrix, fixedDimension = false) {
    if (new.target === CSSTransformComponent) assertInternalConstructor("CSSTransformComponent");
    states.set(this, { is2D, fixedDimension, serialize, matrix });
  }

  get is2D(): boolean { return state(this).is2D; }
  set is2D(value: boolean) {
    const transform = state(this);
    if (!transform.fixedDimension) transform.is2D = Boolean(value);
  }
  toString(): string { return state(this).serialize(); }
  toMatrix(): CSSMatrix { return state(this).matrix(); }
}

export class CSSTranslate extends CSSTransformComponent {
  #x: CSSNumericValue;
  #y: CSSNumericValue;
  #z: CSSNumericValue;

  constructor(x: CSSNumericValue, y: CSSNumericValue, z?: CSSNumericValue) {
    super(z === undefined, () => this.is2D ? `translate(${this.x}, ${this.y})` :
      `translate3d(${this.x}, ${this.y}, ${this.z})`, () => {
      const values = identityMatrix();
      values[12] = this.x.to("px").value;
      values[13] = this.y.to("px").value;
      if (!this.is2D) values[14] = this.z.to("px").value;
      return makeMatrix(values, this.is2D);
    });
    this.#x = numeric(x, "length-percentage");
    this.#y = numeric(y, "length-percentage");
    this.#z = numeric(z ?? CSS.px(0), "length");
  }
  get x(): CSSNumericValue { return this.#x; }
  set x(value: CSSNumericValue) { this.#x = numeric(value, "length-percentage"); }
  get y(): CSSNumericValue { return this.#y; }
  set y(value: CSSNumericValue) { this.#y = numeric(value, "length-percentage"); }
  get z(): CSSNumericValue { return this.#z; }
  set z(value: CSSNumericValue) { this.#z = numeric(value, "length"); }
}

export class CSSScale extends CSSTransformComponent {
  #x: CSSNumericValue;
  #y: CSSNumericValue;
  #z: CSSNumericValue;

  constructor(x: CSSNumberish, y: CSSNumberish, z?: CSSNumberish) {
    super(z === undefined, () => this.is2D ? `scale(${this.x}, ${this.y})` :
      `scale3d(${this.x}, ${this.y}, ${this.z})`, () => {
      const values = identityMatrix();
      values[0] = this.x.to("number").value;
      values[5] = this.y.to("number").value;
      if (!this.is2D) values[10] = this.z.to("number").value;
      return makeMatrix(values, this.is2D);
    });
    this.#x = number(x);
    this.#y = number(y);
    this.#z = number(z ?? 1);
  }
  get x(): CSSNumericValue { return this.#x; }
  set x(value: CSSNumberish) { this.#x = number(value); }
  get y(): CSSNumericValue { return this.#y; }
  set y(value: CSSNumberish) { this.#y = number(value); }
  get z(): CSSNumericValue { return this.#z; }
  set z(value: CSSNumberish) { this.#z = number(value); }
}

function rotationMatrix(x: number, y: number, z: number, angle: number, is2D: boolean): CSSMatrix {
  const norm = Math.hypot(x, y, z);
  if (norm === 0) return makeMatrix(identityMatrix(), is2D);
  x /= norm;
  y /= norm;
  z /= norm;
  const sine = Math.sin(angle);
  const cosine = Math.cos(angle);
  const cross = 1 - cosine;
  return makeMatrix([
    x * x * cross + cosine, y * x * cross + z * sine, z * x * cross - y * sine, 0,
    x * y * cross - z * sine, y * y * cross + cosine, z * y * cross + x * sine, 0,
    x * z * cross + y * sine, y * z * cross - x * sine, z * z * cross + cosine, 0,
    0, 0, 0, 1,
  ], is2D);
}

export class CSSRotate extends CSSTransformComponent {
  #x: CSSNumericValue;
  #y: CSSNumericValue;
  #z: CSSNumericValue;
  #angle: CSSNumericValue;

  constructor(angle: CSSNumericValue);
  constructor(x: CSSNumberish, y: CSSNumberish, z: CSSNumberish, angle: CSSNumericValue);
  constructor(x: CSSNumberish, y?: CSSNumberish, z?: CSSNumberish, angle?: CSSNumericValue) {
    const is2D = arguments.length === 1;
    super(is2D, () => this.is2D ? `rotate(${this.angle})` :
      `rotate3d(${this.x}, ${this.y}, ${this.z}, ${this.angle})`, () => {
      const radians = this.angle.to("rad").value;
      return this.is2D ? rotationMatrix(0, 0, 1, radians, true) : rotationMatrix(
        this.x.to("number").value, this.y.to("number").value, this.z.to("number").value, radians, false);
    });
    if (!is2D && arguments.length < 4) throw new TypeError("CSSRotate expects an angle or three axes and an angle");
    this.#x = number(is2D ? 0 : x);
    this.#y = number(is2D ? 0 : y!);
    this.#z = number(is2D ? 1 : z!);
    this.#angle = numeric(is2D ? x as CSSNumericValue : angle!, "angle");
  }
  get x(): CSSNumericValue { return this.#x; }
  set x(value: CSSNumberish) { this.#x = number(value); }
  get y(): CSSNumericValue { return this.#y; }
  set y(value: CSSNumberish) { this.#y = number(value); }
  get z(): CSSNumericValue { return this.#z; }
  set z(value: CSSNumberish) { this.#z = number(value); }
  get angle(): CSSNumericValue { return this.#angle; }
  set angle(value: CSSNumericValue) { this.#angle = numeric(value, "angle"); }
}

function skewMatrix(x: CSSNumericValue, y: CSSNumericValue): CSSMatrix {
  return affineMatrix([1, Math.tan(y.to("rad").value), Math.tan(x.to("rad").value), 1, 0, 0]);
}

export class CSSSkew extends CSSTransformComponent {
  #ax: CSSNumericValue;
  #ay: CSSNumericValue;

  constructor(ax: CSSNumericValue, ay: CSSNumericValue) {
    super(true, () => this.ay.to("deg").value === 0 ? `skew(${this.ax})` : `skew(${this.ax}, ${this.ay})`,
      () => skewMatrix(this.ax, this.ay), true);
    this.#ax = numeric(ax, "angle");
    this.#ay = numeric(ay, "angle");
  }
  get ax(): CSSNumericValue { return this.#ax; }
  set ax(value: CSSNumericValue) { this.#ax = numeric(value, "angle"); }
  get ay(): CSSNumericValue { return this.#ay; }
  set ay(value: CSSNumericValue) { this.#ay = numeric(value, "angle"); }
}

export class CSSSkewX extends CSSTransformComponent {
  #ax: CSSNumericValue;
  constructor(ax: CSSNumericValue) {
    super(true, () => `skewX(${this.ax})`, () => skewMatrix(this.ax, CSS.deg(0)), true);
    this.#ax = numeric(ax, "angle");
  }
  get ax(): CSSNumericValue { return this.#ax; }
  set ax(value: CSSNumericValue) { this.#ax = numeric(value, "angle"); }
}

export class CSSSkewY extends CSSTransformComponent {
  #ay: CSSNumericValue;
  constructor(ay: CSSNumericValue) {
    super(true, () => `skewY(${this.ay})`, () => skewMatrix(CSS.deg(0), this.ay), true);
    this.#ay = numeric(ay, "angle");
  }
  get ay(): CSSNumericValue { return this.#ay; }
  set ay(value: CSSNumericValue) { this.#ay = numeric(value, "angle"); }
}

function perspectiveValue(value: string | CSSKeywordValue | CSSNumericValue): CSSKeywordValue | CSSNumericValue {
  if (typeof value === "string") value = new CSSKeywordValue(value);
  if (value instanceof CSSKeywordValue) {
    if (value.value.toLowerCase() !== "none") throw new TypeError("Expected a CSS length or none");
    return value;
  }
  return numeric(value, "length");
}

export class CSSPerspective extends CSSTransformComponent {
  #length: CSSNumericValue | CSSKeywordValue;
  constructor(length: string | CSSKeywordValue | CSSNumericValue) {
    super(false, () => {
      const length = this.length;
      const css = length instanceof CSSUnitValue && length.value < 0 ? `calc(${length})` : String(length);
      return `perspective(${css})`;
    }, () => {
      const values = identityMatrix();
      if (this.length instanceof CSSNumericValue) values[11] = -1 / Math.max(1, this.length.to("px").value);
      return makeMatrix(values, this.length instanceof CSSKeywordValue);
    }, true);
    this.#length = perspectiveValue(length);
  }
  get length(): CSSNumericValue | CSSKeywordValue { return this.#length; }
  set length(value: string | CSSKeywordValue | CSSNumericValue) { this.#length = perspectiveValue(value); }
}

function matrixValues(value: CSSMatrix): number[] {
  if (typeof value !== "object" || value === null || typeof value.toFloat64Array !== "function") {
    throw new TypeError("Expected a DOM matrix");
  }
  return matrixEntries.map(name => value[name]);
}

export class CSSMatrixComponent extends CSSTransformComponent {
  #matrix: CSSMatrix;
  constructor(matrix: CSSMatrix, options: { is2D?: boolean } = {}) {
    const values = matrixValues(matrix);
    super(options.is2D === undefined ? matrix.is2D : Boolean(options.is2D), () => {
      const values = matrixValues(this.matrix);
      const output = this.is2D ? affineIndices.map(index => values[index]!) : values;
      return `${this.is2D ? "matrix" : "matrix3d"}(${output.map(serializeTypedNumber).join(", ")})`;
    }, () => makeMatrix(matrixValues(this.matrix), this.is2D));
    this.#matrix = makeMatrix(values, matrix.is2D);
  }
  get matrix(): CSSMatrix { return this.#matrix; }
  set matrix(value: CSSMatrix) { this.#matrix = makeMatrix(matrixValues(value), value.is2D); }
}

const transformLists = new WeakMap<CSSTransformValue, CSSTransformComponent[]>();
const indexPattern = /^(0|[1-9]\d*)$/u;
function transformList(value: CSSTransformValue): CSSTransformComponent[] {
  const list = transformLists.get(value);
  if (!list) throw new TypeError("Illegal CSSTransformValue receiver");
  return list;
}

export class CSSTransformValue extends CSSStyleValue implements Iterable<CSSTransformComponent> {
  [index: number]: CSSTransformComponent | undefined;

  constructor(transforms: Iterable<CSSTransformComponent>) {
    super();
    const components = Array.from(transforms, value => { state(value); return value; });
    if (components.length === 0) throw new TypeError("A CSS transform list cannot be empty");
    const instance = new Proxy(this, {
      get(target, key, receiver) {
        if (typeof key === "string" && indexPattern.test(key)) return components[Number(key)];
        return Reflect.get(target, key, receiver);
      },
      set(target, key, value, receiver) {
        if (typeof key !== "string" || !indexPattern.test(key)) return Reflect.set(target, key, value, receiver);
        const index = Number(key);
        if (index > components.length) throw new RangeError("CSS transform list index is beyond the end");
        state(value);
        components[index] = value;
        return true;
      },
    });
    transformLists.set(instance, components);
    registerStyleValue(instance, () => components.join(" "));
    return instance;
  }

  get length(): number { return transformList(this).length; }
  get is2D(): boolean { return transformList(this).every(component => component.is2D); }
  entries(): ArrayIterator<[number, CSSTransformComponent]> { return transformList(this).entries(); }
  keys(): ArrayIterator<number> { return transformList(this).keys(); }
  values(): ArrayIterator<CSSTransformComponent> { return transformList(this).values(); }
  [Symbol.iterator](): ArrayIterator<CSSTransformComponent> { return this.values(); }
  forEach(callback: (value: CSSTransformComponent, index: number, list: CSSTransformValue) => void, thisArg?: unknown): void {
    if (typeof callback !== "function") throw new TypeError("Expected a callback");
    for (const [index, value] of this.entries()) Reflect.apply(callback, thisArg, [value, index, this]);
  }
  toMatrix(): CSSMatrix {
    let values = identityMatrix();
    for (const component of this) values = product(values, matrixValues(component.toMatrix()));
    return makeMatrix(values, this.is2D);
  }
}

for (const Constructor of [CSSTransformComponent, CSSTransformValue, CSSTranslate, CSSScale, CSSRotate,
  CSSSkew, CSSSkewX, CSSSkewY, CSSPerspective, CSSMatrixComponent]) {
  const prototype = Constructor.prototype;
  for (const key of Object.keys(Object.getOwnPropertyDescriptors(prototype))) {
    if (key !== "constructor") Object.defineProperty(prototype, key, { enumerable: true });
  }
  Object.defineProperty(prototype, Symbol.toStringTag, { value: Constructor.name, configurable: true });
}

export function reifyTransform(name: string, args: readonly string[]): CSSTransformComponent {
  if (name === "perspective" && args[0]?.toLowerCase() === "none") return new CSSPerspective("none");
  const values = args.map(arg => CSSNumericValue.parse(arg));
  const [first, second, third, fourth] = values;
  const length = (value: CSSNumericValue) => value.type().length === undefined && value.equals(0) ? CSS.px(0) : value;
  const angle = (value: CSSNumericValue) => value.type().angle === undefined && value.equals(0) ? CSS.deg(0) : value;
  switch (name) {
    case "translate": return new CSSTranslate(length(first!), second ? length(second) : CSS.px(0));
    case "translatex": return new CSSTranslate(length(first!), CSS.px(0));
    case "translatey": return new CSSTranslate(CSS.px(0), length(first!));
    case "translatez": return new CSSTranslate(CSS.px(0), CSS.px(0), length(first!));
    case "translate3d": return new CSSTranslate(length(first!), length(second!), length(third!));
    case "scale": return new CSSScale(first!, second ?? first!);
    case "scalex": return new CSSScale(first!, 1);
    case "scaley": return new CSSScale(1, first!);
    case "scalez": return new CSSScale(1, 1, first!);
    case "scale3d": return new CSSScale(first!, second!, third!);
    case "rotate": return new CSSRotate(angle(first!));
    case "rotatex": return new CSSRotate(1, 0, 0, angle(first!));
    case "rotatey": return new CSSRotate(0, 1, 0, angle(first!));
    case "rotatez": return new CSSRotate(0, 0, 1, angle(first!));
    case "rotate3d": return new CSSRotate(first!, second!, third!, angle(fourth!));
    case "skew": return new CSSSkew(angle(first!), second ? angle(second) : CSS.deg(0));
    case "skewx": return new CSSSkewX(angle(first!));
    case "skewy": return new CSSSkewY(angle(first!));
    case "perspective": return new CSSPerspective(length(first!));
    case "matrix": return new CSSMatrixComponent(affineMatrix(values.map(value => value.to("number").value)));
    case "matrix3d": return new CSSMatrixComponent(makeMatrix(values.map(value => value.to("number").value), false));
    default: throw new TypeError(`Unknown CSS transform ${name}`);
  }
}
