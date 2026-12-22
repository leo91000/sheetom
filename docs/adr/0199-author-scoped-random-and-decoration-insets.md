---
status: accepted
---

# Author scoped random values and decoration insets

Extend [ADR 0196](0196-preserve-random-sharing-in-authored-calculations.md)
to both [property scopes](https://drafts.csswg.org/css-values-5/#valdef-random-property-scoped).
Resolve the scope token before expanding the declaration. For example,
`random(property-scoped, 1px, 2px)` on `margin` produces the shared key
`ua-margin`. With `property-index-scoped` the first occurrence produces
`ua-margin-1`. Chromium 160 and Firefox 162 agree. Keep the existing
lexical numbering, dashed names, element scope and typed argument checks.
The parser rejects conflicting scopes and duplicate keys. Serialization
preserves the key through subsequent longhand edits. No samples are drawn.

The [decoration inset grammar](https://drafts.csswg.org/css-text-decor-4/#propdef-text-decoration-inset)
admits one or two length-percentage values or a standalone `auto`.
Equal endpoints collapse to one. Firefox 162 rejects percentages in the
measured cases. Chromium 160 accepts them, consistent with the draft.
Chromium 151 predates this property and both random scopes. Use the pinned
consumer Chromium for these declaration operations, with a single
`outline-style` seed to avoid incidental outline shorthand ordering
differences. Generate the Rust and TypeScript catalogs from the original
Chromium set plus [supplemental properties](../../scripts/baseline-properties.ts).
Keep all Chromium 151 property observations and Webref samples. Require
dedicated browser probes for each supplemental property.

For [at-rule feature queries](https://drafts.csswg.org/css-conditional-5/#typedef-supports-at-rule-fn),
recognize exactly one at-keyword and check it against the supported rules,
including page margins and font feature subrules. Opaque rule recovery
alone provides no positive answer. Chromium 151 supplies this reference.
Keep experimental mixins separate. The [marker selector](https://drafts.csswg.org/css-pseudo-4/#marker-pseudo)
also follows the measured Chromium behavior, including generated list
items and invalid mutation recovery.

## WASM size

On the intermediate 4,987,982-byte wasm-bindgen module, the existing
Binaryen pipeline produced 4,569,500 bytes and 1,351,495 gzip bytes.
Reducing flexible inlining from 10 to 5 still produced 1,351,428 gzip
bytes. Keeping 10 and limiting single-caller inlining to 100 instructions
produced 4,539,696 bytes and 1,340,659 gzip bytes. Adopt the latter
setting with the existing release profile, `-O3`, similar-function merging,
raw and gzip budgets, and browser performance checks.
