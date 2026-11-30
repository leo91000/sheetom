import type {
  EngineBinding,
  EngineDeclarationStateHandle,
  EngineMutationOutcome,
} from "../../../src/internal/engine-binding.js";
import { validateEngineBindingIdentity } from "../../../src/internal/engine-binding.js";
import { createWasmBindings } from "./sheetom_wasm_factory.js";

type BudgetArguments = [number, number, number, number, number];

interface GeneratedDeclarationState {
  readonly length: number;
  readonly cssText: string;
  item(index: number): string;
  authoredPropertyValue(name: string): string | undefined;
  getPropertyValue(name: string): string;
  getPropertyPriority(name: string): string;
  setProperty(
    name: string,
    value: string,
    priority: string,
    reservedNestingDepth?: number,
  ): string;
  applyMutations(
    kinds: readonly number[],
    properties: readonly string[],
    values: readonly string[],
    priorities: readonly string[],
    reservedNestingDepth?: number,
  ): string[];
  removeProperty(name: string): string;
  replaceCssText(source: string, reservedNestingDepth?: number): void;
  serializeFormatted(safe: boolean, indent: string, separator: string): string;
  serializeFormattedResilient(safe: boolean, indent: string, separator: string): string[];
  free(): void;
}

interface WasmGlueModule {
  engineAbiIdentity(): string;
  normalizeMedia(source: string, ...budget: BudgetArguments): string;
  typedValueTokens(source: string): string;
  serializeTypedFragments(fragments: string): string;
  normalizeSelector(source: string, namespaces: string, ...budget: BudgetArguments): string;
  normalizeSupports(source: string, ...budget: BudgetArguments): string;
  supportsCss(source: string, value?: string): boolean;
  parseContainerPreludeJson(source: string, ...budget: BudgetArguments): string;
  parseCounterStyleDescriptorValue(
    name: string,
    value: string,
    ...budget: BudgetArguments
  ): string | undefined;
  parseCounterStyleDescriptorsJson(source: string, ...budget: BudgetArguments): string;
  parseCounterStyleNameJson(source: string, ...budget: BudgetArguments): string | undefined;
  parseRecoveredRuleTreeJson(source: string, ...budget: BudgetArguments): string;
  parseRecoveredSingleRuleTreeJson(source: string, ...budget: BudgetArguments): string;
  parseStylesheetTreeJson(
    source: string,
    errorRecovery: boolean,
    ...budget: BudgetArguments
  ): string;
  parseScopePreludeJson(source: string, ...budget: BudgetArguments): string;
  scanTopLevelRulesJson(source: string, ...budget: BudgetArguments): string;
  serializeFontFamilyValue(value: string): string;
  serializeIdentifierValue(value: string): string;
  WasmDeclarationState: new (
    context: "style" | "font-face" | "function" | "position-try",
    ...arguments_: [...BudgetArguments, initialCssText?: string]
  ) => GeneratedDeclarationState;
}

export type SheetOMWasmSource = URL | Response | ArrayBuffer | WebAssembly.Module;

export class SheetOMWasmBindingError extends Error {
  readonly code:
    | "SHEETOM_WASM_INITIALIZATION_FAILED"
    | "SHEETOM_WASM_SOURCE_INVALID"
    | "SHEETOM_WASM_TRAP";

  constructor(
    code: SheetOMWasmBindingError["code"],
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "SheetOMWasmBindingError";
    this.code = code;
  }
}

