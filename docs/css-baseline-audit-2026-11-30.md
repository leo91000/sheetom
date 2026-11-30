# CSS Baseline audit for 30 November 2026

The cutoff is **2026-11-30**. The official npm registry returned
**web-features 3.48.0**, at revision
`b8cb4bc7b06b6aa59811435bfdf72f9f19b6ddae`. The archive matches registry
integrity `sha512-DGylVu/cuMJuumL5O4q7dwzid9aV8Hhtth/JXuc7WU5jZAwPpBRnhcypfIqNzwDgsoCNaTkrLdmT89eveubOUQ==`.
The extracted `data.json` has SHA-256
`ccfca2877781df5caf625bff530195ff64f34d67ed52c3ec122da68d501590b3`.
The audit started from SheetOM main `46655f2599092ff4da706755f268bed5ba88fe84`.
[WebDX source revision](https://github.com/web-platform-dx/web-features/commit/b8cb4bc7b06b6aa59811435bfdf72f9f19b6ddae) ·
[npm archive](https://registry.npmjs.org/web-features/-/web-features-3.48.0.tgz) ·
[Browser Compatibility Data 8.1.11](https://github.com/mdn/browser-compat-data/tree/v8.1.11)

## Inventory

Compared with the [23 November audit](css-baseline-audit-2026-11-23.md), the
snapshot adds 206 eligible Newly Available records across four newly eligible
families and three previously eligible families. No eligible branch was
withdrawn or promoted to Widely Available. Retained eligible families keep
their specification links. The snapshot includes 338 families, 4,721 unique
keys, 4,237 eligible records, and 484 deferred records. The coverage map
assigns 2,905 eligible records to 617 authoring surfaces, 1,138 to DOM or
evaluation, and records 194 authoring gaps.

| Family | Newly eligible branches | Disposition at the audited commit |
| --- | --- | --- |
| Media state pseudo-classes | All seven records for `:buffering`, `:muted`, `:paused`, `:playing`, `:seeking`, `:stalled`, and `:volume-locked` | Existing native and WASM support queries, selector mutation, invalid-write atomicity, and serialization pass with Firefox 153 as the oracle. Media state and selector matching are evaluation. [Selectors Level 4](https://drafts.csswg.org/selectors-4/#resource-pseudos). |
| Random numeric values | The `random()` root and its `auto`, `<dashed-ident>`, `element-scoped`, and `fixed` keys | Five authoring gaps. Both published backends reject a valid scoped declaration and preserve the previous value. Chromium 159 accepts it and exposes the sharing key, endpoints, and authored priority. Random sampling and element lookup are evaluation. [CSS Values and Units Level 5](https://drafts.csswg.org/css-values-5/#random). |
| CSS Typed OM | 128 records | 126 declared/standalone authoring gaps cover `CSSStyleRule.styleMap`, property-map operations, value parsing and serialization, typed numeric and math objects, transform values and components, image values, keywords, and unparsed values. Published native and WASM lack `styleMap` and `CSSStyleValue`; Chromium 159 and WebKit 27.2 expose them. `Element.computedStyleMap()` and `HTMLElement.attributeStyleMap` require browser evaluation or DOM attachment. [CSS Typed OM Level 1](https://drafts.css-houdini.org/css-typed-om-1/). |
| CSS numeric factories | 63 named `CSS` factory methods | Standalone authoring API gaps. Both SheetOM backends lack `CSS.px`. Chromium 159 provides it and produces a typed, mutable `CSSUnitValue`. [Numeric factory functions](https://drafts.css-houdini.org/css-typed-om-1/#numeric-factory). |
| MathML and SVG | `MathMLElement.attributeStyleMap` and `SVGElement.attributeStyleMap` | DOM attachment. [MathML Core](https://w3c.github.io/mathml-core/) · [SVG 2](https://w3c.github.io/svgwg/svg2-draft/). |
| Writing mode | `css.properties.writing-mode.vertical_oriented_table_cells` | Table cell orientation is layout. The existing `writing-mode` grammar is exercised by the Webref property profile. [CSS Writing Modes Level 4](https://drafts.csswg.org/css-writing-modes-4/#block-flow). |

The `random()` family is partially Baseline. Its two property-scope keywords
remain ineligible. Four CSS math constructor records are undated and ineligible.
WebDX also adds the undated `flow-start-flow-end` family and changes undated
records for mixins, overflow overlay, and scroll-axis-lock. None qualifies at
this cutoff. The pinned custom function and mixin experiments remain separate
from Baseline eligibility. The previously recorded September authoring gaps
remain closed by their existing regression contracts.

## Executed evidence

Fresh npm installs of `sheetom@0.4.4` and `@sheetom/wasm@0.4.4` passed the
maintained installed-package runner. Both backends passed 36 modern authoring
contracts and depths 256, 1024, and 4,000. Browser comparison passed 713 authoring
probes, 12,587 support checks, and 264 escape checks per backend. The native
and WASM Webref runs each passed 11,858 cases across 667 properties. npm
verified registry signatures and attestations for all three installed packages.
The dated inventory and coverage map were regenerated and checked against the
official archive.

## Typed random value implementation

The dated authoring map now links all five eligible `random()` branches to
executable probes. The new code preserves a typed function in length, number,
percentage, integer, time, angle, and color channel contexts. Both backends
preserve explicit keys, implicit sharing through shorthand expansion, range
steps, declaration priority, and rejected-write atomicity. The default key
uses a stable lexical index, including after serialization. The current probes
do not cover every property grammar. For example, `color-mix()` weights still
require their own contextual calculation representation.

Chromium 159.0.8154.6 is the positive oracle from the project's locked
Playwright dependency. The earlier Chromium oracles retain their existing
probe assignments. Firefox 153 remains the oracle for media selectors.
Local candidate builds pass 38 shared contracts and depth 256, 1024, and
4,000 on each backend. The browser gate passes 728 authored-state probes,
12,602 support queries, and 264 escape checks per backend. The Webref
ratchet passes 11,858 cases per backend with zero divergence. The optimized
WASM assembly measures 4,578,818 raw bytes and 1,347,192 gzip bytes.

The 189 standalone and declared Typed OM records remain open in the coverage
map. [ADR 0196](adr/0196-preserve-random-sharing-in-authored-calculations.md)
records the random value and oracle decisions.

## CSS Typed OM authoring implementation

The declared `styleMap` shares the existing rule's declaration state. The
public Typed OM values support numeric factories, compatible unit conversion
and calculations, keyword values, token sequences with variable fallbacks,
images, and transform components. Authored percentages and relative lengths
are retained. Matrix conversion uses context-free numeric units.

The Chromium 159.0.8154.6 comparison covers all 63 factory methods, numeric
types and errors, stylesheet-backed map writes and iteration, variable token
boundaries, Unicode, and transform state and matrix conversion. Both native
and WASM pass 45 shared authoring contracts, the 728 existing declaration and
selector probes, 12,602 support checks, and 264 escape checks. The typed token
bridge and installed WASM engine remain within the existing byte budgets.
The coverage map now assigns 3,099 eligible records to 646 authoring surfaces.
The 1,138 DOM and evaluation records and the 484 deferred records retain
their dispositions. [ADR 0197](adr/0197-reify-typed-om-from-owned-css-syntax.md)
records the reification and host decisions.

## Dynamic color-mix weights

The follow-up preserves percentage-valued `random()` weights in
`color-mix()`, including mixes used as relative color origins. A leading
weight is serialized after its color. A numeric or length-valued weight
is rejected without changing the authored declaration. The Chromium
comparison and shared runtime contract exercise both authoring contexts
and semantic reparse.

On the 0.5.0 implementation base, the combined candidate passes 46 shared
contracts on each backend. The browser runner passes 730 declaration and
selector probes and 12,604 support queries per backend, along with the
Typed OM comparison. Its WASM binary measures 4,585,626 raw bytes and
1,349,952 gzip bytes.
