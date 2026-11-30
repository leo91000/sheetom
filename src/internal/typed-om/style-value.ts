import { assertInternalConstructor } from "../webidl-construction.js";

/** Base class for a typed authored CSS value. */
export class CSSStyleValue {
  protected constructor() {
    if (new.target === CSSStyleValue) assertInternalConstructor("CSSStyleValue");
  }

  /** Parse the first typed authored value for the given property. */
  static parse(property: string, cssText: string): CSSStyleValue {
    if (arguments.length < 2) throw new TypeError("CSSStyleValue.parse requires a property and CSS text");
    return parseTypedStyleValues(property, cssText)[0]!;
  }

  /** Parse the typed authored values for the given property. */
  static parseAll(property: string, cssText: string): CSSStyleValue[] {
    if (arguments.length < 2) throw new TypeError("CSSStyleValue.parseAll requires a property and CSS text");
    return parseTypedStyleValues(property, cssText);
  }

  /** Serialize the CSS representation of this value. */
  toString(): string {
    return serializeStyleValue(this);
  }
}
Object.defineProperty(CSSStyleValue.prototype, "toString", { enumerable: true });
Object.defineProperty(CSSStyleValue.prototype, Symbol.toStringTag, {
  value: "CSSStyleValue",
  configurable: true,
});

let parseTypedStyleValues: (name: string, cssText: string) => CSSStyleValue[];

export function setStyleValueParser(parse: typeof parseTypedStyleValues): void {
  parseTypedStyleValues = parse;
}

const serializers = new WeakMap<CSSStyleValue, () => string>();

export function registerStyleValue(value: CSSStyleValue, serialize: () => string): void {
  serializers.set(value, serialize);
}

export function serializeStyleValue(value: CSSStyleValue): string {
  const serialize = serializers.get(value);
  if (!serialize) throw new TypeError("Illegal CSSStyleValue receiver");
  return serialize();
}

export function isStyleValue(value: unknown): value is CSSStyleValue {
  return serializers.has(value as CSSStyleValue);
}
