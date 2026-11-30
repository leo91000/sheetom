import { toUsvString } from "./usv-string.js";
import { type Component, serializeComponents, significant, splitComponents, tokenizeValue, trimComponents } from "./css-tokens.js";
import { chromiumShorthandLonghands } from "../../chromium-properties.js";
import type { CSSStyleDeclaration } from "../../index.js";
import { engineBinding } from "../default-engine-binding.js";
import { defaultResourceBudget, nativeBudgetArguments } from "../resource-budget.js";
import { assertInternalConstructor, constructInternally } from "../webidl-construction.js";
import { CSSKeywordValue } from "./keyword-value.js";
import { CSSNumericValue, CSSUnitValue } from "./numeric-value.js";
import { CSSStyleValue, isStyleValue, registerStyleValue, serializeStyleValue, setStyleValueParser } from "./style-value.js";
import { CSSTransformValue, reifyTransform } from "./transform-value.js";
import { CSSUnparsedValue, CSSVariableReferenceValue } from "./unparsed-value.js";

type SyntaxValue = {
  css: string;
  identifier: string | null;
  url: boolean;
  functions: { name: string; body: string }[];
  fragments: (string | { name: string; fallback: string | null })[];
};

const cssWideKeywords = new Set(["inherit", "initial", "unset", "revert", "revert-layer", "revert-rule"]);
const declaredLists = new Set([
  "animation-composition", "animation-delay", "animation-direction", "animation-duration",
  "animation-fill-mode", "animation-iteration-count", "animation-name", "animation-play-state",
  "animation-range-start", "animation-range-end", "animation-timeline", "animation-timing-function",
  "background-attachment", "background-blend-mode", "background-clip", "background-image", "background-origin",
  "background-position-x", "background-position-y", "background-repeat", "background-size",
  "mask-clip", "mask-composite", "mask-image", "mask-mode", "mask-origin", "mask-position-x", "mask-position-y",
  "mask-repeat", "mask-size", "transition-behavior", "transition-delay", "transition-duration",
  "transition-property", "transition-timing-function", "will-change",
]);

function inspectValue(css: string, list: boolean): SyntaxValue[] {
  const components = tokenizeValue(css);
  return (list ? splitComponents(components) : [components]).map(group => {
    const meaningful = trimComponents(group);
    const tokens = meaningful.filter(significant);
    const first = tokens[0]?.token;
    const identifier = tokens.length === 1 && first?.[0] === "identifier" ? first[2]! : null;
    const url = tokens.length === 1 && (first?.[0] === "url" || first?.[0] === "function" && first[2]?.toLowerCase() === "url");
    const functions = tokens.every(({ token }) => token[0] === "function")
      ? tokens.map(component => ({ name: component.token[2]!, body: serializeComponents(component.contents!) }))
      : [];
    return { css: serializeComponents(meaningful), identifier, url, functions, fragments: substitutionFragments(meaningful) };
  });
}

function substitutionFragments(components: readonly Component[]): SyntaxValue["fragments"] {
  const fragments: SyntaxValue["fragments"] = [];
  let text = "";
  const stack: (Component | string)[] = [...components].reverse();
  while (stack.length) {
    const component = stack.pop()!;
    if (typeof component === "string") {
      text += component;
      continue;
    }
    const [kind, raw, name] = component.token;
    const contents = component.contents;
    if (kind === "function" && name?.toLowerCase() === "var" && contents) {
      const first = contents.find(significant)?.token;
      if (first?.[0] === "identifier" && first[2]?.startsWith("--")) {
        if (text) fragments.push(text);
        text = "";
        const comma = contents.findIndex(component => component.token[0] === "comma");
        fragments.push({ name: first[2], fallback: comma === -1 ? null : serializeComponents(contents.slice(comma + 1)) });
        continue;
      }
    }
    text += raw;
    if (contents) {
      if (component.closing) stack.push(component.closing);
      for (let i = contents.length - 1; i >= 0; i -= 1) stack.push(contents[i]!);
    }
  }
  if (fragments.length > 0 && text !== "") fragments.push(text);
  return fragments;
}

function checkedProperty(name: string): string {
  const sourceName = toUsvString(name);
  const property = sourceName.startsWith("--") ? sourceName : sourceName.replace(/[A-Z]/gu, letter => letter.toLowerCase());
  if (property === "--" || !engineBinding.supportsCss(property, "initial")) throw new TypeError(`Invalid CSS property ${property}`);
  return property;
}

