---
status: accepted
---

# Reify Typed OM from owned CSS syntax

Declared `CSSStyleRule.styleMap` is a live view of the existing declaration
state. It uses the same parser, property validation, mutation and serialization
as `style`. Typed values and strings are validated before they change a rule.
A typed snapshot preserves its CSS unit and structure independently of later
writes to the declaration. The map uses the authored spelling where numeric
unit and transform reification need it.

The shared Rust engine tokenizes CSS with the vendored CSS syntax parser.
Native and WebAssembly return the same token data. The JavaScript facades
reify values from those tokens. They own mutable JavaScript objects, numeric
dimension algebra, and stylesheet-independent transform matrix operations.
Unparsed fragments use the engine's token boundary rules during serialization.
The bridge encodes token fields by length so CSS escapes, non-ASCII text and
variable fallbacks cross it without a second tokenizer.

Declared maps do not require a DOM. Element style attachment, computed
property maps and relative unit evaluation remain outside this authoring
interface. A transform using a relative length or percentage can still be
authored and serialized. Its matrix conversion fails when a context-free
conversion is impossible. Matrix conversion uses a host DOMMatrix when one
is available. Other hosts receive the matrix fields and Float64Array interface
needed for Typed OM value manipulation.

[CSS Typed OM Level 1](https://drafts.css-houdini.org/css-typed-om-1/) ·
[CSS Syntax serialization](https://drafts.csswg.org/css-syntax/#serialization)

The root npm tarball keeps the ESM and CommonJS source map files and their
mappings. It omits the TypeScript source text embedded in both copies.
The matching source is available at the release tag. This keeps the
installed archive within its existing package budget.
