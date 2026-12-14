---
status: accepted
---

# Validate anchor conditions and transition types

[CSS Anchor Positioning](https://drafts.csswg.org/css-anchor-position-1/#propdef-position-visibility)
allows `always` alone or a nonempty combination of `anchor-valid`,
`anchor-visible` and `no-overflow`. The shared engine validates each condition
once and emits them in grammar order. The existing `anchors-visible` alias
occupies the same slot as `anchor-visible`. Preserve its spelling for existing
authors, as WebKit 27.2 and Chromium 151 do. Chromium 159 canonicalizes that
alias to the singular form. The other optional legacy alias, `anchors-valid`,
remains unsupported, consistent with Chromium 159.

Chromium 151 rejects the two singular keywords. For this Webref property
only, use the locked Chromium 159.0.8154.6 build for observations and support
queries. Record its version with the corpus. Keep all generated inputs, invalid
neighbors, atomicity requirements and the zero-mismatch ratchet. The other
Webref profiles retain their Chromium 151 reference.

For [view transition types](https://drafts.csswg.org/css-view-transitions-2/#types-cross-doc),
enforce the descriptor grammar at the rule parser boundary. The standalone
keyword `none` is case insensitive. Reject empty lists, mixed `none` and
reserved `-ua-` identifiers before selecting the last valid descriptor.
Keep custom names case sensitive. The CSSOM exposes the same frozen array on
each read, as specified and observed in Chromium. WebKit 27.2 returns a fresh
frozen array. Neither navigation nor anchor layout is evaluated by SheetOM.

## WASM size and runtime

Keep the Rust release profile, Binaryen 132, `-O3` and similar-function
merging. Limit flexible inlining to 10 instructions to retain the fixed raw
and gzip budgets. On the same 4,981,882-byte wasm-bindgen input (SHA-256
`ef55e569558daadf2481fb72dc8be6a9b346ca200c45bbe72327959d5de82583`),
the previous pipeline produced 4,586,291 raw and 1,350,010 gzip bytes.
The new pipeline produced 4,563,821 raw and 1,349,754 gzip bytes. Wall
times were approximately 90 and 64 seconds respectively on a shared
three-CPU node. These timings depend on concurrent workloads.

Two complete 11,000-rule Publisher runs took 951 and 1,144 ms in Chromium,
885 and 1,193 ms in Firefox, and 1,664 and 1,126 ms in WebKit. All three
engines passed main-thread and worker initialization, all four bundlers
and the existing performance thresholds. The 36-cycle memory soak passed.
