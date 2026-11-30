import assert from "node:assert/strict";
import { test } from "vitest";
import * as api from "../src/index.js";
import { assertAuthoringRoundTrip } from "../scripts/css-authoring-roundtrip.ts";

test("typed numeric factories preserve value, unit, dimension and serialization", () => {
  const length = api.CSS.cm(2.54);
  assert.ok(length instanceof api.CSSUnitValue);
  assert.ok(length instanceof api.CSSNumericValue);
  assert.ok(length instanceof api.CSSStyleValue);
  assert.equal(length.value, 2.54);
  assert.equal(length.unit, "cm");
  assert.deepEqual(length.type(), { length: 1 });
  assert.equal(length.to("PX").value, 96);
  assert.throws(() => length.to("s"), TypeError);
  length.value = 1.23456789;
  assert.equal(String(length), "1.23457cm");
  assert.throws(() => { length.value = Infinity; }, TypeError);
  assert.equal(length.value, 1.23456789);
  assert.equal(String(api.CSS.Hz(3)), "3hz");
  assert.equal(String(api.CSS.percent(10)), "10%");
  assert.equal(String(api.CSS.cqw(1)), "1cqw");
});

test("typed math preserves units, authoring structure and percentage hints", () => {
  const length = api.CSS.px(1);
  const sum = length.add(api.CSS.percent(3));
  assert.ok(sum instanceof api.CSSMathSum);
  assert.equal(sum.operator, "sum");
  assert.deepEqual(sum.type(), { length: 1, percentHint: "length" });
  assert.equal(String(sum), "calc(1px + 3%)");
  assert.equal(sum.values.length, 2);
  assert.deepEqual([...sum.values.keys()], [0, 1]);
  assert.equal(sum.values[0], length);
  assert.deepEqual([...sum.values].map(String), ["1px", "3%"]);
  assert.equal(length.add(api.CSS.px(3)).to("px").value, 4);
  assert.equal(length.min(api.CSS.px(3)).to("px").value, 1);
  assert.equal(length.max(api.CSS.px(3)).to("px").value, 3);
  assert.equal(String(length.sub(api.CSS.em(3))), "calc(1px + -3em)");
  assert.equal(String(length.div(api.CSS.s(2))), "calc(1px / 2s)");
  assert.deepEqual(length.mul(api.CSS.px(2)).type(), { length: 2 });
  assert.throws(() => length.add(api.CSS.s(2)), TypeError);
  assert.throws(() => length.div(0), RangeError);
  assert.equal(String(api.CSSNumericValue.parse("calc(infinity)").to("number")), "infinity");
  assert.equal(String(api.CSSNumericValue.parse("calc(1px / 0)").to("px")), "infinity * 1px");
  assert.equal(String(api.CSSNumericValue.parse("calc(infinity)").toSum()), "calc(infinity)");
  assert.ok(length.equals(api.CSS.px(1)));
  assert.ok(!length.equals(api.CSS.cm(1)));
  assert.deepEqual([...length.toSum("px", "em").values].map(String), ["1px", "0em"]);

  const clamp = new api.CSSMathClamp(api.CSS.px(1), api.CSS.percent(3), api.CSS.px(10));
  assert.equal(clamp.operator, "clamp");
  assert.equal(String(clamp.lower), "1px");
  assert.equal(String(clamp.value), "3%");
  assert.equal(String(clamp.upper), "10px");
  assert.equal(String(clamp), "clamp(1px, 3%, 10px)");
  assert.equal(new api.CSSMathInvert(length).value, length);
  assert.equal(new api.CSSMathNegate(length).value, length);
});

