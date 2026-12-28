import assert from "node:assert/strict";
import { test } from "vitest";
import * as api from "../src/index.js";
import { assertAuthoringRoundTrip } from "../scripts/css-authoring-roundtrip.ts";

test("position-visibility preserves independent anchor conditions in canonical order", () => {
  const property = "position-visibility";
  const sheet = new api.CSSStyleSheet();
  sheet.replaceSync(".card { position-visibility: anchor-valid; }");
  const rule = sheet.cssRules[0];
  assert.ok(rule instanceof api.CSSStyleRule);
  const { style } = rule;
  assert.equal(style.positionVisibility, "anchor-valid");
  for (const [value, expected] of [
    ["anchor-visible", "anchor-visible"],
    ["no-overflow ANCHOR-VALID", "anchor-valid no-overflow"],
    [String.raw`no-overflow anchor-\76 isible anchor-valid`, "anchor-valid anchor-visible no-overflow"],
    ["no-overflow anchors-visible", "anchors-visible no-overflow"],
    ["anchors-visible anchor-valid", "anchor-valid anchors-visible"],
  ] as const) {
    assert.ok(api.CSS.supports(property, value), value);
    assert.ok(api.CSS.supports(`(${property}: ${value})`), value);
    style.setProperty(property, value, "important");
    assert.equal(style.positionVisibility, expected);
    assert.equal(style.getPropertyPriority(property), "important");
    const before = style.cssText;
    for (const invalid of ["anchor-valid always", "anchor-visible anchor-visible",
      "anchor-visible anchors-visible", "anchor-valid anchor-valid", "anchor-valid, no-overflow",
      "no-overflow no-overflow", "anchor-invalid"]) {
      assert.equal(api.CSS.supports(property, invalid), false, invalid);
      style.positionVisibility = invalid;
      assert.equal(style.cssText, before, invalid);
    }
    const reparsed = new api.CSSStyleSheet();
    reparsed.replaceSync(sheet.serializeStrict());
    assertAuthoringRoundTrip(api, sheet, reparsed);
    assert.equal(style.removeProperty(property), expected);
  }
});

test("view transition descriptors keep the last valid values and a frozen type list", () => {
  const sheet = new api.CSSStyleSheet();
  const rules = sheet.cssRules;
  sheet.insertRule(String.raw`@view-transition {
    navigation: auto; navigation: bogus; navigation: none !important;
    types: foo\ bar Fade; types: ; types: slide NoNe; types: slide -\75 a-test;
  }`);
  const rule = rules[0];
  assert.ok(rule instanceof api.CSSViewTransitionRule);
  assert.equal(rule.navigation, "auto");
  assert.deepEqual(rule.types, ["foo bar", "Fade"]);
  assert.ok(Object.isFrozen(rule.types));
  assert.equal(rule.types, rule.types);
  assert.equal(Reflect.set(rule, "navigation", "none"), false);
  assert.equal(Reflect.set(rule, "types", []), false);
  assert.throws(() => sheet.insertRule("@view-transition invalid {}", 0), { name: "SyntaxError" });
  assert.equal(rules[0], rule);
  assert.equal(rule.cssText, String.raw`@view-transition { navigation: auto; types: foo\ bar Fade; }`);
  const reparsed = new api.CSSStyleSheet();
  reparsed.replaceSync(sheet.serializeStrict());
  assertAuthoringRoundTrip(api, sheet, reparsed);
  sheet.replaceSync("@view-transition { types: before; types: NONE; }");
  assert.equal(rule.parentStyleSheet, null);
  const replacement = rules[0];
  assert.ok(replacement instanceof api.CSSViewTransitionRule);
  assert.equal(replacement.navigation, "");
  assert.deepEqual(replacement.types, []);
  assert.equal(replacement.cssText, "@view-transition { types: none; }");
});

test("decoration insets preserve pairs, priority and typed calculations", () => {
  const name = "text-decoration-inset";
  const sheet = new api.CSSStyleSheet();
  sheet.replaceSync("u { text-decoration-inset: 0; }");
  const rule = sheet.cssRules[0];
  assert.ok(rule instanceof api.CSSStyleRule);
  const { style } = rule;
  assert.equal(style.textDecorationInset, "0px");
  for (const [input, expected] of [
    ["AUTO", "auto"], ["-1em 4%", "-1em 4%"], ["1px 1px", "1px"],
    ["calc(2% + 1px)", "calc(2% + 1px)"], ["calc(1px + 2px)", "calc(3px)"],
    ["random(property-scoped, 1px, 2px)", "random(ua-text-decoration-inset, 1px, 2px)"],
  ] as const) {
    assert.ok(api.CSS.supports(name, input));
    style.setProperty(name, input, "important");
    assert.equal(style.textDecorationInset, expected);
    assert.equal(style.getPropertyPriority(name), "important");
    const before = style.cssText;
    for (const bad of ["auto auto", "auto 2px", "2px auto", "1", "1px 2px 3px", "calc(1s)", "calc(1)"]) {
      assert.equal(api.CSS.supports(name, bad), false, bad);
      style.textDecorationInset = bad;
      assert.equal(style.cssText, before, bad);
    }
    const copy = new api.CSSStyleSheet();
    copy.replaceSync(sheet.serializeStrict());
    assertAuthoringRoundTrip(api, sheet, copy);
    assert.equal(style.removeProperty(name), expected);
  }
});

