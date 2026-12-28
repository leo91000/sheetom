# CSS Baseline audit for 28 December 2026

Cutoff **2026-12-28** on main `3872968d5cb00174824ef3ce10234fcb1475687b`.
The [official npm archive](https://registry.npmjs.org/web-features/-/web-features-3.51.0.tgz)
remains web-features 3.51.0 at
[WebDX revision 975f1b58](https://github.com/web-platform-dx/web-features/commit/975f1b58c18121726925b6fd9a7f8fa8cd0cd1dd).
Its integrity matches
`sha512-cQ5ukSa2VlHO8aUog12K4oEJhAZwDLSI8yyD+7ig/f6wDDmf8MzbJbpjTga0O22LGuWJ1/EkMkH5Q+8bTdlfrg==`.
The extracted data.json SHA-256 is
`a9a628dadd5a907cbe2265e5563b0ce56b8825254a642c76d93c6d0da634b620`.
The previous generator reproduced the [21 December snapshot](css-baseline-audit-2026-12-21.md)
from these bytes. No upstream status or specification changed.

## Eligibility correction

The [generator](../scripts/generate-css-feature-target.ts) compared a leading
`≤` with the first digit of the cutoff. The 63 records previously classed
as after-cutoff have upper bounds in 2016–2020. The same issue excluded the
entire opacity-svg family. [ADR 0200](adr/0200-include-bounded-baseline-dates-and-validate-svg-dashes.md)
explains how to compare these dates while preserving their precision.

All 67 additions are Widely Available. No branch was withdrawn or promoted.
The [target](../compatibility/css-feature-target.json) now has 347 families
and 4,753 keys, with 894 Newly Available, 3,471 Widely Available and 388
without Baseline status. No dated branches remain after the cutoff.
The [coverage map](../compatibility/css-authoring-coverage.json) assigns
3,198 records to 671 authoring surfaces and 1,167 to DOM or evaluation.
The pinned mixin and function experiments remain separate.

| Family | CSS authoring | DOM or evaluation |
| --- | --- | --- |
| [SVG](https://w3c.github.io/svgwg/svg2-draft/painting.html) | 36 keys for fill, fill-rule, marker and its three longhands, stop-color, stop-opacity, stroke, stroke-dasharray, stroke-dashoffset, stroke-linecap, stroke-linejoin, stroke-miterlimit, stroke-width and text-anchor. | 17 presentation attributes and the mpath and view elements. |
| [Opacity (SVG)](https://w3c.github.io/svgwg/svg2-draft/render.html#ObjectAndGroupOpacityProperties) | fill-opacity and stroke-opacity. | The corresponding two presentation attributes. |
| [SVG filters](https://drafts.csswg.org/filter-effects-1/) | None. | Eight records for feComposite and its in, in2 and operator attributes, feDistantLight, and feGaussianBlur with in and stdDeviation. |

## Executable evidence

The [34 new declaration probes](../compatibility/css-authoring-probes.json)
cover all 18 properties and the named keyword branches. They compare
support queries, priority, invalid-write atomicity, removal and serialized
state with the pinned Chromium 151 reference and check semantic reparse.
The [shared contract](../tests/baseline-december.test.ts) also checks
declaration recovery, IDL setters and preservation of typed calculations.

A fresh npm install of sheetom and @sheetom/wasm at 0.8.0 passed the original
installed-package checks. npm verified registry signatures and attestations
for all three installed packages. The expanded comparison found three
failures per backend. Direct negative lengths, numbers and percentages
in multi-component dash lists replaced the previous declaration.
The shared longhand constraint corrects the fallback parser for all three.

A second fresh install from local root, native and WASM tarballs passed
`scripts/check-installed-packages.ts` with the repository corpus in place.
Both backends passed 53 shared contracts, 821 probes, 12,916 support queries,
264 escape checks and 12,053 Webref cases with zero mismatches.
A patch Changeset covers engine revision `lightningcss-1.33.0-c6a0c3ce-sheetom.90`.

The Rust workspace and vendor suites, 324 unit tests, 53 CI script tests,
native browser comparisons, WASM package, browser, worker and bundler
checks passed locally. The memory soak completed 36 cycles. Chromium 160,
Firefox 162 and WebKit 27.2 completed the 11,000-rule workload. The local
WASM module measured 4,504,069 bytes and 1,337,214 gzip bytes.
