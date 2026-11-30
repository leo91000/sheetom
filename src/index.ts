import type {
  SheetOMDiagnostic,
  SheetOMMutationDiagnosticCode,
} from "./diagnostics.js";
import type { CSSStyleDeclarationNamedProperties } from "./generated/css-style-declaration-properties.js";
import { createStylePropertyMap, type StylePropertyMap } from "./internal/typed-om/property-map.js";
import { numericFactories } from "./internal/typed-om/numeric-value.js";
import type { EngineDeclarationMutation } from "./internal/engine-binding.js";
import { NativeDeclarationBlock } from "./internal/native-declaration-block.js";
import { scanTopLevelRules } from "./internal/css-rule-scanner.js";
import {
  parseNativeRule,
  parseNativeRuleWithErrorRecovery,
  type NativeRuleDescription,
} from "./internal/native-rule-parser.js";
import {
  supportsNativeCss,
  normalizeNativeMedia,
  normalizeNativeSelector,
  parseNativeContainerPrelude,
  parseNativeScopePrelude,
} from "./internal/native-rule-syntax.js";
import { RuleTree } from "./internal/rule-tree.js";
import {
  parseNativeCounterStyleDescriptor,
  parseNativeCounterStyleDescriptors,
  parseNativeCounterStyleName,
  serializeNativeIdentifier,
  serializeNativeFontFamily,
} from "./internal/native-counter-style.js";
import {
  Serializer,
  type RuleSerializationPlan,
} from "./internal/serializer.js";
import {
  assertInternalConstructor,
  constructInternally,
} from "./internal/webidl-construction.js";
import {
  defaultResourceBudget,
  normalizeResourceBudget,
  rethrowResourceBudgetError,
  type NativeResourceBudget,
  type SheetOMResourceBudget,
} from "./internal/resource-budget.js";

export type {
  SheetOMDiagnostic,
  SheetOMDiagnosticCode,
  SheetOMMutationDiagnostic,
  SheetOMMutationDiagnosticCode,
  SheetOMSerializationDiagnostic,
  SheetOMSerializationDiagnosticCode,
} from "./diagnostics.js";
export type { SheetOMResourceBudget } from "./internal/resource-budget.js";
export {
  SheetOMSerializationError,
  type SheetOMSerializationErrorCode,
} from "./serialization-error.js";

export { CSSImageValue, StylePropertyMap, StylePropertyMapReadOnly } from "./internal/typed-om/property-map.js";
export {
  CSSMatrixComponent, CSSPerspective, CSSRotate, CSSScale, CSSSkew, CSSSkewX, CSSSkewY,
  CSSTransformComponent, CSSTransformValue, CSSTranslate, type CSSMatrix,
} from "./internal/typed-om/transform-value.js";
export { CSSKeywordValue } from "./internal/typed-om/keyword-value.js";
export {
  CSSUnparsedValue, CSSVariableReferenceValue, type CSSUnparsedSegment,
} from "./internal/typed-om/unparsed-value.js";
export { CSSStyleValue } from "./internal/typed-om/style-value.js";
export {
  CSSNumericValue, CSSUnitValue, CSSNumericArray, CSSMathValue,
  CSSMathSum, CSSMathProduct, CSSMathMin, CSSMathMax, CSSMathNegate, CSSMathInvert, CSSMathClamp,
  type CSSNumberish, type CSSMathOperator,
} from "./internal/typed-om/numeric-value.js";
export type { CSSNumericBaseType, CSSNumericType } from "./internal/typed-om/numeric-type.js";

/** CSS authoring utilities, without installing or replacing the global CSS namespace. */
export const CSS = {
  ...numericFactories,
  /** Serialize a DOMString as a CSS identifier, including lone UTF-16 surrogates. */
  escape(value: string): string {
    requireArguments(arguments.length, 1, "CSS", "escape");
    const input = `${value}`;
    let output = "";
    for (let index = 0; index < input.length; index += 1) {
      const code = input.charCodeAt(index);
      const character = input[index]!;
      if (code === 0) output += "\uFFFD";
      else if (code <= 31 || code === 127
        || (code >= 48 && code <= 57 && (index === 0 || (index === 1 && input[0] === "-")))) {
        output += `\\${code.toString(16)} `;
      } else if (input === "-") output += "\\-";
      else if (code >= 128 || /[a-zA-Z0-9_-]/u.test(character)) output += character;
      else output += `\\${character}`;
    }
    return output;
  },

  /** Test a declaration or supports condition against the pinned authoring capabilities. */
  supports(propertyOrCondition: string, value?: string): boolean {
    requireArguments(arguments.length, 1, "CSS", "supports");
    try {
      return arguments.length > 1
        ? supportsNativeCss(`${propertyOrCondition}`, `${value}`)
        : supportsNativeCss(`${propertyOrCondition}`);
    } catch (error) {
      rethrowResourceBudgetError(error);
      throw error;
    }
  },
};
Object.defineProperty(CSS, Symbol.toStringTag, { value: "CSS", configurable: true });

const arrayIndexPattern = /^(0|[1-9]\d*)$/;
const regularSheetMetadata = new WeakMap<
  object,
  { href: string | null; baseURL: string }
>();
const ruleParentage = new WeakMap<
  object,
  { parentRule: CSSRule | null; parentStyleSheet: CSSStyleSheet | null }
>();
const ruleResourceBudgets = new WeakMap<object, NativeResourceBudget>();
const sheetResourceBudgets = new WeakMap<object, NativeResourceBudget>();
const sheetRuleArrays = new WeakMap<object, CSSRule[]>();
const sheetRuleCounts = new WeakMap<object, number>();
const sheetNamespaces = new WeakMap<object, string>();

function namespaceText(sheet: CSSStyleSheet | null): string {
  if (!sheet) return "";
  return sheetNamespaces.get(sheet) ?? "";
}

function namespaceRulesText(rules: readonly CSSRule[]): string {
  return rules.filter(rule => rule instanceof CSSNamespaceRule).map(rule => rule.cssText).join("");
}

function permitsNamespaceMutation(rules: readonly CSSRule[]): boolean {
  return rules.every(rule => rule instanceof CSSNamespaceRule || rule instanceof CSSImportRule);
}
const functionRuleHeaders = new WeakMap<object, string>();
const mixinRuleHeaders = new WeakMap<object, string>();
const unsignedLongRange = 2 ** 32;
const pageMarginRuleNames = new Set([
  "top-left-corner",
  "top-left",
  "top-center",
  "top-right",
  "top-right-corner",
  "right-top",
  "right-middle",
  "right-bottom",
  "bottom-right-corner",
  "bottom-right",
  "bottom-center",
  "bottom-left",
  "bottom-left-corner",
  "left-bottom",
  "left-middle",
  "left-top",
]);

/** One ordered declaration mutation executed by SheetOM's engine extension. */
export type CSSDeclarationMutation =
  | {
      kind: "set";
      property: string;
      value: string | null;
      priority?: string | null;
    }
  | { kind: "remove"; property: string };

/** The result at the matching index of an ordered declaration mutation batch. */
export type CSSDeclarationMutationResult =
  | {
      kind: "set";
      accepted: boolean;
      diagnostic: SheetOMDiagnostic | null;
    }
  | { kind: "remove"; value: string };

/** Options for a constructed SheetOM stylesheet. */
export interface CSSStyleSheetOptions {
  baseURL?: string;
  media?: string;
  disabled?: boolean;
  diagnostics?: boolean;
  resourceBudget?: SheetOMResourceBudget | null;
}

/** Options for forgiving parsing of an existing regular stylesheet. */
export interface ParseStyleSheetOptions extends CSSStyleSheetOptions {
  href?: string;
}

/** One parsed parameter exposed by `CSSFunctionRule.getParameters()`. */
export interface FunctionParameter {
  name: string;
  type: string;
  defaultValue?: string;
}

type ReportDiagnostic = (diagnostic: SheetOMDiagnostic) => void;

const ignoreDiagnostic: ReportDiagnostic = () => {};
const normalizedSelectorText = Symbol("normalizedSelectorText");
const ruleDiagnostics = new WeakMap<CSSRule, ReportDiagnostic>();
const ruleTree = new RuleTree<CSSRule, CSSStyleSheet>(
  (rule, parentRule, parentStyleSheet) => {
    ruleParentage.set(rule, { parentRule, parentStyleSheet });
  },
  rule => rule.parentStyleSheet,
);
const safeSerializer = new Serializer<CSSRule>(rule => describeRuleSafe(rule, false));
const strictSerializer = new Serializer<CSSRule>(rule => describeRuleSafe(rule, true));
let activeConstructionResourceBudget = defaultResourceBudget;

function constructWithResourceBudget<T>(
  factory: () => T,
  resourceBudget: NativeResourceBudget,
): T {
  const previous = activeConstructionResourceBudget;
  activeConstructionResourceBudget = resourceBudget;
  try {
    return constructInternally(factory);
  } finally {
    activeConstructionResourceBudget = previous;
  }
}

function constructWebIDL<T>(constructor: Function, args: readonly unknown[] = []): T {
  return Reflect.construct(constructor, args) as T;
}

function currentConstructionResourceBudget(): NativeResourceBudget {
  return activeConstructionResourceBudget;
}

function namedPropertyToCSS(property: string): string {
  if (property === "cssFloat") return "float";

  let cssName = property.replace(/[A-Z]/g, character => `-${character.toLowerCase()}`);
  if (/^(webkit|moz|ms|o)-/.test(cssName)) cssName = `-${cssName}`;
  return cssName;
}

function normalizeSelectorText(
  value: string,
  resourceBudget: NativeResourceBudget = defaultResourceBudget,
  namespaces = "",
): string | null {
  return normalizeNativeSelector(value, resourceBudget, namespaces);
}

function toUnsignedLong(value: unknown): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number === 0) return 0;

  const integer = Math.trunc(number);
  return ((integer % unsignedLongRange) + unsignedLongRange) % unsignedLongRange;
}

function requireArguments(
  actual: number,
  required: number,
  interfaceName: string,
  operation: string,
): void {
  if (actual >= required) return;
  const noun = required === 1 ? "argument" : "arguments";
  throw new TypeError(
    `Failed to execute '${operation}' on '${interfaceName}': ${required} ${noun} required, but only ${actual} present.`,
  );
}

function proxyMember(target: object, property: PropertyKey, value: unknown): unknown {
  if (property === "constructor" || typeof value !== "function") return value;
  return value.bind(target);
}

function lockOwnProperties(target: object, ...properties: string[]): void {
  for (const property of properties) {
    const descriptor = Object.getOwnPropertyDescriptor(target, property);
    if (!descriptor || !("value" in descriptor)) continue;
    Object.defineProperty(target, property, { ...descriptor, writable: false });
  }
}

function declarationSerializationDepth(rule: CSSRule): number {
  let depth = 0;
  let current: CSSRule | null = rule;
  while (current) {
    if (!(current instanceof CSSNestedDeclarations) && !(current instanceof CSSFunctionDeclarations)) {
      depth += 1;
    }
    current = current.parentRule;
  }
  return depth;
}

/** Base class for live stylesheet rules. */
export class CSSRule {
  static readonly STYLE_RULE = 1;
  static readonly CHARSET_RULE = 2;
  static readonly IMPORT_RULE = 3;
  static readonly MEDIA_RULE = 4;
  static readonly FONT_FACE_RULE = 5;
  static readonly PAGE_RULE = 6;
  static readonly KEYFRAMES_RULE = 7;
  static readonly KEYFRAME_RULE = 8;
  static readonly MARGIN_RULE = 9;
  static readonly NAMESPACE_RULE = 10;
  static readonly COUNTER_STYLE_RULE = 11;
  static readonly SUPPORTS_RULE = 12;
  static readonly FONT_FEATURE_VALUES_RULE = 14;