export async function initializeWasmEngineBinding(
  source: SheetOMWasmSource,
  onTrap: (error: SheetOMWasmBindingError) => void,
): Promise<EngineBinding> {
  assertWasmSource(source);

  let glue: WasmGlueModule;
  try {
    glue = await createWasmBindings(source) as WasmGlueModule;
  } catch (cause) {
    throw new SheetOMWasmBindingError(
      "SHEETOM_WASM_INITIALIZATION_FAILED",
      "SheetOM could not initialize the WebAssembly engine.",
      { cause },
    );
  }

  let poisoned: SheetOMWasmBindingError | undefined;
  const guard = <Result>(operation: () => Result): Result => {
    if (poisoned) throw poisoned;
    try {
      return operation();
    } catch (cause) {
      if (!(cause instanceof WebAssembly.RuntimeError)) throw cause;
      poisoned = new SheetOMWasmBindingError(
        "SHEETOM_WASM_TRAP",
        "SheetOM stopped a trapped WebAssembly engine instance.",
        { cause },
      );
      onTrap(poisoned);
      throw poisoned;
    }
  };

  const finalizer = new FinalizationRegistry<GeneratedDeclarationState>(state => {
    try {
      state.free();
    } catch {
      // Finalizers are best-effort cleanup and never alter observable state.
    }
  });

  const binding: EngineBinding = {
    typedValueTokens: sourceValue => guard(() => glue.typedValueTokens(sourceValue)),
    serializeTypedFragments: fragments => guard(() => glue.serializeTypedFragments(fragments)),
    engineAbiIdentity: () => guard(() => glue.engineAbiIdentity()),
    normalizeMedia: (sourceValue, ...budget) => guard(
      () => glue.normalizeMedia(sourceValue, ...budget),
    ),
    normalizeSelector: (sourceValue, namespaces, ...budget) => guard(
      () => glue.normalizeSelector(sourceValue, namespaces, ...budget),
    ),
    supportsCss: (sourceValue, value) => guard(() => glue.supportsCss(sourceValue, value)),
    normalizeSupports: (sourceValue, ...budget) => guard(
      () => glue.normalizeSupports(sourceValue, ...budget),
    ),
    parseContainerPreludeJson: (sourceValue, ...budget) => guard(
      () => glue.parseContainerPreludeJson(sourceValue, ...budget),
    ),
    parseCounterStyleDescriptorValue: (name, value, ...budget) => guard(
      () => glue.parseCounterStyleDescriptorValue(name, value, ...budget) ?? null,
    ),
    parseCounterStyleDescriptorsJson: (sourceValue, ...budget) => guard(
      () => glue.parseCounterStyleDescriptorsJson(sourceValue, ...budget),
    ),
    parseCounterStyleNameJson: (sourceValue, ...budget) => guard(
      () => glue.parseCounterStyleNameJson(sourceValue, ...budget) ?? null,
    ),
    serializeIdentifierValue: value => guard(() => glue.serializeIdentifierValue(value)),
    serializeFontFamilyValue: value => guard(() => glue.serializeFontFamilyValue(value)),
    createDeclarationState: (context = "style", ...arguments_) => {
      const state = guard(() => new glue.WasmDeclarationState(context, ...arguments_));
      const handle = declarationStateHandle(state, guard);
      finalizer.register(handle, state);
      return handle;
    },
    parseRecoveredRuleTreeJson: (sourceValue, ...budget) => guard(
      () => glue.parseRecoveredRuleTreeJson(sourceValue, ...budget),
    ),
    parseRecoveredSingleRuleTreeJson: (sourceValue, ...budget) => guard(
      () => glue.parseRecoveredSingleRuleTreeJson(sourceValue, ...budget),
    ),
    parseStylesheetTreeJson: (sourceValue, errorRecovery, ...budget) => guard(
      () => glue.parseStylesheetTreeJson(sourceValue, errorRecovery, ...budget),
    ),
    parseScopePreludeJson: (sourceValue, ...budget) => guard(
      () => glue.parseScopePreludeJson(sourceValue, ...budget),
    ),
    scanTopLevelRulesJson: (sourceValue, ...budget) => guard(
      () => glue.scanTopLevelRulesJson(sourceValue, ...budget),
    ),
  };
  const identity = binding.engineAbiIdentity();
  validateEngineBindingIdentity({ engineAbiIdentity: () => identity });
  return binding;
}

function declarationStateHandle(
  state: GeneratedDeclarationState,
  guard: <Result>(operation: () => Result) => Result,
): EngineDeclarationStateHandle {
  return {
    get length() {
      return guard(() => state.length);
    },
    get cssText() {
      return guard(() => state.cssText);
    },
    item: index => guard(() => state.item(index)),
    authoredPropertyValue: name => guard(() => state.authoredPropertyValue(name) ?? null),
    getPropertyValue: name => guard(() => state.getPropertyValue(name)),
    getPropertyPriority: name => guard(() => state.getPropertyPriority(name)),
    setProperty: (name, value, priority, reservedNestingDepth) => guard(
      () => state.setProperty(
        name,
        value,
        priority,
        reservedNestingDepth,
      ) as EngineMutationOutcome,
    ),
    applyMutations: (kinds, properties, values, priorities, reservedNestingDepth) => guard(
      () => state.applyMutations(
        kinds,
        properties,
        values,
        priorities,
        reservedNestingDepth,
      ),
    ),
    removeProperty: name => guard(() => state.removeProperty(name)),
    replaceCssText: (source, reservedNestingDepth) => guard(
      () => state.replaceCssText(source, reservedNestingDepth),
    ),
    serializeFormatted: (safe, indent, separator) => guard(
      () => state.serializeFormatted(safe, indent, separator),
    ),
    serializeFormattedResilient: (safe, indent, separator) => guard(
      () => state.serializeFormattedResilient(safe, indent, separator),
    ),
  };
}

function assertWasmSource(source: unknown): asserts source is SheetOMWasmSource {
  if (
    (typeof URL === "function" && source instanceof URL)
    || (typeof Response === "function" && source instanceof Response)
    || source instanceof ArrayBuffer
    || source instanceof WebAssembly.Module
  ) return;
  throw new SheetOMWasmBindingError(
    "SHEETOM_WASM_SOURCE_INVALID",
    "WebAssembly source must be a URL, Response, ArrayBuffer, or WebAssembly.Module.",
  );
}