test("numeric parsing handles escaped units, arithmetic, nested functions and invalid types", () => {
  for (const [source, expected] of [
    [" 1PX ", "1px"],
    ["1e2cm", "100cm"],
    ["1p\\78", "1px"],
    ["calc(1px + 3%)", "calc(1px + 3%)"],
    ["calc(1px + 2px)", "calc(3px)"],
    ["calc(1px * 2px)", "calc(1px * 2px)"],
    ["calc(1px / 1s)", "calc(1px / 1s)"],
    ["calc(pi)", "calc(3.14159)"],
    ["calc(infinity)", "calc(infinity)"],
    ["calc(1px / 0)", "calc(infinity * 1px)"],
    ["min(1s, 2s)", "1s"],
    ["max(1s, 2s)", "2s"],
    ["clamp(1s, 2s, 3s)", "2s"],
  ] as const) assert.equal(String(api.CSSNumericValue.parse(source)), expected, source);
  for (const source of ["foo", "1xyz", "1px 2px", "calc(1px+ 2px)", "calc(1s + 2px)", "clamp(1s, 2s)", "var(--x)"]) {
    assert.throws(() => api.CSSNumericValue.parse(source), SyntaxError, source);
  }
});

test("keyword and unparsed values preserve WebIDL mutation and token boundaries", () => {
  const keyword = new api.CSSKeywordValue("a b");
  assert.equal(String(keyword), "a\\ b");
  assert.throws(() => { keyword.value = ""; }, TypeError);
  assert.equal(keyword.value, "a b");

  const fallback = new api.CSSUnparsedValue([" 10px"]);
  const reference = new api.CSSVariableReferenceValue("--x", fallback);
  const value = new api.CSSUnparsedValue(["a", reference, "b"]);
  assert.equal(String(value), "a/**/var(--x, 10px)b");
  assert.equal(reference.fallback, fallback);
  assert.throws(() => { reference.variable = "x"; }, TypeError);
  reference.variable = "--next";
  value[2] = "c";
  value[3] = "d";
  assert.equal(value.length, 4);
  assert.equal(String(value), "a/**/var(--next, 10px)c/**/d");
  assert.throws(() => { value[5] = "e"; }, RangeError);
  assert.equal(Reflect.deleteProperty(value, "0"), false);
  assert.deepEqual([...value.keys()], [0, 1, 2, 3]);
  assert.equal(String(new api.CSSUnparsedValue(["é", "--😀"])), "é/**/--😀");
  const escaped = api.CSSStyleValue.parse("--😀", "var(--名, 🔴)");
  assert.ok(escaped instanceof api.CSSUnparsedValue);
  assert.ok(escaped[0] instanceof api.CSSVariableReferenceValue);
  assert.equal(escaped[0].variable, "--名");
  assert.equal(String(escaped), "var(--名, 🔴)");
});

test("declared StylePropertyMap is live and applies mutations atomically", () => {
  const sheet = new api.CSSStyleSheet();
  sheet.replaceSync(".a { width: 1in; animation-duration: 1s, 200ms; --accent: var(--base, red); }");
  const rule = sheet.cssRules[0];
  assert.ok(rule instanceof api.CSSStyleRule);
  const map = rule.styleMap;
  assert.equal(rule.styleMap, map);
  assert.ok(map instanceof api.StylePropertyMap);
  assert.ok(map instanceof api.StylePropertyMapReadOnly);
  assert.equal(String(map.get("WIDTH")), "1in");
  assert.deepEqual(map.getAll("animation-duration").map(String), ["1s", "200ms"]);
  const accent = map.get("--accent");
  assert.ok(accent instanceof api.CSSUnparsedValue);
  assert.ok(accent[0] instanceof api.CSSVariableReferenceValue);
  assert.equal(String(accent), "var(--base, red)");
  assert.equal(map.size, 3);
  assert.deepEqual([...map.keys()], ["width", "animation-duration", "--accent"]);
  assert.equal(map.has("color"), false);
  assert.throws(() => map.get("nonexistent-property"), TypeError);
  assert.throws(() => map.set("width", api.CSS.s(2)), TypeError);
  assert.equal(String(map.get("width")), "1in");
  rule.style.setProperty("width", "2px", "important");
  map.set("width", api.CSS.px(12));
  assert.equal(rule.style.width, "12px");
  assert.equal(rule.style.getPropertyPriority("width"), "");
  map.append("animation-duration", api.CSS.s(3));
  assert.deepEqual(map.getAll("animation-duration").map(String), ["1s", "200ms", "3s"]);
  assert.throws(() => map.append("width", api.CSS.px(4)), TypeError);
  assert.throws(() => map.append("width"), TypeError);
  assert.throws(() => map.has("--"), TypeError);
  const reparsed = new api.CSSStyleSheet();
  reparsed.replaceSync(sheet.serializeStrict());
  assertAuthoringRoundTrip(api, sheet, reparsed);
  map.delete("--accent");
  assert.equal(rule.style.getPropertyValue("--accent"), "");
  map.clear();
  assert.equal(rule.style.length, 0);
  assert.equal(map.size, 0);
});

