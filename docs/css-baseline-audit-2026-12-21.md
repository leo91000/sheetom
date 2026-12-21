# CSS Baseline audit for 21 December 2026

Cutoff **2026-12-21** on SheetOM main `830b45a3438eb30493be8447b07aa563dfc6120a`.
The official [web-features 3.51.0 archive](https://registry.npmjs.org/web-features/-/web-features-3.51.0.tgz)
matches npm integrity
`sha512-cQ5ukSa2VlHO8aUog12K4oEJhAZwDLSI8yyD+7ig/f6wDDmf8MzbJbpjTga0O22LGuWJ1/EkMkH5Q+8bTdlfrg==`.
The extracted data.json SHA-256 is
`a9a628dadd5a907cbe2265e5563b0ce56b8825254a642c76d93c6d0da634b620`.
Sources include [WebDX revision 975f1b58](https://github.com/web-platform-dx/web-features/commit/975f1b58c18121726925b6fd9a7f8fa8cd0cd1dd)
and [Browser Compatibility Data 8.1.14](https://github.com/mdn/browser-compat-data/tree/v8.1.14).

## Inventory and scope

Since [14 December](css-baseline-audit-2026-12-14.md), 52 Newly Available
and six Widely Available records entered. Thirteen moved from low to high.
No eligible record left and no retained specification link changed.
The [target](../compatibility/css-feature-target.json) now contains 346
families and 4,749 keys. Of 4,298 eligible records, 894 are Newly Available
and 3,404 are Widely Available. The [coverage map](../compatibility/css-authoring-coverage.json)
assigns 3,160 records to 653 authoring surfaces and 1,138 to DOM or
evaluation. Individual dates admit both inset branches even though the
family lacks an overall Baseline date.

| Changed keys | Count | Evidence and scope |
| --- | ---: | --- |
| [Typed attr()](https://drafts.csswg.org/css-values-5/#attr-notation) | 14 | The type function and angle, color, custom-ident, ident, image, integer, length, length-percentage, number, percentage, resolution, string and time. Existing substitution grammar preserves each. The ident branch uses literal alternatives such as `block \| none` per [syntax components](https://drafts.csswg.org/css-values-5/#typedef-syntax-component). Attribute lookup is evaluation. |
| [Font metric overrides](https://drafts.csswg.org/css-fonts-4/#font-metrics-override-desc) | 6 | Existing `@font-face` ascent, descent and line-gap override descriptors accept normal and percentages, rejecting invalid mutations. The three FontFace API members are outside stylesheet state. |
| [Hyphenation limits](https://drafts.csswg.org/css-text-4/#hyphenate-char-limits) | 2 | Existing `hyphenate-limit-chars` and `auto` grammar covers mixed integer and automatic limits. |
| [Marker](https://drafts.csswg.org/css-pseudo-4/#marker-pseudo) | 2 | Corrected generated-item selectors and invalid writes. Animation and transition execution is outside scope. |
| [Masks](https://drafts.csswg.org/css-masking-1/#positioned-masks) | 6 | Corrected to high. Existing mask-clip and mask-origin lists preserve border-box, padding-box and content-box. |
| [Random keys](https://drafts.csswg.org/css-values-5/#random) | 2 | Added property-scoped and property-index-scoped sharing. No sampling. |
| [Support queries](https://drafts.csswg.org/css-conditional-5/#typedef-supports-at-rule-fn) | 1 | Added at-rule capability checks. Existing support rule state preserves the condition and child list. |
| [Text box](https://drafts.csswg.org/css-inline-3/#leading-trim) | 13 | Existing text-box-edge and text-box support alphabetic, cap, ex and text. Shorthand probes also cover auto, none, trim-both, trim-start and trim-end. |
| [Decoration insets](https://drafts.csswg.org/css-text-decor-4/#propdef-text-decoration-inset) | 2 | Added text-decoration-inset and auto with typed single and paired values. |
| [User selection](https://drafts.csswg.org/css-ui-4/#content-selection) | 5 | Existing user-select and all, auto, none and text grammar. Selection behavior is outside scope. |
| SVG and view transitions | 5 | SVG script async and Window pageswap are DOM behavior. Timing inheritance on view-transition-image-pair, view-transition-old and view-transition-new is computed state. |
| [Gradient interpolation](https://drafts.csswg.org/css-color-4/#interpolation-space) | 12 | Promoted to high. Both color space and hue interpolation are exercised on linear, radial and conic gradients and their repeating forms. |
| WebVTT | 1 | VTTCue text HTML character references moved to high. Cue processing is outside scope. |

The alignment-baseline family acquired an overall date without changing
its individual records. Of 451 deferred keys, 63 are dated after the
cutoff and 388 lack Baseline status. New namespace-qualified attr names
and vertical-align alphabetic, central, hanging, ideographic and mathematical
remain undated. Safari support corrections for mask-clip text, shape-outside
path, SVG use without an external fragment and textPath path leave all four
deferred. The pinned mixin and function experiments remain separate.

## Executable evidence

The maintained installed-package runner passed on a fresh install of
`sheetom@0.7.0` and `@sheetom/wasm@0.7.0`. npm verified signatures and
attestations for all three installed packages. The prior 48 contracts and
741 probes passed. See [ADR 0199](adr/0199-author-scoped-random-and-decoration-insets.md)
for browser differences, scope resolution and the WASM optimizer.
The [shared tests](../tests/baseline-december.test.ts) and
[operation probes](../compatibility/css-authoring-probes.json) cover
priority, invalid-write atomicity, support queries and semantic reparse.

Running the expanded browser comparison against 0.7.0 found 49 mismatches
per backend. Twelve state comparisons covered insets, scoped random values
and marker mutations. The other 37 were support queries for those values,
generated markers and 26 at-rules. A second fresh install from local
candidate tarballs passed 52 shared contracts, 787 probes, 12,877 support
queries, 264 escape checks and 12,048 Webref cases per backend with zero
mismatches. The installed-package runner used the repository corpus in place.

Rust workspace and vendor tests, 323 unit tests, 53 CI script tests,
native browser comparisons, WASM package, HTTP, worker and bundler checks,
the 36-cycle memory soak and the 11,000-rule Publisher workload passed.
The final local module was 4,541,047 bytes and 1,341,087 gzip bytes.
A minor Changeset covers engine revision `lightningcss-1.33.0-c6a0c3ce-sheetom.89`.
