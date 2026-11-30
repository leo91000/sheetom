import { engineBinding } from "../default-engine-binding.js";
import { rethrowResourceBudgetError } from "../resource-budget.js";

type Token = readonly [
  kind: "identifier" | "dimension" | "function" | "number" | "percentage" | "url" | "space" | "comment" |
    "open" | "close" | "comma" | "delimiter" | "other",
  raw: string,
  name?: string,
];

export type Component = {
  token: Token;
  contents?: Component[];
  closing?: string;
};

function expectedClose(token: Token): string {
  if (token[0] === "function" || token[1] === "(") return ")";
  return token[1] === "[" ? "]" : "}";
}

const tokenKinds = {
  i: "identifier", d: "dimension", f: "function", n: "number", p: "percentage", u: "url",
  s: "space", c: "comment", "(": "open", ")": "close", ",": "comma", "=": "delimiter", "?": "other",
} as const;

function* decodeTokens(encoded: string): IterableIterator<Token> {
  let position = 0;
  function field(): string {
    const separator = encoded.indexOf(":", position);
    const length = Number(encoded.slice(position, separator));
    position = separator + 1 + length;
    return encoded.slice(separator + 1, position);
  }
  while (position < encoded.length) {
    const code = encoded[position++] as keyof typeof tokenKinds;
    const kind = tokenKinds[code];
    const raw = field();
    if (code === "i" || code === "d" || code === "f") yield [kind, raw, field()];
    else yield [kind, raw];
  }
}

export function tokenizeValue(source: string): Component[] {
  let tokens: string;
  try {
    tokens = engineBinding.typedValueTokens(source);
  } catch (error) {
    rethrowResourceBudgetError(error);
    throw error;
  }
  const value: Component[] = [];
  const stack: Component[] = [];
  for (const token of decodeTokens(tokens)) {
    const last = stack.at(-1);
    if (token[0] === "close" && last && token[1] === expectedClose(last.token)) {
      last.closing = token[1];
      stack.pop();
      continue;
    }
    const component: Component = { token };
    (last?.contents ?? value).push(component);
    if (token[0] === "function" || token[0] === "open") {
      component.contents = [];
      stack.push(component);
    }
  }
  return value;
}

export function significant(component: Component): boolean {
  return component.token[0] !== "space" && component.token[0] !== "comment";
}

export function serializeComponents(components: readonly Component[]): string {
  let css = "";
  const stack: (Component | string)[] = [...components].reverse();
  while (stack.length) {
    const component = stack.pop()!;
    if (typeof component === "string") {
      css += component;
      continue;
    }
    css += component.token[1];
    if (component.contents) {
      if (component.closing) stack.push(component.closing);
      for (let i = component.contents.length - 1; i >= 0; i -= 1) stack.push(component.contents[i]!);
    }
  }
  return css;
}

export function splitComponents(components: readonly Component[]): Component[][] {
  const groups: Component[][] = [[]];
  for (const component of components) {
    if (component.token[0] === "comma") groups.push([]);
    else groups.at(-1)!.push(component);
  }
  return groups;
}

export function trimComponents(components: readonly Component[]): readonly Component[] {
  let begin = 0;
  let end = components.length;
  while (begin < end && !significant(components[begin]!)) begin += 1;
  while (end > begin && !significant(components[end - 1]!)) end -= 1;
  return components.slice(begin, end);
}