function asUnparsed(css: string, syntax: SyntaxValue): CSSUnparsedValue {
  if (!syntax.fragments.length) return new CSSUnparsedValue(css === "" ? [] : [css]);
  return new CSSUnparsedValue(syntax.fragments.map(fragment => {
    if (typeof fragment === "string") return fragment;
    const fallback = fragment.fallback === null ? null : asUnparsed(fragment.fallback, inspectValue(fragment.fallback, false)[0]!);
    return new CSSVariableReferenceValue(fragment.name, fallback);
  }));
}

function directValue(css: string): CSSStyleValue {
  const value = constructInternally(() => Reflect.construct(CSSStyleValue, []) as CSSStyleValue);
  registerStyleValue(value, () => css);
  return value;
}

/** An authored CSS image value. */
export class CSSImageValue extends CSSStyleValue {
  private constructor() {
    super();
    assertInternalConstructor("CSSImageValue");
  }
}
Object.defineProperty(CSSImageValue.prototype, Symbol.toStringTag, { value: "CSSImageValue", configurable: true });

function imageValue(css: string): CSSImageValue {
  const value = constructInternally(() => Reflect.construct(CSSImageValue, []) as CSSImageValue);
  registerStyleValue(value, () => css);
  return value;
}

function reifyValue(property: string, syntax: SyntaxValue): CSSStyleValue {
  const { css, identifier, url, fragments } = syntax;
  if (property.startsWith("--") || fragments.length > 0) return asUnparsed(css, syntax);
  if (identifier !== null && cssWideKeywords.has(identifier.toLowerCase())) return new CSSKeywordValue(identifier.toLowerCase());
  if (Object.hasOwn(chromiumShorthandLonghands, property)) return directValue(css);
  if (url) return imageValue(css);
  if (property === "transform" && syntax.functions.length > 0) {
    try {
      return new CSSTransformValue(syntax.functions.map(({ name, body }) => reifyTransform(
        name.toLowerCase(), inspectValue(body, true).map(argument => argument.css))));
    } catch (error) {
      if (!(error instanceof SyntaxError) && !(error instanceof TypeError)) throw error;
    }
  }
  if (identifier !== null) {
    const isColor = property === "color" || property.endsWith("-color") || property === "fill" || property === "stroke";
    if (!isColor || ["currentcolor", "none"].includes(identifier.toLowerCase())) return new CSSKeywordValue(identifier);
    return directValue(css);
  }
  try {
    return CSSNumericValue.parse(css);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return directValue(css);
  }
}

function typedValues(property: string, css: string, original?: string): CSSStyleValue[] {
  const list = declaredLists.has(property);
  const stored = inspectValue(css, list);
  const originalParts = original === undefined ? null : inspectValue(original, list);
  const values = stored.map((syntax, i) => {
    const authored = originalParts?.[i];
    if (authored && authored.css === syntax.css) return reifyValue(property, syntax);
    if (authored) {
      const candidate = reifyValue(property, authored);
      if (candidate instanceof CSSNumericValue || candidate instanceof CSSUnparsedValue || candidate instanceof CSSTransformValue) return candidate;
    }
    return reifyValue(property, syntax);
  });
  // When a list includes an unsupported CSS value type, it is reified as one
  // base CSSStyleValue rather than a lossy mix of typed and opaque items.
  return list && values.length > 1 && values.some(value => Object.getPrototypeOf(value) === CSSStyleValue.prototype)
    ? [directValue(css)]
    : values;
}

export function parseTypedStyleValues(name: string, cssText: string): CSSStyleValue[] {
  const property = checkedProperty(name);
  const source = toUsvString(cssText);
  const declaration = engineBinding.createDeclarationState("style", ...nativeBudgetArguments(defaultResourceBudget));
  if (declaration.setProperty(property, source, "") !== "applied") throw new TypeError(`Invalid value for ${property}`);
  const css = declaration.getPropertyValue(property);
  const reified = typedValues(property, css, source);
  if (reified.length === 1 && Object.getPrototypeOf(reified[0]) === CSSStyleValue.prototype) {
    return [directValue(source.trim())];
  }
  return reified;
}

setStyleValueParser(parseTypedStyleValues);

type AuthoredSource = (property: string) => string | null;

type DeclarationSource = Pick<CSSStyleDeclaration, "length" | "item" | "getPropertyValue" | "setProperty" | "removeProperty" | "cssText">;
const declarations = new WeakMap<StylePropertyMapReadOnly, DeclarationSource>();
const authoredSources = new WeakMap<StylePropertyMapReadOnly, AuthoredSource>();

function declarationOf(map: StylePropertyMapReadOnly): DeclarationSource {
  const declaration = declarations.get(map);
  if (!declaration) throw new TypeError("Illegal StylePropertyMap receiver");
  return declaration;
}

