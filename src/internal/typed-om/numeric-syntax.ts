import { type Component, significant, splitComponents, tokenizeValue, trimComponents } from "./css-tokens.js";

export type NumericSyntax =
  | { kind: "unit"; value: number; unit: string }
  | { kind: "constant"; name: "pi" | "e" | "infinity" | "-infinity" | "nan" }
  | {
    kind: "calculation";
    operator: "calc" | "sum" | "subtract" | "multiply" | "divide" | "min" | "max" | "clamp";
    operands: NumericSyntax[];
  };

const decimal = /^[+-]?(?:\d*\.\d+|\d+)(?:[eE][+-]?\d+)?/u;

function invalid(): never {
  throw new SyntaxError("Invalid CSS numeric syntax");
}

function parseAtom(atom: Component, context: boolean, depth: number): NumericSyntax {
  if (depth >= 256) invalid();
  const [kind, raw, name] = atom.token;
  if (kind === "number" || kind === "dimension" || kind === "percentage") {
    const unit = kind === "number" ? "number" : kind === "percentage" ? "percent" : name!.toLowerCase();
    const value = Number(decimal.exec(raw)?.[0]);
    if (!Number.isFinite(value)) invalid();
    return { kind: "unit", unit, value };
  }
  const functionName = name?.toLowerCase();
  if (context && kind === "identifier") {
    switch (functionName) {
      case "pi": case "e": case "infinity": case "-infinity": case "nan":
        return { kind: "constant", name: functionName };
    }
  }
  if (context && kind === "open" && raw === "(") {
    return parseMath(atom.contents!, depth + 1);
  }
  if (kind === "function") {
    switch (functionName) {
      case "calc":
        return { kind: "calculation", operator: "calc", operands: [parseMath(atom.contents!, depth + 1)] };
      case "min": case "max": case "clamp": {
        const operands = splitComponents(atom.contents!).map(group => parseMath(group, depth + 1));
        if (functionName === "clamp" && operands.length !== 3) invalid();
        return { kind: "calculation", operator: functionName, operands };
      }
    }
  }
  return invalid();
}

function parseMath(components: readonly Component[], depth: number): NumericSyntax {
  let index = 0;
  function spacing(): boolean {
    let space = false;
    while (index < components.length && !significant(components[index]!)) {
      space ||= components[index]!.token[0] === "space";
      index += 1;
    }
    return space;
  }
  function atom(): NumericSyntax {
    spacing();
    const next = components[index++];
    return next === undefined ? invalid() : parseAtom(next, true, depth);
  }
  function expression(product: boolean): NumericSyntax {
    const operands = [product ? atom() : expression(true)];
    while (index < components.length) {
      const previous = index;
      const leadingSpace = spacing();
      const token = components[index]?.token;
      const operator = token?.[0] === "delimiter" ? token[1] : undefined;
      if (product ? operator !== "*" && operator !== "/" : operator !== "+" && operator !== "-") {
        index = previous;
        break;
      }
      index += 1;
      if (!product && (!leadingSpace || !spacing())) invalid();
      const operand = product ? atom() : expression(true);
      operands.push(operator === "/" ? { kind: "calculation", operator: "divide", operands: [operand] }
        : operator === "-" ? { kind: "calculation", operator: "subtract", operands: [operand] } : operand);
    }
    return operands.length === 1 ? operands[0]!
      : { kind: "calculation", operator: product ? "multiply" : "sum", operands };
  }
  const syntax = expression(false);
  spacing();
  if (index !== components.length) invalid();
  return syntax;
}

export function parseNumericSyntax(source: string): NumericSyntax {
  const components = trimComponents(tokenizeValue(source));
  if (components.length !== 1) invalid();
  return parseAtom(components[0]!, false, 0);
}
