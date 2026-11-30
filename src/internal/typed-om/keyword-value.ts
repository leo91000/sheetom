import { toUsvString } from "./usv-string.js";
import { engineBinding } from "../default-engine-binding.js";
import { CSSStyleValue, registerStyleValue } from "./style-value.js";

/** A CSS identifier that can be used as an authored value. */
export class CSSKeywordValue extends CSSStyleValue {
  #value: string;

  constructor(value: string) {
    super();
    if (arguments.length === 0) throw new TypeError("CSSKeywordValue requires a value");
    this.#value = keyword(value);
    registerStyleValue(this, () => engineBinding.serializeIdentifierValue(this.#value));
  }

  get value(): string { return this.#value; }
  set value(input: string) { this.#value = keyword(input); }
}

function keyword(input: string): string {
  const value = toUsvString(input);
  if (value === "") throw new TypeError("A CSS keyword cannot be empty");
  return value;
}

Object.defineProperty(CSSKeywordValue.prototype, "value", { enumerable: true });
Object.defineProperty(CSSKeywordValue.prototype, Symbol.toStringTag, { value: "CSSKeywordValue", configurable: true });