  declare readonly STYLE_RULE: 1;
  declare readonly CHARSET_RULE: 2;
  declare readonly IMPORT_RULE: 3;
  declare readonly MEDIA_RULE: 4;
  declare readonly FONT_FACE_RULE: 5;
  declare readonly PAGE_RULE: 6;
  declare readonly KEYFRAMES_RULE: 7;
  declare readonly KEYFRAME_RULE: 8;
  declare readonly MARGIN_RULE: 9;
  declare readonly NAMESPACE_RULE: 10;
  declare readonly COUNTER_STYLE_RULE: 11;
  declare readonly SUPPORTS_RULE: 12;
  declare readonly FONT_FEATURE_VALUES_RULE: 14;

  readonly #type: number;

  protected constructor(type: number) {
    assertInternalConstructor(new.target.name);
    this.#type = type;
    ruleParentage.set(this, { parentRule: null, parentStyleSheet: null });
    ruleResourceBudgets.set(this, currentConstructionResourceBudget());
  }

  get parentRule(): CSSRule | null {
    return ruleParentage.get(this)?.parentRule ?? null;
  }

  get type(): number {
    return this.#type;
  }

  get parentStyleSheet(): CSSStyleSheet | null {
    return ruleParentage.get(this)?.parentStyleSheet ?? null;
  }

  get cssText(): string {
    return "";
  }

  set cssText(_value: string) {}
}

for (const [name, value] of Object.entries({
  STYLE_RULE: CSSRule.STYLE_RULE,
  CHARSET_RULE: CSSRule.CHARSET_RULE,
  IMPORT_RULE: CSSRule.IMPORT_RULE,
  MEDIA_RULE: CSSRule.MEDIA_RULE,
  FONT_FACE_RULE: CSSRule.FONT_FACE_RULE,
  PAGE_RULE: CSSRule.PAGE_RULE,
  KEYFRAMES_RULE: CSSRule.KEYFRAMES_RULE,
  KEYFRAME_RULE: CSSRule.KEYFRAME_RULE,
  MARGIN_RULE: CSSRule.MARGIN_RULE,
  NAMESPACE_RULE: CSSRule.NAMESPACE_RULE,
  COUNTER_STYLE_RULE: CSSRule.COUNTER_STYLE_RULE,
  SUPPORTS_RULE: CSSRule.SUPPORTS_RULE,
  FONT_FEATURE_VALUES_RULE: CSSRule.FONT_FEATURE_VALUES_RULE,
})) {
  Object.defineProperty(CSSRule.prototype, name, {
    value,
    writable: false,
    enumerable: true,
    configurable: false,
  });
}

/** A stable, live, indexed collection of rules. */
export class CSSRuleList {
  readonly [index: number]: CSSRule | undefined;

  readonly #rules: CSSRule[];

  private constructor(rules: CSSRule[]) {
    assertInternalConstructor("CSSRuleList");
    this.#rules = rules;

    return new Proxy(this, {
      get(target, property) {
        if (typeof property !== "string" || !arrayIndexPattern.test(property)) {
          const result = Reflect.get(target, property, target);
          return proxyMember(target, property, result);
        }

        return target.#rules[Number(property)];
      },
      set(target, property, value) {
        if (typeof property === "string" && arrayIndexPattern.test(property)) return false;
        return Reflect.set(target, property, value, target);
      },
    });
  }

  get length(): number {
    return this.#rules.length;
  }

  item(index: number): CSSRule | null {
    requireArguments(arguments.length, 1, "CSSRuleList", "item");
    return this.#rules[toUnsignedLong(index)] ?? null;
  }
}

function normalizeMediaText(
  value: string,
  resourceBudget: NativeResourceBudget = defaultResourceBudget,
): string | null {
  return normalizeNativeMedia(value, resourceBudget);
}

interface ContainerPrelude {
  conditionText: string;
  name: string;
  query: string;
}

function parseContainerPrelude(
  value: string,
  resourceBudget: NativeResourceBudget = defaultResourceBudget,
): ContainerPrelude | null {
  return parseNativeContainerPrelude(value, resourceBudget);
}

function splitMediaQueries(value: string): string[] {
  const queries: string[] = [];
  let start = 0;
  let depth = 0;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (character === "(") depth += 1;
    if (character === ")" && depth > 0) depth -= 1;
    if (character !== "," || depth !== 0) continue;
    queries.push(value.slice(start, index).trim());
    start = index + 1;
  }
  queries.push(value.slice(start).trim());
  return queries.filter(query => query !== "");
}

/** A live serialized list of media queries. */
export class MediaList {
  readonly [index: number]: string | undefined;

  #mediaText: string;
  readonly #resourceBudget: NativeResourceBudget;

