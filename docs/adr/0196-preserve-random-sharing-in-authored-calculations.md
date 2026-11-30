---
status: accepted
---

# Preserve random sharing in authored calculations

The calculation parser retains `random()` as a typed expression. Its endpoints
and optional step must have a common CSS numeric type in their property context.
The sharing key can be omitted, `auto`, a dashed identifier, an element scope,
or a fixed base. Fixed numeric literals must lie within the unit interval. A
fixed calculation retains its number type and CSS calculation syntax.

SheetOM resolves implicit and explicit `auto` keys before shorthand expansion.
It uses the declaration property and the lexical index of the function. Two
longhands expanded from one occurrence keep the same key, and separate
occurrences keep distinct keys. An already serialized key survives reparse
and independent longhand edits. This models authored state. Sampling and
element lookup stay in the browser. The separately tracked property-scope
keywords and `random-item()` remain outside the dated Baseline claim.

Chromium 159 provides the positive oracle for the new declaration operations.
It explicitly serializes property-relative keys. WebKit 27.2 omits those keys
in the tested cases and rejects certain mixed length and percentage ranges
that Chromium accepts. Chromium may also allocate different indices after
speculative parsing. SheetOM makes the lexical indices stable across equivalent
parses. The browser probe corpus compares shared accepted spellings and observes
the normalized declaration state, atomically rejected writes, and priority.

The WASM build retains its `-O3` pipeline and adds Binaryen's similar-function
merging pass. The fixed raw and gzip budgets still apply. The pass shares code
across generic calculation implementations. The complete browser Publisher
workload and package checks verify the resulting engine.

[CSS Values and Units Level 5](https://drafts.csswg.org/css-values-5/#random)