test("scoped random keys resolve at the authored shorthand before expansion", () => {
  const sheet = new api.CSSStyleSheet();
  sheet.replaceSync(".a { margin: random(property-scoped, 1px, 2px) random(property-index-scoped, 3px, 4px); }");
  const rule = sheet.cssRules[0];
  assert.ok(rule instanceof api.CSSStyleRule);
  const { style } = rule;
  assert.equal(style.marginTop, "random(ua-margin, 1px, 2px)");
  assert.equal(style.marginBottom, style.marginTop);
  assert.equal(style.marginRight, "random(ua-margin-2, 3px, 4px)");
  assert.equal(style.marginLeft, style.marginRight);
  style.width = String.raw`random(PROPERTY-\73 coped element-scoped --Size, 1px, 2px)`;
  assert.equal(style.width, "random(--Size element-scoped ua-width, 1px, 2px)");
  const before = style.cssText;
  for (const bad of ["property-scoped property-index-scoped", "property-scoped property-scoped",
    "property-index-scoped property-index-scoped", "auto property-scoped", "property-scoped ua-other"]) {
    const value = `random(${bad}, 1px, 2px)`;
    assert.equal(api.CSS.supports("width", value), false, value);
    style.width = value;
    assert.equal(style.cssText, before);
  }
  const copy = new api.CSSStyleSheet();
  copy.replaceSync(sheet.serializeStrict());
  assertAuthoringRoundTrip(api, sheet, copy);
});

test("at-rule queries require a supported at-keyword and compose with selector queries", () => {
  const condition = String.raw`at-rule(@M\65 dia) and selector(li::before::marker)`;
  assert.ok(api.CSS.supports(condition));
  assert.ok(api.CSS.supports("not at-rule(@unknown)"));
  for (const body of ["", "media", "@media screen", "@unknown", "@font-face; font-family", "@media, @page"]) {
    assert.equal(api.CSS.supports(`at-rule(${body})`), false, body);
  }
  const sheet = new api.CSSStyleSheet();
  sheet.insertRule("@supports at-rule(@font-face) { li::after::marker { color: red; } }");
  const group = sheet.cssRules[0];
  assert.ok(group instanceof api.CSSSupportsRule);
  assert.equal(group.conditionText, "at-rule(@font-face)");
  const rule = group.cssRules[0];
  assert.ok(rule instanceof api.CSSStyleRule);
  for (const bad of ["li:marker", "li::marker()", "li::marker::marker", "li::first-line::marker", "li::marker:hover"]) {
    assert.equal(api.CSS.supports(`selector(${bad})`), false, bad);
    rule.selectorText = bad;
    assert.equal(rule.selectorText, "li::after::marker");
    assert.throws(() => group.insertRule(`${bad} {}`), { name: "SyntaxError" });
    assert.equal(group.cssRules[0], rule);
  }
  const copy = new api.CSSStyleSheet();
  copy.replaceSync(sheet.serializeStrict());
  assertAuthoringRoundTrip(api, sheet, copy);
});

test("font metric overrides are descriptors with atomic invalid writes", () => {
  const sheet = new api.CSSStyleSheet();
  sheet.replaceSync("@font-face { font-family: Test; }");
  const rule = sheet.cssRules[0];
  assert.ok(rule instanceof api.CSSFontFaceRule);
  const { style } = rule;
  for (const name of ["ascent-override", "descent-override", "line-gap-override"]) {
    assert.equal(api.CSS.supports(name, "25%"), false);
    style.setProperty(name, "25%");
    assert.equal(style.getPropertyValue(name), "25%");
    for (const bad of ["-1%", "1px", "10% 20%"]) {
      style.setProperty(name, bad);
      assert.equal(style.getPropertyValue(name), "25%");
    }
    style.setProperty(name, "normal");
    assert.equal(style.getPropertyValue(name), "normal");
  }
  const copy = new api.CSSStyleSheet();
  copy.replaceSync(sheet.serializeStrict());
  assertAuthoringRoundTrip(api, sheet, copy);
});

test("SVG dash lists reject direct negatives atomically and retain typed calculations", () => {
  const name = "stroke-dasharray";
  const sheet = new api.CSSStyleSheet();
  sheet.replaceSync("path { stroke-dashoffset: -3px; stroke-dasharray: none; stroke-dasharray: 1 -2; }");
  const rule = sheet.cssRules[0];
  assert.ok(rule instanceof api.CSSStyleRule);
  const { style } = rule;
  assert.equal(style.strokeDasharray, "none");
  assert.equal(style.strokeDashoffset, "-3px");
  for (const [input, expected] of [
    ["1 2px, 3%", "1, 2px, 3%"],
    ["calc(-1px) 2", "calc(-1px), 2"],
    ["calc(2% + 1px) 1", "calc(2% + 1px), 1"],
    ["1, calc(1 + 1)", "1, calc(2)"],
  ] as const) {
    assert.ok(api.CSS.supports(name, input));
    style.setProperty(name, input, "important");
    assert.equal(style.strokeDasharray, expected);
    const before = style.cssText;
    for (const invalid of ["-1 2", "1 -2", "1px, -2px", "2, 1 -3%", "1,,2", "1, calc(2s)", "none 1"]) {
      assert.equal(api.CSS.supports(name, invalid), false, invalid);
      assert.equal(api.CSS.supports(`(${name}: ${invalid})`), false, invalid);
      style.strokeDasharray = invalid;
      assert.equal(style.cssText, before, invalid);
      assert.equal(style.getPropertyPriority(name), "important");
    }
    const reparsed = new api.CSSStyleSheet();
    reparsed.replaceSync(sheet.serializeStrict());
    assertAuthoringRoundTrip(api, sheet, reparsed);
    assert.equal(style.removeProperty(name), expected);
  }
});