  private constructor(mediaText = "") {
    assertInternalConstructor("MediaList");
    this.#resourceBudget = currentConstructionResourceBudget();
    const input = `${mediaText}`.trim();
    this.#mediaText = input === ""
      ? ""
      : normalizeMediaText(input, this.#resourceBudget) ?? "not all";

    return new Proxy(this, {
      get(target, property) {
        if (typeof property !== "string" || !arrayIndexPattern.test(property)) {
          const result = Reflect.get(target, property, target);
          return proxyMember(target, property, result);
        }
        return target.item(Number(property)) || undefined;
      },
      set(target, property, value) {
        if (typeof property === "string" && arrayIndexPattern.test(property)) return false;
        return Reflect.set(target, property, value, target);
      },
    });
  }

  get mediaText(): string {
    return this.#mediaText;
  }

  set mediaText(value: string) {
    const input = `${value}`.trim();
    if (input === "") {
      this.#mediaText = "";
      return;
    }
    const normalized = normalizeMediaText(input, this.#resourceBudget);
    this.#mediaText = normalized ?? "not all";
  }

  get length(): number {
    return splitMediaQueries(this.#mediaText).length;
  }

  item(index: number): string | null {
    requireArguments(arguments.length, 1, "MediaList", "item");
    return splitMediaQueries(this.#mediaText)[toUnsignedLong(index)] ?? null;
  }

  appendMedium(medium: string): void {
    requireArguments(arguments.length, 1, "MediaList", "appendMedium");
    const normalized = normalizeMediaText(`${medium}`, this.#resourceBudget);
    if (!normalized) return;
    const existing = splitMediaQueries(this.#mediaText);
    if (existing.includes(normalized)) return;
    this.#mediaText = [...existing, normalized].join(", ");
  }

  deleteMedium(medium: string): void {
    requireArguments(arguments.length, 1, "MediaList", "deleteMedium");
    const normalized = normalizeMediaText(`${medium}`, this.#resourceBudget);
    const existing = splitMediaQueries(this.#mediaText);
    const index = normalized ? existing.indexOf(normalized) : -1;
    if (index === -1) {
      throw new DOMException("The medium was not found.", "NotFoundError");
    }
    existing.splice(index, 1);
    this.#mediaText = existing.join(", ");
  }
}

function indentRuleText(value: string): string {
  return value.split("\n").map(line => `  ${line}`).join("\n");
}

function serializeLineGroupCssText(root: CSSGroupingRule, header: string): string {
  type Frame =
    | { kind: "rule"; rule: CSSRule; depth: number; rootHeader?: string }
    | { kind: "text"; value: string };

  const chunks: string[] = [];
  const pending: Frame[] = [{ kind: "rule", rule: root, depth: 0, rootHeader: header }];
  while (pending.length > 0) {
    const frame = pending.pop();
    if (!frame) continue;
    if (frame.kind === "text") {
      chunks.push(frame.value);
      continue;
    }

    const plan = lineGroupCssTextPlan(frame.rule, frame.rootHeader);
    if (!plan) {
      appendRuleTextAtDepth(chunks, frame.rule.cssText, frame.depth);
      continue;
    }

    chunks.push("  ".repeat(frame.depth), `${plan.header} {\n`);
    const contentCount = (plan.declarations === "" ? 0 : 1) + plan.children.length;
    if (contentCount === 0) {
      chunks.push("  ".repeat(frame.depth), "}");
      continue;
    }

    pending.push({ kind: "text", value: `\n${"  ".repeat(frame.depth)}}` });
    for (let index = plan.children.length - 1; index >= 0; index -= 1) {
      const child = plan.children[index];
      if (!child) continue;
      pending.push({ kind: "rule", rule: child, depth: frame.depth + 1 });
      if (index > 0 || plan.declarations !== "") {
        pending.push({ kind: "text", value: "\n" });
      }
    }
    if (plan.declarations !== "") {
      pending.push({
        kind: "text",
        value: indentRuleTextAtDepth(plan.declarations, frame.depth + 1),
      });
    }
  }
  return chunks.join("");
}

function lineGroupCssTextPlan(
  rule: CSSRule,
  rootHeader?: string,
): { header: string; declarations: string; children: readonly CSSRule[] } | null {
  if (rule instanceof CSSStyleRule) {
    const children = ruleTree.children(rule);
    if (children.length === 0) return null;
    return {
      header: rootHeader ?? rule.selectorText,
      declarations: rule.style.cssText,
      children,
    };
  }
  if (
    !(rule instanceof CSSGroupingRule)
    || rule instanceof CSSFunctionRule
    || rule instanceof CSSPageRule
  ) return null;
  return {
    header: rootHeader ?? groupingRuleHeader(rule),
    declarations: "",
    children: ruleTree.children(rule),
  };
}

function appendRuleTextAtDepth(chunks: string[], value: string, depth: number): void {
  chunks.push(indentRuleTextAtDepth(value, depth));
}

function indentRuleTextAtDepth(value: string, depth: number): string {
  const indentation = "  ".repeat(depth);
  return `${indentation}${value.replaceAll("\n", `\n${indentation}`)}`;
}

function ruleChildren(rule: CSSRule): CSSRule[] {
  if (rule instanceof CSSGroupingRule || rule instanceof CSSKeyframesRule) {
    return ruleTree.children(rule);
  }
  return [];
}

function ruleForestSize(roots: readonly CSSRule[]): number {
  let count = 0;
  const pending = [...roots];
  while (pending.length > 0) {
    const rule = pending.pop();
    if (!rule) continue;
    count += 1;
    for (const child of ruleChildren(rule)) pending.push(child);
  }
  return count;
}

function assertRuleForestBudget(
  roots: readonly CSSRule[],
  resourceBudget: NativeResourceBudget,
): void {
  const count = ruleForestSize(roots);
  assertRuleCountBudget(count, resourceBudget);
}

function assertRuleCountBudget(
  count: number,
  resourceBudget: NativeResourceBudget,
): void {
  if (count <= resourceBudget.maxRuleCount) return;
  throw new RangeError(
    `SHEETOM_RULE_LIMIT: stylesheet has ${count} rules; the limit is ${resourceBudget.maxRuleCount} rules`,
  );
}

function assertRuleInsertionBudget(
  owner: CSSRule | CSSStyleSheet,
  inserted: CSSRule,
  resourceBudget: NativeResourceBudget,
): number {
  const insertedCount = ruleForestSize([inserted]);
  if (owner instanceof CSSStyleSheet) {
    const roots = sheetRuleArrays.get(owner) ?? [];
    assertRuleCountBudget(
      (sheetRuleCounts.get(owner) ?? ruleForestSize(roots)) + insertedCount,
      resourceBudget,
    );
    return insertedCount;
  }
  const sheet = owner.parentStyleSheet;
  if (sheet) {
    const roots = sheetRuleArrays.get(sheet) ?? [];
    assertRuleCountBudget(
      (sheetRuleCounts.get(sheet) ?? ruleForestSize(roots)) + insertedCount,
      resourceBudget,
    );
    return insertedCount;
  }
  let root = owner;
  while (root.parentRule) root = root.parentRule;
  assertRuleCountBudget(
    ruleForestSize([root]) + insertedCount,
    resourceBudget,
  );
  return insertedCount;
}

function adjustSheetRuleCount(sheet: CSSStyleSheet | null, difference: number): void {
  if (!sheet) return;
  const roots = sheetRuleArrays.get(sheet) ?? [];
  const current = sheetRuleCounts.get(sheet) ?? ruleForestSize(roots);
  sheetRuleCounts.set(sheet, current + difference);
}

/** A rule containing a live nested rule list. */
export class CSSGroupingRule extends CSSRule {
  readonly cssRules: CSSRuleList;

  protected constructor(type: number) {
    super(type);
    const rules = ruleTree.createChildren(this);
    this.cssRules = constructWebIDL<CSSRuleList>(CSSRuleList, [rules]);
    lockOwnProperties(this, "cssRules");
  }

  insertRule(ruleText: string, index = 0): number {
    requireArguments(arguments.length, 1, this.constructor.name, "insertRule");
    const rules = ruleTree.children(this);
    const normalizedIndex = toUnsignedLong(index);
    if (normalizedIndex > rules.length) {
      throw new DOMException("The index is outside the allowed range.", "IndexSizeError");
    }

    const input = `${ruleText}`;
    const resourceBudget = ruleResourceBudgets.get(this) ?? defaultResourceBudget;
    if (
      !(this instanceof CSSPageRule)
      && parseNativeRule(input, resourceBudget)?.kind === "import"
    ) {
      throw new DOMException(
        "@import rules cannot be inserted inside a group rule.",
        "HierarchyRequestError",
      );
    }

    const rule = parseStrictRule(
      input,
      ruleDiagnostics.get(this) ?? ignoreDiagnostic,
      false,
      this,
      resourceBudget,
    );
    if (!rule) throw new DOMException("The rule could not be parsed.", "SyntaxError");

    if (
      this instanceof CSSStyleRule &&
      rule instanceof CSSStyleRule &&
      !rule.selectorText.trimStart().startsWith("&")
    ) {
      rule.selectorText = `& ${rule.selectorText}`;
    }

    const insertedCount = assertRuleInsertionBudget(this, rule, resourceBudget);
    rules.splice(normalizedIndex, 0, rule);
    attachRuleTree(rule, this, this.parentStyleSheet);
    adjustSheetRuleCount(this.parentStyleSheet, insertedCount);
    return normalizedIndex;
  }

  deleteRule(index: number): void {
    requireArguments(arguments.length, 1, this.constructor.name, "deleteRule");
    const rules = ruleTree.children(this);
    const normalizedIndex = toUnsignedLong(index);
    if (normalizedIndex >= rules.length) {
      throw new DOMException("The index is outside the allowed range.", "IndexSizeError");
    }
    const [removed] = rules.splice(normalizedIndex, 1);
    if (removed) {
      const removedCount = ruleForestSize([removed]);
      adjustSheetRuleCount(this.parentStyleSheet, -removedCount);
      attachRuleTree(removed, null, null);
    }
  }

  protected serializeGroup(header: string): string {
    return serializeLineGroupCssText(this, header);
  }
}

/** A grouping rule controlled by a serialized condition. */
export class CSSConditionRule extends CSSGroupingRule {
  readonly #conditionText: string;

  protected constructor(
    type: number,
    conditionText: string,
  ) {
    super(type);
    this.#conditionText = conditionText;
  }

  get conditionText(): string {
    return this.#conditionText;
  }
}

/** A live custom `@function` rule. */
export class CSSFunctionRule extends CSSGroupingRule {
  readonly name: string;
  readonly returnType: string;
  readonly #parameters: readonly FunctionParameter[];

  private constructor(
    name: string,
    parameters: readonly FunctionParameter[],
    returnType: string,
  ) {
    super(0);
    this.name = name;
    this.returnType = returnType;
    this.#parameters = parameters.map(parameter => ({ ...parameter }));
    functionRuleHeaders.set(
      this,
      serializeFunctionHeader(this.name, this.#parameters, this.returnType),
    );
    lockOwnProperties(this, "name", "returnType");
  }

  getParameters(): FunctionParameter[] {
    return this.#parameters.map(parameter => ({ ...parameter }));
  }

  override get cssText(): string {
    const header = functionRuleHeaders.get(this) ?? "@function";
    const children = ruleTree.children(this);
    if (children.length === 0) return `${header} { }`;
    return `${header} { ${children.map(child => child.cssText).join(" ")} }`;
  }

  set cssText(_value: string) {}
}

/** Experimental revision-pinned native CSS mixin definition. */
export class CSSMixinRule extends CSSGroupingRule {
  readonly name: string;
  readonly contents = true;
  readonly #parameters: readonly FunctionParameter[];

  private constructor(name: string, parameters: readonly FunctionParameter[]) {
    super(0);
    this.name = serializeNativeIdentifier(name);
    this.#parameters = parameters.map(parameter => ({ ...parameter }));
    const functionHeader = serializeFunctionHeader(name, parameters, "*");
    const header = functionHeader.replace(/^@function /u, "@mixin ");
    mixinRuleHeaders.set(this, parameters.length === 0 ? header.slice(0, -2) : header);
    lockOwnProperties(this, "name", "contents");
  }

  getParameters(): FunctionParameter[] {
    return this.#parameters.map(parameter => ({ ...parameter }));
  }

  override get cssText(): string { return serializeMixinCssText(this); }
  set cssText(_value: string) {}
}

/** Experimental native CSS mixin application with a contents block. */
export class CSSApplyBlockRule extends CSSGroupingRule {
  readonly name: string;
  readonly #arguments: readonly string[];

  private constructor(name: string, args: readonly string[], header: string) {
    super(0);
    this.name = serializeNativeIdentifier(name);
    this.#arguments = [...args];
    mixinRuleHeaders.set(this, header);
    lockOwnProperties(this, "name");
  }

  getArguments(): string[] { return [...this.#arguments]; }
  override get cssText(): string { return serializeMixinCssText(this); }
  set cssText(_value: string) {}
}

/** Experimental native CSS mixin application without a contents block. */
export class CSSApplyStatementRule extends CSSRule {
  readonly name: string;
  readonly #arguments: readonly string[];
  readonly #header: string;

  private constructor(name: string, args: readonly string[], header: string) {
    super(0);
    this.name = serializeNativeIdentifier(name);
    this.#arguments = [...args];
    this.#header = header;
    lockOwnProperties(this, "name");
  }

  getArguments(): string[] { return [...this.#arguments]; }
  override get cssText(): string { return `${this.#header};`; }
  set cssText(_value: string) {}
}

/** Experimental native CSS mixin contents placeholder with a fallback block. */
export class CSSContentsBlockRule extends CSSGroupingRule {
  private constructor() {
    super(0);
    mixinRuleHeaders.set(this, "@contents");
  }
  override get cssText(): string { return serializeMixinCssText(this); }
  set cssText(_value: string) {}
}

/** Experimental native CSS mixin contents placeholder without a fallback. */
export class CSSContentsStatementRule extends CSSRule {
  private constructor() { super(0); }
  override get cssText(): string { return "@contents;"; }
  set cssText(_value: string) {}
}

function serializeMixinCssText(root: CSSGroupingRule): string {
  const chunks: string[] = [];
  const pending: (CSSRule | string)[] = [root];
  while (pending.length > 0) {
    const item = pending.pop()!;
    if (typeof item === "string") { chunks.push(item); continue; }
    if (!(item instanceof CSSGroupingRule)) { chunks.push(item.cssText); continue; }
    const header = groupingRuleHeader(item);
    // The pinned mixin algorithm omits the space before its opening brace.
    chunks.push(header, item instanceof CSSMixinRule ? "{ " : " { ");
    pending.push(" }");
    const children = ruleTree.children(item);
    for (let index = children.length - 1; index >= 0; index -= 1) {
      pending.push(children[index]!);
      if (index > 0) pending.push(" ");
    }
    if (item instanceof CSSStyleRule && item.style.cssText !== "") {
      pending.push(children.length ? `${item.style.cssText} ` : item.style.cssText);
    }
  }
  return chunks.join("");
}

function serializeFunctionHeader(
  name: string,
  parameters: readonly FunctionParameter[],
  returnType: string,
): string {
  const serializedParameters = parameters.map(parameter => {
    const type = serializeFunctionType(parameter.type);
    const defaultValue = Object.hasOwn(parameter, "defaultValue")
      ? `: ${parameter.defaultValue}`
      : "";
    return `${serializeNativeIdentifier(parameter.name)}${type}${defaultValue}`;
  }).join(", ");
  const serializedReturnType = returnType === "*"
    ? ""
    : ` returns${serializeFunctionType(returnType)}`;
  return `@function ${serializeNativeIdentifier(name)}(${serializedParameters})${serializedReturnType}`;
}

function serializeFunctionType(type: string): string {
  if (type === "*") return "";
  return type.includes(" | ") ? ` type(${type})` : ` ${type}`;
}

/** A live `@media` rule. */
export class CSSMediaRule extends CSSConditionRule {
  readonly media: MediaList;

  private constructor(conditionText: string) {
    const media = constructWebIDL<MediaList>(MediaList, [conditionText]);
    super(CSSRule.MEDIA_RULE, media.mediaText);
    this.media = media;
    lockOwnProperties(this, "media");
  }

  override get conditionText(): string {
    return this.media.mediaText;
  }

  override get cssText(): string {
    return this.serializeGroup(`@media ${this.media.mediaText}`);
  }

  set cssText(_value: string) {}
}

/** A live `@supports` rule. */
export class CSSSupportsRule extends CSSConditionRule {
  private constructor(conditionText: string) {
    super(CSSRule.SUPPORTS_RULE, conditionText.trim());
  }

  override get cssText(): string {
    return this.serializeGroup(`@supports ${this.conditionText}`);
  }

  set cssText(_value: string) {}
}

/** A live `@container` rule. */
export class CSSContainerRule extends CSSConditionRule {
  readonly containerName: string;
  readonly containerQuery: string;

  private constructor(conditionText: string) {
    const parsed = parseContainerPrelude(
      conditionText,
      currentConstructionResourceBudget(),
    );
    const normalizedCondition = parsed?.conditionText ?? conditionText.trim();
    super(0, normalizedCondition);
    this.containerName = parsed?.name ?? "";
    this.containerQuery = parsed?.query ?? normalizedCondition;
    lockOwnProperties(this, "containerName", "containerQuery");
  }

  override get cssText(): string {
    return this.serializeGroup(`@container ${this.conditionText}`);
  }

  set cssText(_value: string) {}
}

/** An immutable statement-form `@layer` rule. */
export class CSSLayerStatementRule extends CSSRule {
  readonly #names: readonly string[];

  private constructor(names: readonly string[]) {
    super(0);
    this.#names = [...names];
  }

  get nameList(): readonly string[] {
    return Object.freeze([...this.#names]);
  }

  override get cssText(): string {
    return `@layer ${this.#names.join(", ")};`;
  }

  set cssText(_value: string) {}
}

/** A live block-form `@layer` rule. */
export class CSSLayerBlockRule extends CSSGroupingRule {
  readonly name: string;

  private constructor(name: string) {
    super(0);
    this.name = name;
    lockOwnProperties(this, "name");
  }

  override get cssText(): string {
    return this.serializeGroup(`@layer${this.name === "" ? "" : ` ${this.name}`}`);
  }

  set cssText(_value: string) {}
}

/** A live `@scope` rule. */
export class CSSScopeRule extends CSSGroupingRule {
  readonly start: string | null;
  readonly end: string | null;

  private constructor(
    start: string | null,
    end: string | null,
  ) {
    super(0);
    this.start = start;
    this.end = end;
    lockOwnProperties(this, "start", "end");
  }

  override get cssText(): string {
    const start = this.start === null ? "" : ` (${this.start})`;
    const end = this.end === null ? "" : ` to (${this.end})`;
    return this.serializeGroup(`@scope${start}${end}`);
  }

  set cssText(_value: string) {}
}

/** A live `@starting-style` rule. */
export class CSSStartingStyleRule extends CSSGroupingRule {
  private constructor() {
    super(0);
  }

  override get cssText(): string {
    return this.serializeGroup("@starting-style");
  }

  set cssText(_value: string) {}
}

/** A non-loading `@import` rule with mutable media. */
export class CSSImportRule extends CSSRule {
  readonly media: MediaList;
  readonly styleSheet: null = null;
  readonly layerName: string | null;
  readonly supportsText: string | null;
  readonly #rawHref: string;

  private constructor(
    href: string,
    mediaText = "",
    layerName: string | null = null,
    supportsText: string | null = null,
  ) {
    super(CSSRule.IMPORT_RULE);
    this.#rawHref = href;
    this.media = constructWebIDL<MediaList>(MediaList, [mediaText]);
    this.layerName = layerName;
    this.supportsText = supportsText;
    lockOwnProperties(this, "media", "styleSheet", "layerName", "supportsText");
  }

  get href(): string {
    const baseURL = this.parentStyleSheet?.baseURL;
    if (!baseURL || baseURL === "about:blank") return this.#rawHref;
    try {
      return new URL(this.#rawHref, baseURL).href;
    } catch {
      return this.#rawHref;
    }
  }

  override get cssText(): string {
    const href = this.#rawHref.replace(/["\\]/g, character => `\\${character}`);
    const layer = this.layerName === null
      ? ""
      : this.layerName === ""
        ? " layer"
        : ` layer(${this.layerName})`;
    const supports = this.supportsText === null
      ? ""
      : ` supports(${this.supportsText})`;
    const media = this.media.mediaText === "" ? "" : ` ${this.media.mediaText}`;
    return `@import url("${href}")${layer}${supports}${media};`;
  }

  set cssText(_value: string) {}
}

/** An immutable `@namespace` rule. */
export class CSSNamespaceRule extends CSSRule {
  readonly namespaceURI: string;
  readonly prefix: string;
  readonly #cssText: string;

  private constructor(
    namespaceURI: string,
    prefix: string,
    cssText: string,
  ) {
    super(CSSRule.NAMESPACE_RULE);
    this.namespaceURI = namespaceURI;
    this.prefix = prefix;
    this.#cssText = cssText;
    lockOwnProperties(this, "namespaceURI", "prefix");
  }

  override get cssText(): string {
    return this.#cssText;
  }

  set cssText(_value: string) {}
}

class CSSGenericRule extends CSSRule {
  readonly #cssText: string;

  constructor(
    type: number,
    cssText: string,
  ) {
    super(type);
    this.#cssText = cssText;
  }

  override get cssText(): string {
    return this.#cssText;
  }

  set cssText(_value: string) {}
}

class CSSOpaqueRule extends CSSGenericRule {}

/** An immutable `@property` registration rule. */
export class CSSPropertyRule extends CSSRule {
  readonly name: string;
  readonly syntax: string;
  readonly inherits: boolean;
  readonly initialValue: string;
  readonly #cssText: string;

  private constructor(
    name: string,
    syntax: string,
    inherits: boolean,
    initialValue: string,
    cssText: string,
  ) {
    super(0);
    this.name = name;
    this.syntax = syntax;
    this.inherits = inherits;
    this.initialValue = initialValue;
    this.#cssText = cssText;
    lockOwnProperties(this, "name", "syntax", "inherits", "initialValue");
  }

  override get cssText(): string { return this.#cssText; }
  set cssText(_value: string) {}
}

/** An immutable `@font-palette-values` rule. */
export class CSSFontPaletteValuesRule extends CSSRule {
  readonly name: string;
  readonly fontFamily: string;
  readonly basePalette: string;
  readonly overrideColors: string;
  readonly #cssText: string;

  private constructor(
    name: string,
    fontFamily: string,
    basePalette: string,
    overrideColors: string,
    cssText: string,
  ) {
    super(0);
    this.name = name;
    this.fontFamily = fontFamily;
    this.basePalette = basePalette;
    this.overrideColors = overrideColors;
    this.#cssText = cssText;
    lockOwnProperties(this, "name", "fontFamily", "basePalette", "overrideColors");
  }

  override get cssText(): string {
    return this.#cssText;
  }

  set cssText(_value: string) {}
}

/** An immutable `@view-transition` rule. */
export class CSSViewTransitionRule extends CSSRule {
  readonly navigation: string;
  readonly types: readonly string[];
  readonly #cssText: string;

  private constructor(
    navigation: string,
    types: readonly string[],
    cssText: string,
  ) {
    super(0);
    this.navigation = navigation;
    this.types = Object.freeze([...types]);
    this.#cssText = cssText;
    lockOwnProperties(this, "navigation", "types");
  }

  override get cssText(): string {
    return this.#cssText;
  }

  set cssText(_value: string) {}
}

/** A live declaration block with indexed, named, and method-based access. */
export interface CSSStyleDeclaration extends CSSStyleDeclarationNamedProperties {}
const typedDeclarationBlocks = new WeakMap<CSSStyleDeclaration, NativeDeclarationBlock>();

export class CSSStyleDeclaration {
  readonly [index: number]: string | undefined;

  readonly parentRule: CSSRule;
  readonly #block: NativeDeclarationBlock;

  protected constructor(parentRule: CSSRule, initialCssText?: string) {
    assertInternalConstructor("CSSStyleDeclaration");
    this.parentRule = parentRule;
    lockOwnProperties(this, "parentRule");
    const reportDeclarationDiagnostic = (
      code: SheetOMMutationDiagnosticCode,
      property: string,
      input: string,
    ): SheetOMDiagnostic => {
      const priority = code === "INVALID_PRIORITY";
      const unsupportedShorthand = code === "UNSUPPORTED_SHORTHAND_VALUE";
      const diagnostic: SheetOMDiagnostic = {
        code,
        severity: "warning",
        operation: "setProperty",
        message: priority
          ? `The mutation was ignored because ${input} is not a valid priority.`
          : unsupportedShorthand
            ? `The value was ignored because the shorthand codec for ${property} cannot expand it.`
            : `The value was ignored because it is invalid for ${property}.`,
        property,
        input,
        location: null,
      };
      (ruleDiagnostics.get(this.parentRule) ?? ignoreDiagnostic)(diagnostic);
      return diagnostic;
    };
    const reportSerializationDiagnostic = (
      shorthand: string,
      conflictingLonghands: readonly string[],
    ): void => {
      const diagnostic: SheetOMDiagnostic = {
        code: "UNREPRESENTABLE_PENDING_SHORTHAND",
        severity: "warning",
        operation: "serialize",
        message: `The pending ${shorthand} shorthand required a best-effort recovery during serialization.`,
        property: shorthand,
        input: "",
        location: null,
        conflictingLonghands: Object.freeze([...conflictingLonghands]),
      };
      (ruleDiagnostics.get(this.parentRule) ?? ignoreDiagnostic)(diagnostic);
    };
    this.#block = new NativeDeclarationBlock(
      reportDeclarationDiagnostic,
      reportSerializationDiagnostic,
      parentRule instanceof CSSFontFaceRule
        ? "font-face"
        : parentRule instanceof CSSPositionTryRule
          ? "position-try"
          : parentRule instanceof CSSFunctionDeclarations
            ? "function"
            : "style",
      ruleResourceBudgets.get(parentRule) ?? defaultResourceBudget,
      () => declarationSerializationDepth(parentRule),
      initialCssText,
    );

    const proxy = new Proxy(this, {
      get(target, property) {
        if (typeof property === "string" && arrayIndexPattern.test(property)) {
          return target.item(Number(property)) || undefined;
        }

        if (typeof property === "string" && !Reflect.has(target, property)) {
          return target.getPropertyValue(namedPropertyToCSS(property));
        }

        const result = Reflect.get(target, property, target);
        return proxyMember(target, property, result);
      },
      set(target, property, value) {
        if (typeof property === "string" && !Reflect.has(target, property)) {
          Reflect.apply(target.setProperty, target, [namedPropertyToCSS(property), value]);
          return true;
        }

        return Reflect.set(target, property, value, target);
      },
    });
    typedDeclarationBlocks.set(proxy, this.#block);
    return proxy;
  }

  get cssText(): string {
    return this.#block.cssText;
  }

  set cssText(value: string) {
    const input = `${value}`;
    this.#block.replaceCssText(input);
  }

  get length(): number {
    return this.#block.length;
  }

  item(index: number): string {
    requireArguments(arguments.length, 1, "CSSStyleDeclaration", "item");
    return this.#block.item(index);
  }

  getPropertyValue(name: string): string {
    requireArguments(arguments.length, 1, "CSSStyleDeclaration", "getPropertyValue");
    return this.#block.getPropertyValue(`${name}`);
  }

  getPropertyPriority(name: string): string {
    requireArguments(arguments.length, 1, "CSSStyleDeclaration", "getPropertyPriority");
    return this.#block.getPropertyPriority(`${name}`);
  }

  setProperty(name: string, value: string | null, priority = ""): void {
    requireArguments(arguments.length, 2, "CSSStyleDeclaration", "setProperty");
    const stringName = `${name}`;
    const stringValue = value === null ? "" : `${value}`;
    const stringPriority = priority === null ? "" : `${priority}`;
    this.#block.setProperty(stringName, stringValue, stringPriority);
  }

  /** Apply ordered declaration mutations through one engine boundary crossing. */
  applyMutations(
    mutations: readonly CSSDeclarationMutation[],
  ): CSSDeclarationMutationResult[] {
    requireArguments(arguments.length, 1, "CSSStyleDeclaration", "applyMutations");
    if (!Array.isArray(mutations)) {
      throw new TypeError("CSSStyleDeclaration.applyMutations requires an array.");
    }
    const normalized: EngineDeclarationMutation[] = [];
    for (let index = 0; index < mutations.length; index += 1) {
      const mutation = mutations[index];
      if (typeof mutation !== "object" || mutation === null) {
        throw new TypeError(`Declaration mutation at index ${index} must be an object.`);
      }
      if (mutation.kind !== "set" && mutation.kind !== "remove") {
        throw new TypeError(`Declaration mutation at index ${index} has an invalid kind.`);
      }
      if (typeof mutation.property !== "string") {
        throw new TypeError(`Declaration mutation at index ${index} requires a string property.`);
      }
      if (mutation.kind === "remove") {
        normalized.push({ kind: "remove", property: mutation.property });
        continue;
      }
      if (typeof mutation.value !== "string" && mutation.value !== null) {
        throw new TypeError(`Declaration mutation at index ${index} requires a string or null value.`);
      }
      if (
        mutation.priority !== undefined
        && mutation.priority !== null
        && typeof mutation.priority !== "string"
      ) {
        throw new TypeError(`Declaration mutation at index ${index} requires a string priority.`);
      }
      normalized.push({
        kind: "set",
        property: mutation.property,
        value: mutation.value ?? "",
        priority: mutation.priority ?? "",
      });
    }
    return this.#block.applyMutations(normalized);
  }

  removeProperty(name: string): string {
    requireArguments(arguments.length, 1, "CSSStyleDeclaration", "removeProperty");
    return this.#block.removeProperty(`${name}`);
  }

  /** @internal */
  serializeSafe(indent: string, strict = false): string {
    return this.#block.serialize(true, indent, "\n", strict);
  }
}

/** A live `@font-face` descriptor rule. */
export class CSSFontFaceRule extends CSSRule {
  readonly style: CSSStyleDeclaration;

  private constructor(initialCssText?: string) {
    super(CSSRule.FONT_FACE_RULE);
    this.style = constructWebIDL<CSSStyleDeclaration>(CSSStyleDeclaration, [this, initialCssText]);
    lockOwnProperties(this, "style");
  }

  override get cssText(): string {
    return `@font-face {${this.style.cssText === "" ? "" : ` ${this.style.cssText}`} }`;
  }

  set cssText(_value: string) {}
}

/** Declarations ordered after a nested style rule. */
export class CSSNestedDeclarations extends CSSRule {
  readonly #style: CSSStyleDeclaration;

  private constructor(initialCssText?: string) {
    super(0);
    this.#style = constructWebIDL<CSSStyleDeclaration>(CSSStyleDeclaration, [this, initialCssText]);
  }

  get style(): CSSStyleDeclaration {
    return this.#style;
  }

  set style(cssText: string) {
    this.#style.cssText = `${cssText}`;
  }

  override get cssText(): string {
    return this.style.cssText;
  }

  set cssText(_value: string) {}
}

/** A run of live descriptors inside a custom function. */
export class CSSFunctionDeclarations extends CSSRule {
  readonly #style: CSSFunctionDescriptors;

  private constructor(initialCssText?: string) {
    super(0);
    this.#style = constructWebIDL<CSSFunctionDescriptors>(CSSFunctionDescriptors, [
      this,
      initialCssText,
    ]);
  }

  get style(): CSSFunctionDescriptors {
    return this.#style;
  }

  set style(cssText: string) {
    this.#style.cssText = `${cssText}`;
  }

  override get cssText(): string {
    return this.style.cssText;
  }

  set cssText(_value: string) {}
}

/** The declaration interface used by `CSSFunctionDeclarations`. */
export class CSSFunctionDescriptors extends CSSStyleDeclaration {
  get result(): string {
    return this.getPropertyValue("result");
  }

  set result(_value: string | null) {}
}

/** A page-margin rule nested inside `CSSPageRule`. */
export class CSSMarginRule extends CSSRule {
  readonly name: string;
  readonly style: CSSStyleDeclaration;

  private constructor(name: string, initialCssText?: string) {
    super(CSSRule.MARGIN_RULE);
    this.name = name;
    this.style = constructWebIDL<CSSStyleDeclaration>(CSSStyleDeclaration, [this, initialCssText]);
    lockOwnProperties(this, "name", "style");
  }

  override get cssText(): string {
    return `@${this.name} {${this.style.cssText === "" ? "" : ` ${this.style.cssText}`} }`;
  }

  set cssText(_value: string) {}
}

/** A live `@page` rule with declarations and margin rules. */
export class CSSPageRule extends CSSGroupingRule {
  readonly style: CSSStyleDeclaration;
  #selectorText: string;

  private constructor(selectorText: string, initialCssText?: string) {
    super(CSSRule.PAGE_RULE);
    this.#selectorText = selectorText;
    this.style = constructWebIDL<CSSStyleDeclaration>(CSSStyleDeclaration, [this, initialCssText]);
    lockOwnProperties(this, "style");
  }

  get selectorText(): string {
    return this.#selectorText;
  }

  set selectorText(value: string) {
    this.#selectorText = `${value}`.trim();
  }

  override get cssText(): string {
    const contents: string[] = [];
    if (this.style.cssText !== "") contents.push(this.style.cssText);
    for (const child of ruleTree.children(this)) contents.push(child.cssText);
    const selector = this.selectorText === "" ? "" : ` ${this.selectorText}`;
    return `@page${selector} {${contents.length === 0 ? "" : ` ${contents.join(" ")}`} }`;
  }

  set cssText(_value: string) {}
}

/** The allowed descriptors of an anchor positioning fallback rule. */
export class CSSPositionTryDescriptors extends CSSStyleDeclaration {}

// CSS Anchor Positioning defines both camelCase and dashed IDL accessors.
for (const name of [
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "margin-block",
  "margin-block-start",
  "margin-block-end",
  "margin-inline",
  "margin-inline-start",
  "margin-inline-end",
  "inset",
  "top",
  "right",
  "bottom",
  "left",
  "inset-block",
  "inset-block-start",
  "inset-block-end",
  "inset-inline",
  "inset-inline-start",
  "inset-inline-end",
  "width",
  "min-width",
  "max-width",
  "height",
  "min-height",
  "max-height",
  "block-size",
  "min-block-size",
  "max-block-size",
  "inline-size",
  "min-inline-size",
  "max-inline-size",
  "place-self",
  "align-self",
  "justify-self",
  "position-anchor",
  "position-area",
]) {
  const camelCase = name.replace(/-([a-z])/gu, (_match, letter: string) => letter.toUpperCase());
  for (const accessor of new Set([name, camelCase])) {
    Object.defineProperty(CSSPositionTryDescriptors.prototype, accessor, {
      configurable: true,
      enumerable: true,
      get(this: CSSPositionTryDescriptors) {
        return this.getPropertyValue(name);
      },
      set(this: CSSPositionTryDescriptors, value: string) {
        this.setProperty(name, value);
      },
    });
  }
}

/** A named anchor positioning fallback rule. */
export class CSSPositionTryRule extends CSSRule {
  readonly name: string;
  readonly #style: CSSPositionTryDescriptors;

  private constructor(name: string, initialCssText?: string) {
    super(0);
    this.name = name;
    this.#style = constructWebIDL<CSSPositionTryDescriptors>(CSSPositionTryDescriptors, [this, initialCssText]);
    lockOwnProperties(this, "name");
  }

  get style(): CSSPositionTryDescriptors {
    return this.#style;
  }

  set style(cssText: string) {
    this.#style.cssText = `${cssText}`;
  }

  override get cssText(): string {
    return `@position-try ${this.name} {${this.style.cssText === "" ? "" : ` ${this.style.cssText}`} }`;
  }

  set cssText(_value: string) {}
}

function normalizeKeyText(value: string): string | null {
  const parts = value.split(",").map(part => part.trim());
  if (parts.length === 0 || parts.some(part => part === "")) return null;
  const normalized: string[] = [];
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === "from") {
      normalized.push("0%");
      continue;
    }
    if (lower === "to") {
      normalized.push("100%");
      continue;
    }
    const match = lower.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))%$/);
    if (!match) return null;
    const percentage = Number(match[1]);
    if (percentage < 0 || percentage > 100) return null;
    normalized.push(`${percentage}%`);
  }
  return normalized.join(", ");
}

/** One mutable keyframe selector and declaration block. */
export class CSSKeyframeRule extends CSSRule {
  readonly style: CSSStyleDeclaration;
  #keyText: string;

  private constructor(keyText: string, initialCssText?: string) {
    super(CSSRule.KEYFRAME_RULE);
    this.#keyText = normalizeKeyText(keyText) ?? keyText;
    this.style = constructWebIDL<CSSStyleDeclaration>(CSSStyleDeclaration, [this, initialCssText]);
    lockOwnProperties(this, "style");
  }

  get keyText(): string {
    return this.#keyText;
  }

  set keyText(value: string) {
    const normalized = normalizeKeyText(`${value}`);
    if (normalized !== null) this.#keyText = normalized;
  }

  override get cssText(): string {
    return `${this.keyText} {${this.style.cssText === "" ? "" : ` ${this.style.cssText}`} }`;
  }

  set cssText(_value: string) {}
}

/** A mutable `@keyframes` rule. */
export class CSSKeyframesRule extends CSSRule {
  readonly cssRules: CSSRuleList;
  #name: string;

  private constructor(name: string) {
    super(CSSRule.KEYFRAMES_RULE);
    this.#name = name;
    const rules = ruleTree.createChildren(this);
    this.cssRules = constructWebIDL<CSSRuleList>(CSSRuleList, [rules]);
    lockOwnProperties(this, "cssRules");
  }

  get name(): string {
    return this.#name;
  }

  set name(value: string) {
    this.#name = `${value}`;
  }

  get length(): number {
    return this.cssRules.length;
  }

  appendRule(ruleText: string): void {
    requireArguments(arguments.length, 1, "CSSKeyframesRule", "appendRule");
    const parsed = parseKeyframeRule(
      `${ruleText}`,
      ruleDiagnostics.get(this) ?? ignoreDiagnostic,
      ruleResourceBudgets.get(this) ?? defaultResourceBudget,
    );
    if (!parsed) return;
    const rules = ruleTree.children(this);
    const resourceBudget = ruleResourceBudgets.get(this) ?? defaultResourceBudget;
    const insertedCount = assertRuleInsertionBudget(this, parsed, resourceBudget);
    rules.push(parsed);
    attachRuleTree(parsed, this, this.parentStyleSheet);
    adjustSheetRuleCount(this.parentStyleSheet, insertedCount);
  }

  deleteRule(select: string): void {
    requireArguments(arguments.length, 1, "CSSKeyframesRule", "deleteRule");
    const normalized = normalizeKeyText(`${select}`);
    if (normalized === null) return;
    const rules = ruleTree.children(this);
    let index = -1;
    for (let candidate = rules.length - 1; candidate >= 0; candidate -= 1) {
      const rule = rules[candidate];
      if (!(rule instanceof CSSKeyframeRule) || rule.keyText !== normalized) continue;
      index = candidate;
      break;
    }
    if (index === -1) return;
    const [removed] = rules.splice(index, 1);
    if (removed) {
      adjustSheetRuleCount(this.parentStyleSheet, -1);
      attachRuleTree(removed, null, null);
    }
  }

  findRule(select: string): CSSKeyframeRule | null {
    requireArguments(arguments.length, 1, "CSSKeyframesRule", "findRule");
    const normalized = normalizeKeyText(`${select}`);
    if (normalized === null) return null;
    const rules = ruleTree.children(this);
    for (let index = rules.length - 1; index >= 0; index -= 1) {
      const rule = rules[index];
      if (rule instanceof CSSKeyframeRule && rule.keyText === normalized) return rule;
    }
    return null;
  }

  override get cssText(): string {
    const rules = ruleTree.children(this);
    if (rules.length === 0) return `@keyframes ${this.name} { }`;
    return `@keyframes ${this.name} { \n${rules.map(rule => indentRuleText(rule.cssText)).join("\n")}\n}`;
  }

  set cssText(_value: string) {}
}

const counterDescriptorNames = [
  "system",
  "symbols",
  "additive-symbols",
  "negative",
  "prefix",
  "suffix",
  "pad",
  "range",
  "fallback",
  "speak-as",
] as const;

/** A mutable `@counter-style` descriptor rule. */
export class CSSCounterStyleRule extends CSSRule {
  readonly #descriptors = new Map<string, string>();
  #name: string;
  #serializedName: string;

  private constructor(name: string) {
    super(CSSRule.COUNTER_STYLE_RULE);
    const parsed = parseNativeCounterStyleName(
      name,
      currentConstructionResourceBudget(),
    );
    this.#name = parsed?.name ?? name;
    this.#serializedName = parsed?.serialized ?? name;
  }

  get name(): string { return this.#name; }
  set name(value: string) {
    const parsed = parseNativeCounterStyleName(
      `${value}`,
      ruleResourceBudgets.get(this) ?? defaultResourceBudget,
    );
    if (!parsed) return;
    this.#name = parsed.name;
    this.#serializedName = parsed.serialized;
  }

  get system(): string { return this.#get("system"); }
  set system(_value: string) {}
  get symbols(): string { return this.#get("symbols"); }
  set symbols(value: string) { this.#set("symbols", value); }
  get additiveSymbols(): string { return this.#get("additive-symbols"); }
  set additiveSymbols(value: string) { this.#set("additive-symbols", value); }
  get negative(): string { return this.#get("negative"); }
  set negative(value: string) { this.#set("negative", value); }
  get prefix(): string { return this.#get("prefix"); }
  set prefix(value: string) { this.#set("prefix", value); }
  get suffix(): string { return this.#get("suffix"); }
  set suffix(value: string) { this.#set("suffix", value); }
  get range(): string { return this.#get("range"); }
  set range(value: string) { this.#set("range", value); }
  get pad(): string { return this.#get("pad"); }
  set pad(value: string) { this.#set("pad", value); }
  get speakAs(): string { return this.#get("speak-as"); }
  set speakAs(value: string) { this.#set("speak-as", value); }
  get fallback(): string { return this.#get("fallback"); }
  set fallback(value: string) { this.#set("fallback", value); }

  #get(name: string): string {
    return this.#descriptors.get(name) ?? "";
  }

  #set(name: string, value: string): void {
    const text = `${value}`;
    const parsed = parseNativeCounterStyleDescriptor(
      name,
      text,
      ruleResourceBudgets.get(this) ?? defaultResourceBudget,
    );
    if (!parsed) return;
    this.#descriptors.set(name, parsed);
  }

  /** @internal */
  setParsedDescriptor(name: string, value: string): void {
    if (!(counterDescriptorNames as readonly string[]).includes(name)) return;
    this.#descriptors.set(name, value);
  }

  override get cssText(): string {
    const declarations: string[] = [];
    for (const name of counterDescriptorNames) {
      const value = this.#descriptors.get(name);
      if (value !== undefined) declarations.push(`${name}: ${value};`);
    }
    return `@counter-style ${this.#serializedName} {${declarations.length === 0 ? "" : ` ${declarations.join(" ")}`} }`;
  }

  set cssText(_value: string) {}
}

/** A live map exposed by one font-feature-values category. */
export class CSSFontFeatureValuesMap implements Iterable<[string, number[]]> {
  readonly #values = new Map<string, number[]>();
  readonly #serializedNames = new Map<string, string>();

  private constructor() {
    assertInternalConstructor("CSSFontFeatureValuesMap");
  }

  get size(): number {
    return this.#values.size;
  }

  set(featureValueName: string, values: number[]): this {
    requireArguments(arguments.length, 2, "CSSFontFeatureValuesMap", "set");
    const name = `${featureValueName}`;
    const normalized = Array.from(values, value => toUnsignedLong(value));
    this.#values.set(name, normalized);
    this.#serializedNames.set(name, serializeNativeIdentifier(name));
    return this;
  }

  clear(): void {
    this.#values.clear();
    this.#serializedNames.clear();
  }
  delete(name: string): boolean {
    const key = `${name}`;
    this.#serializedNames.delete(key);
    return this.#values.delete(key);
  }
  get(name: string): number[] | undefined {
    const value = this.#values.get(`${name}`);
    return value ? [...value] : undefined;
  }
  has(name: string): boolean { return this.#values.has(`${name}`); }
  entries(): MapIterator<[string, number[]]> {
    return new Map(
      [...this.#values].map(([name, values]) => [name, [...values]]),
    ).entries();
  }
  keys(): MapIterator<string> { return this.#values.keys(); }
  values(): MapIterator<number[]> {
    return new Map(
      [...this.#values].map(([name, values]) => [name, [...values]]),
    ).values();
  }
  forEach(
    callback: (value: number[], key: string, map: CSSFontFeatureValuesMap) => void,
    thisArg?: unknown,
  ): void {
    for (const [name, values] of this.#values) {
      callback.call(thisArg, [...values], name, this);
    }
  }
  [Symbol.iterator](): MapIterator<[string, number[]]> { return this.entries(); }

  /** @internal */
  setParsed(name: string, serializedName: string, values: number[]): void {
    this.#values.set(name, [...values]);
    this.#serializedNames.set(name, serializedName);
  }

  /** @internal */
  serializedEntries(): Array<[string, number[]]> {
    return [...this.#values].map(([name, values]) => [
      this.#serializedNames.get(name) ?? serializeNativeIdentifier(name),
      values,
    ]);
  }
}

const fontFeatureMapNames = [
  "annotation",
  "ornaments",
  "stylistic",
  "swash",
  "character-variant",
  "styleset",
] as const;

/** A mutable `@font-feature-values` rule. */
export class CSSFontFeatureValuesRule extends CSSRule {
  readonly annotation = constructWebIDL<CSSFontFeatureValuesMap>(CSSFontFeatureValuesMap);
  readonly ornaments = constructWebIDL<CSSFontFeatureValuesMap>(CSSFontFeatureValuesMap);
  readonly stylistic = constructWebIDL<CSSFontFeatureValuesMap>(CSSFontFeatureValuesMap);
  readonly swash = constructWebIDL<CSSFontFeatureValuesMap>(CSSFontFeatureValuesMap);
  readonly characterVariant = constructWebIDL<CSSFontFeatureValuesMap>(CSSFontFeatureValuesMap);
  readonly styleset = constructWebIDL<CSSFontFeatureValuesMap>(CSSFontFeatureValuesMap);
  #fontFamily: string;

  private constructor(fontFamily: string) {
    super(CSSRule.FONT_FEATURE_VALUES_RULE);
    this.#fontFamily = fontFamily;
    lockOwnProperties(
      this,
      "annotation",
      "ornaments",
      "stylistic",
      "swash",
      "characterVariant",
      "styleset",
    );
  }

  get fontFamily(): string { return this.#fontFamily; }
  set fontFamily(value: string) {
    this.#fontFamily = serializeNativeFontFamily(`${value}`);
  }

  /** @internal */
  featureMap(name: string): CSSFontFeatureValuesMap | null {
    switch (name) {
      case "annotation": return this.annotation;
      case "ornaments": return this.ornaments;
      case "stylistic": return this.stylistic;
      case "swash": return this.swash;
      case "character-variant": return this.characterVariant;
      case "styleset": return this.styleset;
      default: return null;
    }
  }

  override get cssText(): string {
    const blocks: string[] = [];
    for (const name of fontFeatureMapNames) {
      const map = this.featureMap(name);
      if (!map || map.size === 0) continue;
      const declarations = map.serializedEntries()
        .map(([key, values]) => `${key}:${values.length === 0 ? "" : ` ${values.join(" ")}`};`)
        .join(" ");
      blocks.push(`@${name} { ${declarations} }`);
    }
    return `@font-feature-values ${this.fontFamily} {${blocks.length === 0 ? "" : ` ${blocks.join(" ")}`} }`;
  }

  set cssText(_value: string) {}
}

/** A live style rule with declarations and nested rules. */
export class CSSStyleRule extends CSSGroupingRule {
  readonly style: CSSStyleDeclaration;
  #styleMap: StylePropertyMap | undefined;
  #selectorText: string;

  #namespaces(): string {
    return namespaceText(this.parentStyleSheet);
  }

  private constructor(
    selectorText: string,
    normalized?: typeof normalizedSelectorText,
    initialCssText?: string,
  ) {
    super(CSSRule.STYLE_RULE);
    this.#selectorText = normalized === normalizedSelectorText
      ? selectorText
      : normalizeSelectorText(
        `${selectorText}`,
        currentConstructionResourceBudget(),
      ) ?? `${selectorText}`;
    this.style = constructWebIDL<CSSStyleDeclaration>(CSSStyleDeclaration, [this, initialCssText]);
    lockOwnProperties(this, "style");
  }

  /** The same live typed declaration map on every access. */
  get styleMap(): StylePropertyMap {
    return this.#styleMap ??= createStylePropertyMap(this.style, name =>
      typedDeclarationBlocks.get(this.style)!.authoredPropertyValue(name));
  }

  get selectorText(): string {
    return this.#selectorText;
  }

  set selectorText(value: string) {
    const normalized = normalizeSelectorText(
      `${value}`,
      ruleResourceBudgets.get(this) ?? defaultResourceBudget,
      this.#namespaces(),
    );
    if (normalized === null) return;
    this.#selectorText = normalized;
  }

  override get cssText(): string {
    const declarations = this.style.cssText;
    const children = ruleTree.children(this);
    if (children.length === 0) {
      return declarations === ""
        ? `${this.selectorText} { }`
        : `${this.selectorText} { ${declarations} }`;
    }
    return serializeLineGroupCssText(this, this.selectorText);
  }

  set cssText(_value: string) {}

}

Object.defineProperty(CSSStyleRule.prototype, "styleMap", { enumerable: true });

function parseKeyframeRule(
  ruleText: string,
  reportDiagnostic: ReportDiagnostic,
  resourceBudget: NativeResourceBudget,
): CSSKeyframeRule | null {
  const keyframes = parseNativeRule(`@keyframes sheetom { ${ruleText} }`, resourceBudget);
  if (keyframes?.kind !== "keyframes" || keyframes.children.length !== 1) return null;
  const frame = createRuleFromNative(
    keyframes.children[0]!,
    reportDiagnostic,
    false,
    resourceBudget,
  );
  return frame instanceof CSSKeyframeRule ? frame : null;
}

function replaceKeyframeRules(rule: CSSKeyframesRule, rules: CSSKeyframeRule[]): void {
  ruleTree.replace(rule, rules);
}

function replaceGroupingRules(group: CSSGroupingRule, rules: CSSRule[]): void {
  ruleTree.replace(group, rules);
}

function attachRuleTree(
  rule: CSSRule,
  parentRule: CSSRule | null,
  parentStyleSheet: CSSStyleSheet | null,
): void {
  ruleTree.attach(rule, parentRule, parentStyleSheet);
}

function describeRuleSafe(rule: CSSRule, strict: boolean): RuleSerializationPlan<CSSRule> {
  if (rule instanceof CSSStyleRule) {
    return {
      kind: "block",
      header: rule.selectorText,
      declarations: rule.style.serializeSafe("  ", strict),
      children: ruleTree.children(rule),
    };
  }
  if (rule instanceof CSSNestedDeclarations || rule instanceof CSSFunctionDeclarations) {
    return { kind: "declarations", declarations: rule.style.serializeSafe("", strict) };
  }
  if (
    rule instanceof CSSFontFaceRule ||
    rule instanceof CSSMarginRule ||
    rule instanceof CSSPositionTryRule ||
    rule instanceof CSSKeyframeRule
  ) {
    const blockIndex = rule.cssText.indexOf("{");
    const header = rule.cssText.slice(0, blockIndex).trimEnd();
    return {
      kind: "block",
      header,
      declarations: rule.style.serializeSafe("  ", strict),
    };
  }
  if (rule instanceof CSSKeyframesRule) {
    return {
      kind: "block",
      header: `@keyframes ${rule.name}`,
      children: ruleTree.children(rule),
    };
  }
  if (rule instanceof CSSPageRule) {
    const selector = rule.selectorText === "" ? "" : ` ${rule.selectorText}`;
    return {
      kind: "block",
      header: `@page${selector}`,
      declarations: rule.style.serializeSafe("  ", strict),
      children: ruleTree.children(rule),
    };
  }
  if (rule instanceof CSSApplyStatementRule && rule.getArguments().length === 1 && rule.getArguments()[0] === "") {
    return { kind: "raw", cssText: `@apply ${rule.name}({ });` };
  }
  if (!(rule instanceof CSSGroupingRule)) {
    return { kind: "raw", cssText: rule.cssText };
  }

  return {
    kind: "block",
    header: rule instanceof CSSApplyBlockRule && rule.getArguments().length === 1 && rule.getArguments()[0] === ""
      ? `@apply ${rule.name}({ })` : groupingRuleHeader(rule),
    children: ruleTree.children(rule),
  };
}

function groupingRuleHeader(rule: CSSGroupingRule): string {
  const mixinHeader = mixinRuleHeaders.get(rule);
  if (mixinHeader !== undefined) return mixinHeader;
  if (rule instanceof CSSStyleRule) return rule.selectorText;
  if (rule instanceof CSSFunctionRule) {
    return functionRuleHeaders.get(rule) ?? "@function";
  }
  if (rule instanceof CSSMediaRule) return `@media ${rule.media.mediaText}`;
  if (rule instanceof CSSSupportsRule) return `@supports ${rule.conditionText}`;
  if (rule instanceof CSSContainerRule) return `@container ${rule.conditionText}`;
  if (rule instanceof CSSLayerBlockRule) {
    return `@layer${rule.name === "" ? "" : ` ${rule.name}`}`;
  }
  if (rule instanceof CSSScopeRule) {
    const start = rule.start === null ? "" : ` (${rule.start})`;
    const end = rule.end === null ? "" : ` to (${rule.end})`;
    return `@scope${start}${end}`;
  }
  if (rule instanceof CSSStartingStyleRule) return "@starting-style";

  const blockIndex = rule.cssText.indexOf("{");
  return blockIndex === -1 ? rule.cssText : rule.cssText.slice(0, blockIndex).trimEnd();
}

function parseScopePrelude(
  prelude: string,
  resourceBudget: NativeResourceBudget,
): [string | null, string | null] {
  const parsed = parseNativeScopePrelude(prelude, resourceBudget);
  return parsed ? [parsed.start, parsed.end] : [null, null];
}

function createRuleFromNative(
  description: NativeRuleDescription,
  reportDiagnostic: ReportDiagnostic,
  preserveImports: boolean,
  resourceBudget: NativeResourceBudget,
  parentRule: CSSRule | null = null,
): CSSRule | null {
  return constructWithResourceBudget(() =>
    createRuleTreeFromNative(
      description,
      reportDiagnostic,
      preserveImports,
      resourceBudget,
      parentRule,
    ),
    resourceBudget,
  );
}

function createRuleTreeFromNative(
  description: NativeRuleDescription,
  reportDiagnostic: ReportDiagnostic,
  preserveImports: boolean,
  resourceBudget: NativeResourceBudget,
  parentRule: CSSRule | null,
): CSSRule | null {
  const root = createRuleShellFromNative(
    description,
    reportDiagnostic,
    preserveImports,
    resourceBudget,
  );
  if (!root) return null;
  attachRuleTree(root, parentRule, parentRule?.parentStyleSheet ?? null);

  const pending = [{ description, rule: root }];
  while (pending.length > 0) {
    const current = pending.pop();
    if (
      !current
      || (
        !(current.rule instanceof CSSGroupingRule)
        && !(current.rule instanceof CSSKeyframesRule)
      )
    ) continue;

    const children: CSSRule[] = [];
    const childFrames: { description: NativeRuleDescription; rule: CSSRule }[] = [];
    for (const childDescription of current.description.children) {
      if (isNativeMetadataRule(childDescription)) continue;
      if (!isMixinContextAllowed(childDescription.kind, current.rule)) continue;
      const child = createRuleShellFromNative(
        childDescription,
        reportDiagnostic,
        preserveImports,
        resourceBudget,
      );
      if (!child) continue;
      if ((child instanceof CSSFunctionDeclarations || child instanceof CSSNestedDeclarations)
        && child.style.length === 0) continue;
      if (current.rule instanceof CSSKeyframesRule && !(child instanceof CSSKeyframeRule)) {
        continue;
      }
      children.push(child);
      childFrames.push({ description: childDescription, rule: child });
    }

    if (current.rule instanceof CSSKeyframesRule) {
      replaceKeyframeRules(
        current.rule,
        children.filter((candidate): candidate is CSSKeyframeRule =>
          candidate instanceof CSSKeyframeRule
        ),
      );
    } else {
      replaceGroupingRules(current.rule, children);
    }
    for (let index = childFrames.length - 1; index >= 0; index -= 1) {
      const childFrame = childFrames[index];
      if (childFrame) pending.push(childFrame);
    }
  }

  return root;
}

function isNativeMetadataRule(description: NativeRuleDescription): boolean {
  return description.kind === "function-parameter"
    || description.kind === "mixin-argument"
    || description.kind === "property-descriptor"
    || description.kind === "view-transition-type"
    || description.kind === "layer-name"
    || description.kind === "import-layer"
    || description.kind === "import-supports";
}

function createRuleShellFromNative(
  description: NativeRuleDescription,
  reportDiagnostic: ReportDiagnostic,
  preserveImports: boolean,
  resourceBudget: NativeResourceBudget,
): CSSRule | null {
  let rule: CSSRule;
  switch (description.kind) {
    case "style": {
      const style = constructWebIDL<CSSStyleRule>(CSSStyleRule, [
        description.prelude,
        normalizedSelectorText,
        description.declarations,
      ]);
      rule = style;
      break;
    }
    case "nested-declarations": {
      const nested = constructWebIDL<CSSNestedDeclarations>(CSSNestedDeclarations, [
        description.declarations,
      ]);
      rule = nested;
      break;
    }
    case "function-declarations": {
      const declarations = constructWebIDL<CSSFunctionDeclarations>(CSSFunctionDeclarations, [
        description.declarations,
      ]);
      rule = declarations;
      break;
    }
    case "import": {
      if (!preserveImports) return null;
      rule = constructWebIDL<CSSImportRule>(CSSImportRule, [
        description.prelude,
        description.declarations,
        description.children.find(child => child.kind === "import-layer")?.prelude ?? null,
        description.children.find(child => child.kind === "import-supports")?.prelude ?? null,
      ]);
      break;
    }
    case "font-face": {
      const fontFace = constructWebIDL<CSSFontFaceRule>(CSSFontFaceRule, [
        description.declarations,
      ]);
      rule = fontFace;
      break;
    }
    case "page": {
      const page = constructWebIDL<CSSPageRule>(CSSPageRule, [
        description.prelude,
        description.declarations,
      ]);
      rule = page;
      break;
    }
    case "margin": {
      const margin = constructWebIDL<CSSMarginRule>(CSSMarginRule, [
        description.prelude,
        description.declarations,
      ]);
      rule = margin;
      break;
    }
    case "position-try": {
      const positionTry = constructWebIDL<CSSPositionTryRule>(CSSPositionTryRule, [
        description.prelude,
        description.declarations,
      ]);
      rule = positionTry;
      break;
    }
    case "keyframes": {
      rule = constructWebIDL<CSSKeyframesRule>(CSSKeyframesRule, [description.prelude]);
      break;
    }
    case "keyframe": {
      const keyframe = constructWebIDL<CSSKeyframeRule>(CSSKeyframeRule, [
        description.prelude,
        description.declarations,
      ]);
      rule = keyframe;
      break;
    }
    case "counter-style": {
      const counterStyle = constructWebIDL<CSSCounterStyleRule>(CSSCounterStyleRule, [description.prelude]);
      hydrateCounterStyleDescriptors(
        counterStyle,
        description.declarations,
        resourceBudget,
      );
      rule = counterStyle;
      break;
    }
    case "font-feature-values": {
      const featureValues = constructWebIDL<CSSFontFeatureValuesRule>(
        CSSFontFeatureValuesRule,
        [description.prelude],
      );
      for (const mapDescription of description.children) {
        if (mapDescription.kind !== "font-feature-map") continue;
        const map = featureValues.featureMap(mapDescription.prelude);
        if (!map) continue;
        for (const entry of mapDescription.children) {
          if (entry.kind !== "font-feature-entry") continue;
          const values = entry.declarations === ""
            ? []
            : entry.declarations.split(" ").map(value => Number(value));
          map.setParsed(entry.prelude, entry.cssText, values);
        }
      }
      rule = featureValues;
      break;
    }
    case "property": {
      return constructWebIDL<CSSPropertyRule>(CSSPropertyRule, [
        description.prelude,
        nativeRuleDescriptor(description, "syntax"),
        nativeRuleDescriptor(description, "inherits") === "true",
        nativeRuleDescriptor(description, "initial-value"),
        description.cssText,
      ]);
    }
    case "font-palette-values":
      return constructWebIDL<CSSFontPaletteValuesRule>(CSSFontPaletteValuesRule, [
        description.prelude,
        nativeRuleDescriptor(description, "font-family"),
        nativeRuleDescriptor(description, "base-palette"),
        nativeRuleDescriptor(description, "override-colors"),
        description.cssText,
      ]);
    case "view-transition":
      return constructWebIDL<CSSViewTransitionRule>(CSSViewTransitionRule, [
        nativeRuleDescriptor(description, "navigation"),
        description.children
          .filter(candidate => candidate.kind === "view-transition-type")
          .map(candidate => candidate.prelude),
        description.cssText,
      ]);
    case "function":
    case "mixin": {
      const parameters = description.children
        .filter(candidate => candidate.kind === "function-parameter")
        .map(candidate => {
          const defaultValue = candidate.children.find(
            child => child.kind === "property-descriptor" && child.prelude === "default-value",
          );
          return defaultValue
            ? {
                defaultValue: defaultValue.declarations,
                name: candidate.prelude,
                type: candidate.declarations,
              }
            : {
                name: candidate.prelude,
                type: candidate.declarations,
              };
        });
      rule = description.kind === "mixin"
        ? constructWebIDL<CSSMixinRule>(CSSMixinRule, [description.prelude, parameters])
        : constructWebIDL<CSSFunctionRule>(CSSFunctionRule, [
            description.prelude, parameters, description.declarations,
          ]);
      break;
    }
    case "apply-block":
    case "apply-statement": {
      const arguments_ = description.children.filter(child => child.kind === "mixin-argument");
      const args = arguments_.map(argument => argument.declarations);
      const header = `@apply ${serializeNativeIdentifier(description.prelude)}${args.length
        ? `(${arguments_.map(argument => argument.cssText).join(", ")})` : ""}`;
      rule = description.kind === "apply-block"
        ? constructWebIDL<CSSApplyBlockRule>(CSSApplyBlockRule, [description.prelude, args, header])
        : constructWebIDL<CSSApplyStatementRule>(CSSApplyStatementRule, [description.prelude, args, header]);
      break;
    }
    case "contents-block":
      rule = constructWebIDL<CSSContentsBlockRule>(CSSContentsBlockRule);
      break;
    case "contents-statement":
      rule = constructWebIDL<CSSContentsStatementRule>(CSSContentsStatementRule);
      break;
    case "namespace":
      return constructWebIDL<CSSNamespaceRule>(CSSNamespaceRule, [
        nativeRuleDescriptor(description, "namespace-uri"),
        nativeRuleDescriptor(description, "prefix"),
        description.cssText,
      ]);
    case "media":
      rule = constructWebIDL<CSSMediaRule>(CSSMediaRule, [description.prelude]);
      break;
    case "supports":
      rule = constructWebIDL<CSSSupportsRule>(CSSSupportsRule, [description.prelude]);
      break;
    case "container":
      rule = constructWebIDL<CSSContainerRule>(CSSContainerRule, [description.prelude]);
      break;
    case "layer-block":
      rule = constructWebIDL<CSSLayerBlockRule>(CSSLayerBlockRule, [description.prelude]);
      break;
    case "scope": {
      const [start, end] = parseScopePrelude(description.prelude, resourceBudget);
      rule = constructWebIDL<CSSScopeRule>(CSSScopeRule, [start, end]);
      break;
    }
    case "starting-style":
      rule = constructWebIDL<CSSStartingStyleRule>(CSSStartingStyleRule);
      break;
    case "layer-statement": {
      const names = description.children
        .filter(candidate => candidate.kind === "layer-name")
        .map(candidate => candidate.prelude);
      return constructWebIDL<CSSLayerStatementRule>(CSSLayerStatementRule, [names]);
    }
    default:
      return new CSSGenericRule(
        genericRuleType(description.cssText.match(/^@([^\s{;]+)/u)?.[1] ?? ""),
        description.cssText,
      );
  }

  ruleDiagnostics.set(rule, reportDiagnostic);
  return rule;
}

function nativeRuleDescriptor(description: NativeRuleDescription, name: string): string {
  return description.children
    .find(candidate => candidate.kind === "property-descriptor" && candidate.prelude === name)
    ?.declarations ?? "";
}

function hydrateCounterStyleDescriptors(
  rule: CSSCounterStyleRule,
  declarations: string,
  resourceBudget: NativeResourceBudget,
): void {
  for (const descriptor of parseNativeCounterStyleDescriptors(
    declarations,
    resourceBudget,
  )) {
    rule.setParsedDescriptor(descriptor.name, descriptor.value);
  }
}

function parseStrictRule(
  ruleText: string,
  reportDiagnostic: ReportDiagnostic,
  preserveImports = false,
  parentRule: CSSGroupingRule | null = null,
  resourceBudget: NativeResourceBudget = defaultResourceBudget,
  namespaces = namespaceText(parentRule?.parentStyleSheet ?? null),
): CSSRule | null {
  if (parentRule instanceof CSSPageRule) {
    const page = parseNativeRule(`@page { ${ruleText} }`, resourceBudget);
    if (page?.kind !== "page" || page.children.length !== 1) return null;
    const child = page.children[0];
    if (!child || child.kind !== "margin" || !pageMarginRuleNames.has(child.prelude)) return null;
    return createRuleFromNative(
      child,
      reportDiagnostic,
      preserveImports,
      resourceBudget,
    );
  }
  const description = parseNativeRule(ruleText, resourceBudget)
    ?? (parentRule && hasFunctionAncestor(parentRule)
      ? parseNativeRuleWithErrorRecovery(ruleText, resourceBudget)
      : null);
  if (!description || (description.kind === "import" && !preserveImports)) return null;
  if (!isMixinContextAllowed(description.kind, parentRule)) return null;
  const validSelector = (rule: NativeRuleDescription): boolean => {
    if (rule.kind !== "style" || !rule.prelude.includes("|")) return true;
    const normalized = normalizeNativeSelector(rule.prelude, resourceBudget, namespaces);
    if (normalized === null) return false;
    rule.prelude = normalized;
    return true;
  };
  if (!validSelector(description)) return null;
  const pending = [description];
  while (pending.length) {
    const current = pending.pop()!;
    current.children = current.children.filter(validSelector);
    for (const child of current.children) pending.push(child);
  }
  return createRuleFromNative(
    description,
    reportDiagnostic,
    preserveImports,
    resourceBudget,
    parentRule,
  );
}

function isMixinContextAllowed(kind: string, parent: CSSRule | null): boolean {
  if (!["mixin", "apply-block", "apply-statement", "contents-block", "contents-statement", "private"].includes(kind)) {
    return true;
  }
  let nested = false;
  let mixin = false;
  for (let current = parent; current; current = current.parentRule) {
    if (current instanceof CSSFunctionRule) return false;
    if (current instanceof CSSStyleRule || current instanceof CSSMixinRule) nested = true;
    if (current instanceof CSSMixinRule) mixin = true;
  }
  if (kind === "mixin") return !nested;
  return kind.startsWith("contents-") ? mixin : nested;
}

function hasFunctionAncestor(rule: CSSRule): boolean {
  let current: CSSRule | null = rule;
  while (current) {
    if (current instanceof CSSFunctionRule) return true;
    current = current.parentRule;
  }
  return false;
}

function genericRuleType(name: string): number {
  switch (name.toLowerCase()) {
    case "import":
      return CSSRule.IMPORT_RULE;
    case "media":
      return CSSRule.MEDIA_RULE;
    case "font-face":
      return CSSRule.FONT_FACE_RULE;
    case "page":
      return CSSRule.PAGE_RULE;
    case "keyframes":
    case "-webkit-keyframes":
      return CSSRule.KEYFRAMES_RULE;
    case "namespace":
      return CSSRule.NAMESPACE_RULE;
    case "supports":
      return CSSRule.SUPPORTS_RULE;
    default:
      return 0;
  }
}

function parseStyleSheetRules(
  cssText: string,
  reportDiagnostic: ReportDiagnostic,
  preserveImports: boolean,
  resourceBudget: NativeResourceBudget,
): { rules: CSSRule[]; namespaces: string } {
  let namespaces = "";
  let namespaceRulesAllowed = true;
  const rules: CSSRule[] = [];
  let parsedRuleCount = 0;
  for (const rawRule of scanTopLevelRules(cssText, resourceBudget)) {
    const rule = parseStrictRule(
      rawRule,
      reportDiagnostic,
      preserveImports,
      null,
      resourceBudget,
      namespaces,
    );
    if (rule) {
      if (rule instanceof CSSNamespaceRule) {
        if (!namespaceRulesAllowed) continue;
        namespaces += rule.cssText;
      } else if (!(rule instanceof CSSImportRule)) namespaceRulesAllowed = false;
      parsedRuleCount += ruleForestSize([rule]);
      assertRuleCountBudget(parsedRuleCount, resourceBudget);
      rules.push(rule);
      continue;
    }
    if (!preserveImports) continue;
    const opaque = constructWithResourceBudget(
      () => new CSSOpaqueRule(0, rawRule),
      resourceBudget,
    );
    parsedRuleCount += 1;
    assertRuleCountBudget(parsedRuleCount, resourceBudget);
    rules.push(opaque);
  }

  return { rules, namespaces };
}

const stylesheetConstructionKey = Symbol("StyleSheet construction");

/** Shared stylesheet metadata. Instances are created through CSSStyleSheet. */
export class StyleSheet {
  readonly media: MediaList;
  readonly ownerNode: null = null;
  readonly parentStyleSheet: null = null;
  readonly title: null = null;
  readonly type = "text/css";
  disabled: boolean;

  protected constructor();
  /** @internal */
  protected constructor(options: CSSStyleSheetOptions, resourceBudget: NativeResourceBudget, key: symbol);
  protected constructor(options: CSSStyleSheetOptions = {}, resourceBudget: NativeResourceBudget = defaultResourceBudget, key?: symbol) {
    if (key !== stylesheetConstructionKey) throw new TypeError("Illegal constructor");
    const media = options.media === undefined ? "" : `${options.media}`;
    this.media = constructWithResourceBudget(
      () => constructWebIDL<MediaList>(MediaList, [media]), resourceBudget,
    );
    this.disabled = Boolean(options.disabled);
  }

  get href(): string | null {
    return regularSheetMetadata.get(this)?.href ?? null;
  }
}

/** A mutable, browser-shaped authoring stylesheet. */
export class CSSStyleSheet extends StyleSheet {
  readonly cssRules: CSSRuleList;
  readonly ownerRule: null = null;

  readonly #rules: CSSRule[] = [];
  readonly #diagnostics: SheetOMDiagnostic[] | null;
  readonly #constructedBaseURL: string;

  constructor(options: CSSStyleSheetOptions | null = {}) {
    const normalizedOptions = options ?? {};
    const resourceBudget = normalizeResourceBudget(normalizedOptions.resourceBudget);
    super(normalizedOptions, resourceBudget, stylesheetConstructionKey);
    sheetResourceBudgets.set(this, resourceBudget);
    sheetRuleArrays.set(this, this.#rules);
    sheetRuleCounts.set(this, 0);
    sheetNamespaces.set(this, "");
    this.#diagnostics = Boolean(normalizedOptions.diagnostics) ? [] : null;
    this.#constructedBaseURL = normalizedOptions.baseURL === undefined
      ? "about:blank"
      : `${normalizedOptions.baseURL}`;
    this.cssRules = constructInternally(
      () => constructWebIDL<CSSRuleList>(CSSRuleList, [this.#rules]),
    );
    lockOwnProperties(
      this,
      "cssRules",
      "media",
      "ownerNode",
      "parentStyleSheet",
      "ownerRule",
      "title",
      "type",
    );
  }

  get baseURL(): string {
    return regularSheetMetadata.get(this)?.baseURL ?? this.#constructedBaseURL;
  }

  readonly #reportDiagnostic: ReportDiagnostic = diagnostic => {
    this.#diagnostics?.push(diagnostic);
  };

  insertRule(ruleText: string, index = 0): number {
    requireArguments(arguments.length, 1, "CSSStyleSheet", "insertRule");
    const normalizedIndex = toUnsignedLong(index);
    if (normalizedIndex > this.#rules.length) {
      throw new DOMException("The index is outside the allowed range.", "IndexSizeError");
    }

    const regular = regularSheetMetadata.has(this);
    const resourceBudget = sheetResourceBudgets.get(this) ?? defaultResourceBudget;
    const rule = parseStrictRule(
      `${ruleText}`,
      this.#reportDiagnostic,
      regular,
      null,
      resourceBudget,
      namespaceText(this),
    );
    if (!rule) throw new DOMException("The rule could not be parsed.", "SyntaxError");

    if (rule instanceof CSSNamespaceRule && !permitsNamespaceMutation(this.#rules)) {
      throw new DOMException("Namespace rules cannot change after other rules exist.", "InvalidStateError");
    }
    const precedingRules = this.#rules.slice(0, normalizedIndex);
    const followingRules = this.#rules.slice(normalizedIndex);
    const invalidImportOrder = rule instanceof CSSImportRule
      ? precedingRules.some(candidate => !(candidate instanceof CSSImportRule))
      : followingRules.some(candidate => candidate instanceof CSSImportRule);
    if (invalidImportOrder) {
      throw new DOMException("The rule violates stylesheet ordering.", "HierarchyRequestError");
    }

    const insertedCount = assertRuleInsertionBudget(this, rule, resourceBudget);
    attachRuleTree(rule, null, this);
    this.#rules.splice(normalizedIndex, 0, rule);
    if (rule instanceof CSSNamespaceRule) sheetNamespaces.set(this, namespaceRulesText(this.#rules));
    adjustSheetRuleCount(this, insertedCount);
    return normalizedIndex;
  }

  deleteRule(index: number): void {
    requireArguments(arguments.length, 1, "CSSStyleSheet", "deleteRule");
    const normalizedIndex = toUnsignedLong(index);
    if (normalizedIndex >= this.#rules.length) {
      throw new DOMException("The index is outside the allowed range.", "IndexSizeError");
    }

    if (this.#rules[normalizedIndex] instanceof CSSNamespaceRule && !permitsNamespaceMutation(this.#rules)) {
      throw new DOMException("Namespace rules cannot change while other rules exist.", "InvalidStateError");
    }
    const [removed] = this.#rules.splice(normalizedIndex, 1);
    if (!removed) return;
    if (removed instanceof CSSNamespaceRule) sheetNamespaces.set(this, namespaceRulesText(this.#rules));
    adjustSheetRuleCount(this, -ruleForestSize([removed]));
    attachRuleTree(removed, null, null);
  }

  replaceSync(cssText: string): void {
    requireArguments(arguments.length, 1, "CSSStyleSheet", "replaceSync");
    const { rules: replacement, namespaces } = parseStyleSheetRules(
      `${cssText}`,
      this.#reportDiagnostic,
      regularSheetMetadata.has(this),
      sheetResourceBudgets.get(this) ?? defaultResourceBudget,
    );

    for (const rule of this.#rules) {
      attachRuleTree(rule, null, null);
    }
    sheetNamespaces.set(this, namespaces);
    for (const rule of replacement) attachRuleTree(rule, null, this);

    this.#rules.splice(0, this.#rules.length, ...replacement);
    sheetRuleCounts.set(this, ruleForestSize(replacement));
  }

  async replace(cssText: string): Promise<CSSStyleSheet> {
    requireArguments(arguments.length, 1, "CSSStyleSheet", "replace");
    this.replaceSync(cssText);
    return this;
  }

  /** Serialize current state as reparsable CSS without mutating live objects. */
  serialize(): string {
    return safeSerializer.serializeMany(this.#rules);
  }

  /** Serialize current state only when its CSS semantics can be preserved exactly. */
  serializeStrict(): string {
    return strictSerializer.serializeMany(this.#rules);
  }

  /** Drain opt-in mutation and serialization diagnostics without affecting CSSOM behavior. */
  takeDiagnostics(): SheetOMDiagnostic[] {
    if (!this.#diagnostics) return [];
    return this.#diagnostics.splice(0);
  }
}

/** Forgivingly parse an existing regular stylesheet without loading imports. */
export function parseStyleSheet(
  cssText: string,
  options: ParseStyleSheetOptions = {},
): CSSStyleSheet {
  const sheet = new CSSStyleSheet(options);
  const href = options.href ?? null;
  regularSheetMetadata.set(sheet, {
    href,
    baseURL: options.baseURL ?? href ?? "about:blank",
  });
  sheet.replaceSync(`${cssText}`);
  return sheet;
}
