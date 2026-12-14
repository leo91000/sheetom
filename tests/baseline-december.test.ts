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
