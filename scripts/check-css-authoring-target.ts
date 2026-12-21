import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium, firefox } from "playwright-oracle";
import { chromium as consumerChromium } from "playwright";
import { chromium as baselineChromium } from "playwright-baseline";
import target from "../compatibility/css-feature-target.json" with { type: "json" };
import { observeTypedOM } from "./observe-typed-om.ts";
import corpus from "../compatibility/css-authoring-probes.json" with { type: "json" };
import propertyCorpus from "../compatibility/webref-property-branches.json" with { type: "json" };
import { assertAuthoringRoundTrip, snapshotAuthoringRule as snapshotRule } from "./css-authoring-roundtrip.ts";

import { loadValidationBackend } from "./validation-backend.ts";

const requestedBackend = process.argv.find(argument => argument.startsWith("--backend="))?.slice(10);
assert.ok(requestedBackend === undefined || ["native", "wasm"].includes(requestedBackend));
const backends = [];
if (requestedBackend !== "wasm") backends.push(["native", await loadValidationBackend("native")]);
if (requestedBackend !== "native") backends.push(["wasm", await loadValidationBackend("wasm")]);
// This function is also executed verbatim in Chromium. Snapshots cover authored
// state, invalid-mutation atomicity, parentage, and live collection identity.

function observe(api, probe, createRegularSheet = api.parseStyleSheet) {
  const sheet = probe.kind === "import" ? createRegularSheet(probe.value) : new api.CSSStyleSheet();
  const snapshots = [];
  let declarationContract;
  if (probe.kind === "import") {
    const rule = sheet.cssRules[0];
    if (rule?.constructor.name === "CSSImportRule") {
      const media = rule.media;
      snapshots.push(snapshotRule(rule));
      rule.media.mediaText = "print";
      const supportsUnchanged = !Reflect.set(rule, "supportsText", "display: invalid");
      let errorName;
      try { sheet.insertRule(probe.invalidValue, sheet.cssRules.length); }
      catch (error) { errorName = error.name; }
      snapshots.push({ errorName, supportsUnchanged, sameMedia: rule.media === media, state: snapshotRule(rule) });
    }
  }
  else if (probe.kind === "rule") {
    sheet.replaceSync(probe.value);
    const rule = sheet.cssRules[0];
    if (rule?.constructor.name === "CSSViewTransitionRule") {
      const types = rule.types;
      snapshots.push(snapshotRule(rule));
      const readOnly = !Reflect.set(rule, "navigation", "none") && !Reflect.set(rule, "types", []);
      let errorName;
      try { sheet.insertRule(probe.invalidValue, 0); }
      catch (error) { errorName = error.name; }
      snapshots.push({ readOnly, frozen: Object.isFrozen(types), sameTypes: types === rule.types,
        errorName, state: snapshotRule(rule) });
    }
    if (rule?.constructor.name === "CSSContainerRule") {
      const children = rule.cssRules;
      rule.insertRule(".inserted { outline: auto; }", children.length);
      snapshots.push(snapshotRule(rule));
      let errorName;
      try { rule.insertRule("@container none {}", 0); }
      catch (error) { errorName = error.name; }
      snapshots.push({ errorName, sameList: rule.cssRules === children, state: snapshotRule(rule) });
      rule.deleteRule(children.length - 1);
    }
  }
  else {
    const initial = probe.initialDeclaration ?? (probe.invalidValue === undefined ? "color: blue;" : "outline: auto;");
    sheet.replaceSync(`.probe { ${initial} }`);
    const rule = sheet.cssRules[0];
    const original = rule.style.cssText;
    if (probe.kind === "selector") rule.selectorText = probe.value;
    else rule.style.setProperty(probe.property, probe.value, "important");
    snapshots.push(snapshotRule(rule));
    const written = rule.style.cssText;
    if (probe.kind === "selector") rule.selectorText = probe.invalidValue ?? ":not(";
    else rule.style.setProperty(probe.property, probe.invalidValue ?? `${probe.value}; color: green`, "important");
    snapshots.push(snapshotRule(rule));
    if (probe.kind === "declaration" && probe.invalidValue !== undefined) {
      const style = rule.style;
      declarationContract = {
        accepted: api.CSS.supports(probe.property, probe.value)
          && written !== original && style.getPropertyPriority(probe.property) === "important",
        rejected: !api.CSS.supports(probe.property, probe.invalidValue),
        atomic: style.cssText === written,
        removed: false,
      };
      style.removeProperty(probe.property);
      declarationContract.removed = style.cssText === original;
    }
  }
  snapshots.push(Array.from(sheet.cssRules, snapshotRule));
  const list = sheet.cssRules;
  if (sheet.cssRules.length) {
    const rule = sheet.cssRules[sheet.cssRules.length - 1];
    const attached = rule.parentStyleSheet === sheet && rule.parentRule === null;
    sheet.deleteRule(sheet.cssRules.length - 1);
    snapshots.push({ attached, detached: rule.parentStyleSheet === null, sameList: sheet.cssRules === list });
  }
  return { snapshots, declarationContract };
}
const browser = await chromium.launch();
const mediaBrowser = await firefox.launch();
const baselineBrowser = await baselineChromium.launch();
const consumerBrowser = await consumerChromium.launch();
try {
  assert.equal(browser.version(), "151.0.7922.34", "Review the pinned browser version before advancing evidence");
  const page = await browser.newPage();
  const mediaPage = await mediaBrowser.newPage();
  const baselinePage = await baselineBrowser.newPage();
  const consumerPage = await consumerBrowser.newPage();
  const references = { "baseline-chromium": baselinePage, firefox: mediaPage, "consumer-chromium": consumerPage };
  assert.equal(baselineBrowser.version(), "153.0.8010.12", "Review the alpha oracle before advancing evidence");
  assert.equal(mediaBrowser.version(), "153.0", "Review the media selector oracle before advancing evidence");
  const mismatches = [];
  const factoryNames = target.features.find(feature => feature.id === "numeric-factory-functions").branches
    .filter(branch => branch.eligible).map(branch => branch.key.slice("api.CSS.".length, -"_static".length));
  const expectedTypedOM = await consumerPage.evaluate(({ source, factoryNames }) =>
    (0, eval)(`(${source})`)(globalThis, factoryNames), { source: observeTypedOM.toString(), factoryNames });
  for (const [backend, api] of backends) {
    const actual = observeTypedOM(api, factoryNames);
    try { assert.deepEqual(actual, expectedTypedOM); }
    catch { mismatches.push({ id: "typed-om", backend, actual, expected: expectedTypedOM }); }
  }

  const evaluator = `(function () { const snapshotRule = ${snapshotRule.toString()}; return ${observe.toString()}; })()`;
  for (const probe of corpus.probes) {
    const reference = probe.oracle ? references[probe.oracle] : page;
    const expected = await reference.evaluate(({ evaluator, probe }) => {
      if (probe.kind !== "import") return (0, eval)(`(${evaluator})`)(globalThis, probe);
      const element = document.createElement("style");
      document.head.append(element);
      try {
        return (0, eval)(`(${evaluator})`)(globalThis, probe, source => {
          element.sheet.insertRule(source, 0);
          return element.sheet;
        });
      } finally {
        element.remove();
      }
    }, { evaluator, probe });
    if (expected.declarationContract && Object.values(expected.declarationContract).includes(false)) {
      mismatches.push({ id: probe.id, oracle: probe.oracle ?? "chromium", declarationContract: expected.declarationContract });
    }
    for (const [backend, api] of backends) {
      const actual = observe(api, probe);
      try { assert.deepEqual(actual, expected); } catch { mismatches.push({ id: probe.id, backend, actual, expected }); }
      const source = probe.kind === "rule" || probe.kind === "import" ? probe.value
        : probe.kind === "selector" ? `${probe.value} { color: red; }` : `.probe { ${probe.property}: ${probe.value}; }`;
      const parse = probe.kind === "import" ? api.parseStyleSheet : css => {
        const sheet = new api.CSSStyleSheet();
        sheet.replaceSync(css);
        return sheet;
      };
      const sheet = parse(source);
      const serialized = sheet.serializeStrict();
      const reparse = parse(serialized);
      try {
        assertAuthoringRoundTrip(api, sheet, reparse, snapshotRule);
      } catch {
        mismatches.push({ id: probe.id, backend, roundTripState: {
          before: Array.from(sheet.cssRules, snapshotRule),
          after: Array.from(reparse.cssRules, snapshotRule),
          serialized,
        } });
      }
      try { assert.equal(reparse.serializeStrict(), serialized); } catch { mismatches.push({ id: probe.id, backend, roundTrip: serialized }); }
    }
  }
  const declarations = corpus.probes.filter(probe => probe.kind === "declaration").map(probe => [probe.property, probe.value]).concat(propertyCorpus.profiles.flatMap(profile => profile.properties.flatMap(property => profile.samples.map(sample => [property, sample.input]))));
  const conditions = ["color: red", "(color: red !important)", "not (color:red;)", "not(color:red)", "not (invalid:value)", "(color:red) and (width:1px) or (height:1px)", "(color:red) and", "(color:red) trailing", "(color:red) or (width:invalid)", ...corpus.probes.filter(p => p.kind === "selector").map(p => `selector(${p.value})`), "selector(:is(div, :unknown))", "selector(:lang(en, fr))", "not (unknown(\"bad\nstring\"))", "not (color: red])", "selector(div, p)", "selector(:unknown)", ...["woff", "woff2", "truetype", "opentype", "collection", "svg", "embedded-opentype", "unknown"].map(name => `font-format(${name})`), ...["features-opentype", "features-aat", "features-graphite", "variations", "palettes", "color-colrv0", "color-colrv1", "color-sbix", "color-cbdt", "color-svg", "incremental", "unknown"].map(name => `font-tech(${name})`)];
  conditions.push(...[
    "@media", "@font-face", "@page", "@top-left", "@property", "@layer", "@supports", "@container",
    "@scope", "@keyframes", "@-webkit-keyframes", "@starting-style", "@position-try", "@view-transition",
    "@function", "@counter-style", "@import", "@namespace", "@font-palette-values", "@font-feature-values",
    "@stylistic", "@styleset", "@character-variant", "@swash", "@ornaments", "@annotation",
    "@historical-forms", "@unknown", "media", "@media screen", "@font-face; font-family",
  ].map(value => `at-rule(${value})`));
  for (const depth of [80, 4000]) for (const selector of [":is(.a)", ":not(.a)", ":has(> .a)", ":is(.a, :unknown)", ":has(:has(.a))", ":nth-child(2n of .a)", ":where([data-x=odd])"]) conditions.push(`selector(${":is(".repeat(depth)}${selector}${")".repeat(depth)})`);
  const expectedSupports = await page.evaluate(({ declarations, conditions }) => [...declarations.map(([p, v]) => CSS.supports(p, v)), ...conditions.map(c => CSS.supports(c))], { declarations, conditions });
  // Use the recorded browser for each Webref override, including all
  // permutations generated from the property grammar.
  for (const [property, version] of Object.entries(propertyCorpus.baseline.chromiumOverrides)) {
    assert.equal(consumerBrowser.version(), version, property);
    const cases = declarations.flatMap(([name, value], index) => name === property ? [{ index, value }] : []);
    const results = await consumerPage.evaluate(({ property, cases }) =>
      cases.map(({ value }) => CSS.supports(property, value)), { property, cases });
    cases.forEach(({ index }, i) => { expectedSupports[index] = results[i]; });
  }
  // Keep the established Firefox oracle for media selectors.
  for (const probe of corpus.probes.filter(p => p.oracle === "firefox" && p.kind === "selector")) {
    const condition = `selector(${probe.value})`;
    const index = conditions.indexOf(condition);
    expectedSupports[declarations.length + index] = await mediaPage.evaluate(value => CSS.supports(value), condition);
  }
  // New declarations use the same explicitly selected oracle as their state probes.
  const declarationProbes = corpus.probes.filter(p => p.kind === "declaration");
  for (const [index, probe] of declarationProbes.entries()) {
    if (!probe.oracle) continue;
    expectedSupports[index] = await references[probe.oracle].evaluate(({ property, value }) => CSS.supports(property, value), probe);
  }
  for (const [backend, api] of backends) {
    const actual = [...declarations.map(([p, v]) => api.CSS.supports(p, v)), ...conditions.map(c => api.CSS.supports(c))];
    for (let i = 0; i < actual.length; i++) if (actual[i] !== expectedSupports[i]) mismatches.push({ backend, supports: i < declarations.length ? declarations[i] : conditions[i - declarations.length], actual: actual[i], expected: expectedSupports[i] });
  }
  const identifiers = [...Array.from({ length: 256 }, (_, index) => String.fromCharCode(index)), "-", "-0x", "123", "é🐕", "\uD800", "\uDC00", "a\uD800b", "--name"];
  const expectedEscapes = await page.evaluate(values => values.map(value => CSS.escape(value)), identifiers);
  for (const [, api] of backends) assert.deepEqual(identifiers.map(value => api.CSS.escape(value)), expectedEscapes);
  const report = { browser: browser.version(), baselineBrowser: baselineBrowser.version(), mediaSelectorBrowser: mediaBrowser.version(), consumerChromiumBrowser: consumerBrowser.version(), typedOMNumericFactories: factoryNames.length, probes: corpus.probes.length, supportsChecksPerBackend: expectedSupports.length, escapeChecksPerBackend: identifiers.length, mismatches };
  const reportPath = process.argv.find(argument => argument.startsWith("--report="))?.slice(9) ?? new URL("../target/css-authoring-target-report.json", import.meta.url);
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ ...report, mismatches: mismatches.length }));
  assert.equal(mismatches.length, 0, `See ${reportPath}`);
} finally { await browser.close(); await mediaBrowser.close(); await baselineBrowser.close(); await consumerBrowser.close(); }
