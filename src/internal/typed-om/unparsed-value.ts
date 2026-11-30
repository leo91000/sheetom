import { toUsvString } from "./usv-string.js";
import { engineBinding } from "../default-engine-binding.js";
import { CSSStyleValue, registerStyleValue } from "./style-value.js";

/** An authored var() reference and its optional token fallback. */
export class CSSVariableReferenceValue {
  #variable: string;
  readonly #fallback: CSSUnparsedValue | null;

  constructor(variable: string, fallback: CSSUnparsedValue | null = null) {
    if (arguments.length === 0) throw new TypeError("CSSVariableReferenceValue requires a variable");
    this.#variable = variableName(variable);
    if (fallback !== null && !unparsedLists.has(fallback)) throw new TypeError("Expected a CSSUnparsedValue fallback");
    this.#fallback = fallback;
  }

  get variable(): string { return this.#variable; }
  set variable(name: string) { this.#variable = variableName(name); }
  get fallback(): CSSUnparsedValue | null { return this.#fallback; }
}

function variableName(name: string): string {
  const value = toUsvString(name);
  if (!value.startsWith("--")) throw new TypeError("Expected a CSS custom property name");
  return value;
}

export type CSSUnparsedSegment = string | CSSVariableReferenceValue;

const unparsedLists = new WeakMap<CSSUnparsedValue, CSSUnparsedSegment[]>();
const utf8 = new TextEncoder();
const serializedLists = new WeakSet<CSSUnparsedValue>();
const indexPattern = /^(0|[1-9]\d*)$/u;

function normalizeSegment(segment: CSSUnparsedSegment): CSSUnparsedSegment {
  return segment instanceof CSSVariableReferenceValue ? segment : toUsvString(segment);
}

function segmentsOf(value: CSSUnparsedValue): CSSUnparsedSegment[] {
  const segments = unparsedLists.get(value);
  if (!segments) throw new TypeError("Illegal CSSUnparsedValue receiver");
  return segments;
}

function indexedSegment(property: string | symbol): number | undefined {
  if (typeof property !== "string" || !indexPattern.test(property)) return undefined;
  const index = Number(property);
  return index < 2 ** 32 - 1 ? index : undefined;
}

/** An indexed token sequence with explicit CSS variable references. */
export class CSSUnparsedValue extends CSSStyleValue implements Iterable<CSSUnparsedSegment> {
  [index: number]: CSSUnparsedSegment | undefined;

  constructor(members: Iterable<CSSUnparsedSegment>) {
    super();
    if (typeof members !== "object" || members === null || typeof members[Symbol.iterator] !== "function") {
      throw new TypeError("Expected a sequence of CSS token segments");
    }
    const segments = Array.from(members, normalizeSegment);
    const instance = new Proxy(this, {
      get(target, key, receiver) {
        const index = indexedSegment(key);
        return index === undefined ? Reflect.get(target, key, receiver) : segments[index];
      },
      set(target, key, value, receiver) {
        const index = indexedSegment(key);
        if (index === undefined) return Reflect.set(target, key, value, receiver);
        if (index > segments.length) throw new RangeError("CSSUnparsedValue index is beyond the end");
        segments[index] = normalizeSegment(value);
        return true;
      },
      has(target, key) {
        const index = indexedSegment(key);
        return index === undefined ? Reflect.has(target, key) : index < segments.length;
      },
      ownKeys(target) {
        return [...segments.keys()].map(String).concat(Reflect.ownKeys(target) as string[]);
      },
      getOwnPropertyDescriptor(target, key) {
        const index = indexedSegment(key);
        if (index === undefined) return Reflect.getOwnPropertyDescriptor(target, key);
        if (index < segments.length) return { value: segments[index], enumerable: true, writable: true, configurable: true };
        return undefined;
      },
      deleteProperty(target, key) {
        const index = indexedSegment(key);
        return index === undefined ? Reflect.deleteProperty(target, key) : index >= segments.length;
      },
      defineProperty(target, key, descriptor) {
        const index = indexedSegment(key);
        if (index === undefined) return Reflect.defineProperty(target, key, descriptor);
        if (!("value" in descriptor) || descriptor.configurable === false || descriptor.writable === false) return false;
        if (index > segments.length) throw new RangeError("CSSUnparsedValue index is beyond the end");
        segments[index] = normalizeSegment(descriptor.value);
        return true;
      },
      preventExtensions() { return false; },
    });
    unparsedLists.set(instance, segments);
    registerStyleValue(instance, () => serializeUnparsed(instance));
    return instance;
  }

  get length(): number { return segmentsOf(this).length; }
  entries(): ArrayIterator<[number, CSSUnparsedSegment]> { return segmentsOf(this).entries(); }
  keys(): ArrayIterator<number> { return segmentsOf(this).keys(); }
  values(): ArrayIterator<CSSUnparsedSegment> { return segmentsOf(this).values(); }
  [Symbol.iterator](): ArrayIterator<CSSUnparsedSegment> { return this.values(); }
  forEach(callback: (value: CSSUnparsedSegment, index: number, list: CSSUnparsedValue) => void, thisArg?: unknown): void {
    if (typeof callback !== "function") throw new TypeError("Expected a callback");
    for (const [index, segment] of this.entries()) Reflect.apply(callback, thisArg, [segment, index, this]);
  }
}

for (const Constructor of [CSSUnparsedValue, CSSVariableReferenceValue]) {
  const prototype = Constructor.prototype;
  for (const key of Object.keys(Object.getOwnPropertyDescriptors(prototype))) {
    if (key !== "constructor") Object.defineProperty(prototype, key, { enumerable: true });
  }
  Object.defineProperty(prototype, Symbol.toStringTag, { value: Constructor.name, configurable: true });
}

function serializeUnparsed(value: CSSUnparsedValue): string {
  if (serializedLists.has(value)) throw new TypeError("Cyclic CSS variable fallback");
  serializedLists.add(value);
  try {
    const fragments = segmentsOf(value).map(segment => {
      if (typeof segment === "string") return segment;
      const name = engineBinding.serializeIdentifierValue(segment.variable);
      const fallback = segment.fallback;
      return `var(${name}${fallback === null ? "" : `,${serializeUnparsed(fallback)}`})`;
    });
    return engineBinding.serializeTypedFragments(fragments.map(fragment =>
      `${utf8.encode(fragment).byteLength}:${fragment}`).join(""));
  } finally {
    serializedLists.delete(value);
  }
}
