# CSS Baseline audit for 14 December 2026

The **2026-12-14** cutoff uses the official [web-features 3.50.0 archive](https://registry.npmjs.org/web-features/-/web-features-3.50.0.tgz)
at [WebDX revision c9491cf6789188dcf4432a77a8d8503cf88b0a23](https://github.com/web-platform-dx/web-features/commit/c9491cf6789188dcf4432a77a8d8503cf88b0a23),
with [Browser Compatibility Data 8.1.13](https://github.com/mdn/browser-compat-data/tree/v8.1.13).
The archive matches npm integrity
`sha512-fCdpO289HrqPqVqJScta63XIu1MNXlSKK1luCy9M8so/GPfDchj4ZDBnYJoUKC2Tw4XlcWszo9eG/MhZA9a1Jw==`.
The extracted data.json SHA-256 is
`30a225ca5c16869da09aacee590dbb322c50c75b4d0243e8572a7023254dc265`.
The starting SheetOM main commit was `076dae1274b35c9f2e9ac3c85f44b24e13a9c965`.

## Branch audit

Compared with [30 November](css-baseline-audit-2026-11-30.md), 20 Newly
Available records entered and 17 Widely Available records left this CSS
selection. No retained specification link changed. No branch was promoted to
Widely Available. The [target](../compatibility/css-feature-target.json) now
has 340 families and 4,709 keys. Of 4,240 eligible keys, 855 are Newly
Available and 3,385 Widely Available. The [coverage map](../compatibility/css-authoring-coverage.json)
assigns 3,111 to 649 authoring surfaces and 1,129 to DOM or evaluation.

| Eligible branches | Date | Evidence and scope |
| --- | --- | --- |
| [Position visibility](https://drafts.csswg.org/css-anchor-position-1/#propdef-position-visibility) · `anchor-valid`, `anchor-visible` | 8 December | Both 0.6.0 backends rejected both keywords. The shared engine now accepts either and unordered combinations with `no-overflow`. Chromium 159 and WebKit 27.2 accept both. Chromium 151 and Firefox 159 predate this change. Visibility and overflow evaluation require layout. |
| [Background clipping](https://drafts.csswg.org/css-backgrounds-4/#background-clip) · `border-area` | 8 December | Existing grammar handles individual values, clipping with text, and multiple layers. The new probes exercise ordered serialization and invalid combinations. Painting stays outside scope. |
| [Text edges](https://drafts.csswg.org/css-inline-3/#typedef-text-edge) · root, `alphabetic`, `cap`, `ex`, `text` | 18 August | WebDX corrected five previously ineligible records. Existing `text-box-edge` grammar handles the measured single and paired metrics, including canonicalization of `text text`. Font measurement is evaluation. |
| [Cross-document transitions](https://drafts.csswg.org/css-view-transitions-2/#cross-doc-opt-in) · `@view-transition`, `CSSViewTransitionRule`, `navigation`, `types` | 8 December | Both facades already exposed the rule. In 0.6.0 empty lists, mixed-case `none` and reserved type names could replace valid descriptors incorrectly. Corrected descriptor recovery and tested immutable state, invalid insertion, detachment and reparse. |
| [Page lifecycle](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-pagerevealevent-interface) · `PageRevealEvent` and `PageSwapEvent` interfaces, both constructors and both `viewTransition` members, `PageSwapEvent.activation`, `Window.pagereveal_event` | 8 December | Eight DOM event records. No authored CSS state. `Window.pageswap_event` remains ineligible. |

WebDX moved the three SVG and MathML tab index records into `tabindex`
and twelve SVG text path records into `textpath`. It dropped the two
`kernelUnitLength` entries on `feConvolveMatrix` and `feDiffuseLighting`.
All 17 concern DOM or rendering. No authoring support was removed.

Of 469 deferred keys, 63 have dates after the cutoff and 406 lack Baseline
status. Newly catalogued `corner`, `ident()` and Element pseudo parameter
records have no qualifying dates. The three removed inline margin-trim keys
were ineligible. Support metadata changes for font width, heading selectors,
text decoration skip spaces and the page swap event did not confer eligibility.
The pinned mixin and function experiments remain separate.

## Executable evidence

The maintained installed-package runner passed on a fresh install of
`sheetom@0.6.0` and `@sheetom/wasm@0.6.0`. npm verified signatures and
attestations for all three installed packages. The prior 46 shared contracts,
730 browser probes and 12,046 Webref cases per backend passed before adding
the new regressions.

See [ADR 0198](adr/0198-validate-anchor-conditions-and-transition-types.md)
for browser differences and the property-specific oracle. The
[December contracts](../tests/baseline-december.test.ts) and
[baseline-december probes](../compatibility/css-authoring-probes.json)
exercise both backends. The Webref generator retains all cases and gains
ten accepted anchor combinations, including individual keywords.

Local builds and a second fresh install from the candidate tarballs passed
48 shared contracts, 741 browser probes, 12,800 support checks and 264
escape checks per backend. Both backends passed 12,046 Webref cases across
667 properties with zero mismatches. The Rust workspace and vendored tests,
319 unit tests, native browser differential suites, WASM package checks,
browser and bundler matrix, memory soak and two Publisher runs passed.
The engine revision is `lightningcss-1.33.0-c6a0c3ce-sheetom.88`. A minor
Changeset requests the fixed cohort update.