/** A live typed view of a rule's authored declarations. */
export class StylePropertyMapReadOnly implements Iterable<[string, CSSStyleValue[]]> {
  /** @internal */
  protected constructor(declaration: DeclarationSource) {
    assertInternalConstructor("StylePropertyMapReadOnly");
    declarations.set(this, declaration);
  }

  get size(): number { return declarationOf(this).length; }

  get(property: string): CSSStyleValue | undefined {
    if (arguments.length === 0) throw new TypeError("StylePropertyMap.get requires a property");
    return this.getAll(property)[0];
  }

  getAll(property: string): CSSStyleValue[] {
    if (arguments.length === 0) throw new TypeError("StylePropertyMap.getAll requires a property");
    const name = checkedProperty(property);
    const declaration = declarationOf(this);
    const value = declaration.getPropertyValue(name);
    return value === "" ? [] : typedValues(name, value, authoredSources.get(this)?.(name) ?? undefined);
  }

  has(property: string): boolean {
    if (arguments.length === 0) throw new TypeError("StylePropertyMap.has requires a property");
    return this.getAll(property).length !== 0;
  }

  *entries(): IterableIterator<[string, CSSStyleValue[]]> {
    const declaration = declarationOf(this);
    for (let i = 0; i < declaration.length; i += 1) {
      const property = declaration.item(i);
      yield [property, this.getAll(property)];
    }
  }

  *keys(): IterableIterator<string> {
    for (const [name] of this.entries()) yield name;
  }

  *values(): IterableIterator<CSSStyleValue[]> {
    for (const [, values] of this.entries()) yield values;
  }

  [Symbol.iterator](): IterableIterator<[string, CSSStyleValue[]]> { return this.entries(); }

  forEach(callback: (values: CSSStyleValue[], key: string, map: StylePropertyMapReadOnly) => void, thisArg?: unknown): void {
    if (typeof callback !== "function") throw new TypeError("Expected a callback");
    for (const [key, values] of this.entries()) Reflect.apply(callback, thisArg, [values, key, this]);
  }
}

/** The mutable typed declaration map of a CSSStyleRule. */
export class StylePropertyMap extends StylePropertyMapReadOnly {
  private constructor(declaration: DeclarationSource) { super(declaration); }

  set(property: string, ...values: (CSSStyleValue | string)[]): void {
    if (arguments.length < 2) throw new TypeError("StylePropertyMap.set requires a property and value");
    const name = checkedProperty(property);
    const value = serializePropertyValues(name, values);
    declarationOf(this).setProperty(name, value);
  }

  append(property: string, ...values: (CSSStyleValue | string)[]): void {
    if (arguments.length === 0) throw new TypeError("StylePropertyMap.append requires a property");
    const name = checkedProperty(property);
    if (!declaredLists.has(name)) throw new TypeError(`${name} does not accept a list of values`);
    if (values.length === 0) return;
    const declaration = declarationOf(this);
    const current = authoredSources.get(this)?.(name) ?? declaration.getPropertyValue(name);
    const append = serializePropertyValues(name, values);
    const combined = current ? `${current}, ${append}` : append;
    if (!engineBinding.supportsCss(name, combined)) throw new TypeError(`Invalid value for ${name}`);
    declaration.setProperty(name, combined);
  }

  delete(property: string): void {
    if (arguments.length === 0) throw new TypeError("StylePropertyMap.delete requires a property");
    declarationOf(this).removeProperty(checkedProperty(property));
  }

  clear(): void {
    declarationOf(this).cssText = "";
  }
}

function serializePropertyValues(name: string, values: readonly (CSSStyleValue | string)[]): string {
  if (values.length > 1 && !declaredLists.has(name)) throw new TypeError(`${name} does not accept multiple values`);
  const value = values.map(item => {
    if (!isStyleValue(item)) return toUsvString(item);
    const css = serializeStyleValue(item);
    return item instanceof CSSUnitValue && !Number.isFinite(item.value) ? `calc(${css})` : css;
  }).join(", ");
  if (!engineBinding.supportsCss(name, value)) throw new TypeError(`Invalid value for ${name}`);
  return value;
}

for (const Constructor of [StylePropertyMap, StylePropertyMapReadOnly]) {
  const prototype = Constructor.prototype;
  for (const key of Object.keys(Object.getOwnPropertyDescriptors(prototype))) {
    if (key !== "constructor") Object.defineProperty(prototype, key, { enumerable: true });
  }
  Object.defineProperty(prototype, Symbol.toStringTag, { value: Constructor.name, configurable: true });
}

export function createStylePropertyMap(declaration: DeclarationSource, authoredSource: AuthoredSource): StylePropertyMap {
  const map = constructInternally(() => Reflect.construct(StylePropertyMap, [declaration]) as StylePropertyMap);
  authoredSources.set(map, authoredSource);
  return map;
}