test("CSSStyleValue parses declared syntax and rejects invalid values", () => {
  assert.equal(String(api.CSSStyleValue.parse("width", "10px")), "10px");
  assert.deepEqual(api.CSSStyleValue.parseAll("animation-duration", "1s, 200ms").map(String), ["1s", "200ms"]);
  assert.ok(api.CSSStyleValue.parse("background-image", 'url("x.png")') instanceof api.CSSImageValue);
  assert.ok(api.CSSStyleValue.parse("color", "inherit") instanceof api.CSSKeywordValue);
  assert.ok(api.CSSStyleValue.parse("color", "var(--x)") instanceof api.CSSUnparsedValue);
  assert.throws(() => api.CSSStyleValue.parse("width", "2s"), TypeError);
});

test("typed transform components preserve authored state and expose context-free matrices", () => {
  const sheet = new api.CSSStyleSheet();
  sheet.replaceSync(".a { transform: translateX(10px) scale(2); }");
  const rule = sheet.cssRules[0];
  assert.ok(rule instanceof api.CSSStyleRule);
  const transform = rule.styleMap.get("transform");
  assert.ok(transform instanceof api.CSSTransformValue);
  assert.equal(String(transform), "translate(10px, 0px) scale(2, 2)");
  assert.deepEqual([...transform.keys()], [0, 1]);
  assert.equal(transform.is2D, true);
  const translate = transform[0];
  assert.ok(translate instanceof api.CSSTranslate);
  assert.ok(transform[1] instanceof api.CSSScale);
  assert.equal(transform.toMatrix().m41, 10);
  assert.equal(transform.toMatrix().m11, 2);
  assert.throws(() => { translate.z = api.CSS.percent(10); }, TypeError);
  assert.equal(String(translate.z), "0px");
  translate.x = api.CSS.percent(10);
  assert.throws(() => transform.toMatrix(), TypeError);
  translate.x = api.CSS.px(20);
  rule.styleMap.set("transform", transform);
  assert.equal(rule.styleMap.get("transform")?.toString(), "translate(20px, 0px) scale(2, 2)");

  const rotate = new api.CSSRotate(api.CSS.deg(30));
  assert.equal(String(rotate), "rotate(30deg)");
  rotate.is2D = false;
  assert.equal(String(rotate), "rotate3d(0, 0, 1, 30deg)");
  assert.equal(String(new api.CSSSkew(api.CSS.deg(10), api.CSS.deg(0))), "skew(10deg)");
  assert.equal(String(new api.CSSSkewX(api.CSS.deg(5))), "skewX(5deg)");
  assert.equal(String(new api.CSSSkewY(api.CSS.deg(5))), "skewY(5deg)");
  assert.equal(String(new api.CSSPerspective("none")), "perspective(none)");

  const matrixList = api.CSSStyleValue.parse("transform", "matrix(1, 0, 0, 1, 4, 5)");
  assert.ok(matrixList instanceof api.CSSTransformValue);
  const matrix = matrixList[0];
  assert.ok(matrix instanceof api.CSSMatrixComponent);
  matrix.matrix.e = 25;
  assert.equal(matrix.toMatrix().m41, 25);
  assert.equal(String(matrix), "matrix(1, 0, 0, 1, 25, 5)");
});
