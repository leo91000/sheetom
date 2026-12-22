# Vendored CSS engine sources

SheetOM builds its Rust CSS Engine from complete upstream source snapshots stored as ordinary repository files. Git metadata is intentionally excluded; licenses and upstream test data remain in each directory.

| Directory | Upstream | Version | Commit | Source import commit |
| --- | --- | --- | --- | --- |
| `vendor/lightningcss` | `https://github.com/parcel-bundler/lightningcss` | 1.33.0 | `c6a0c3cebf3395635e61075d2c81a96a710d4910` | `bf2bb9711d9198c159568d6ab8cebe636f2f88f3` |
| `vendor/cssparser` | `https://github.com/servo/rust-cssparser` | 0.37.0 | `4c49486494fb24dc01390e3baca9698ef1744c71` | `51acfde57f79dfea8333a0e6f39654d7d671d7b5` |

To verify an untouched import, clone the upstream repository, check out the recorded commit, and compare it with the corresponding directory while excluding only upstream `.git` metadata:

```sh
git clone <upstream> /tmp/sheetom-upstream
git -C /tmp/sheetom-upstream checkout --detach <commit>
diff -qr --exclude=.git /tmp/sheetom-upstream vendor/<directory>
```

Later SheetOM modifications are kept in focused commits. General parser corrections should include upstream-style regression tests and remain separable for contribution to the recorded upstream project.

`npm run native:vendor-check` runs the complete library test suites for both
vendored engines in the shared Cargo target directory. This keeps fork changes
covered without adding another CI build cohort or recompiling the same graph.

The June 2026 authoring update adds typed `linear()` easing points and gradient
color interpolation methods in `values/easing.rs` and `values/gradient.rs`.
The accompanying module tests cover parsing, normalization, invalid neighbors,
and reparsing. Two existing interpolation minifier expectations now remove
unnecessary comma whitespace because the values are parsed rather than retained
as unparsed token lists. Public observable serialization is tested separately
against the pinned browser through the SheetOM facade.

Selector parsing also exposes opt-in namespace-prefix validation and strict
`:is()`/`:where()` lists for CSSOM setters and `CSS.supports()`, respectively.
The default compiler still retains unresolved prefixes. An opt-in printer flag
preserves authored `:is()` wrappers instead of simplifying them. The selector
module tests cover unknown attribute/type prefixes, forgiving-list recovery,
strict capability checks, and unchanged compiler defaults.
The nested `selectors` parser keeps separate recovery policies for `:is()`/
`:where()`, `:has()`, and `:nth-child(... of ...)`; CSSOM rejects an invalid
branch in the latter two while compiler defaults stay unchanged. Animation's
authoring serializer also retains duration, easing, and other settings when
its name is `none`, so a later longhand edit does not lose those settings.

The September 21 update retains relative `alpha()` origins and channel expressions
in the existing relative-color AST, and adds a typed two-branch `LightDarkImage`.
These values serialize without resolving current color or the used color scheme.
The previous eager-alpha evaluator is removed. The vendor minifier expectations
now retain alpha expressions, matching the fork's existing relative-color policy;
public CSSOM canonicalization is checked against the additional pinned browser.

The November 18 update enforces percentage saturation and lightness in legacy
comma-separated HSL aliases and rejects `none` as a legacy alpha token. The
module tests preserve modern numeric channels and percentage-valued calculations.

The November 23 update gives number-valued `round()` an optional unit step and
requires compatible argument types in stepped math. Authoring CSSOM opts in
to general-enclosed media functions, including a function following the
`@import` supports condition. The standalone compiler keeps its strict
default.

The November 30 update preserves typed `random()` calculations and validates
their sharing keys, endpoints, and optional step. Standalone and relative
color channels reuse the typed color expression parser for dynamic arguments.
SheetOM resolves automatic sharing keys at the declaration boundary before
expanding shorthands.

The December 14 update validates the `@view-transition` types descriptor
separately from `view-transition-class`. It handles case-insensitive `none`
and rejects empty lists, mixed `none` lists and reserved `-ua-` identifiers.

The December 21 update accepts a nonfunctional `::marker` on generated
`::before` and `::after` list items. The selector parser rejects single-colon,
functional and chained invalid forms before CSSOM mutation.
