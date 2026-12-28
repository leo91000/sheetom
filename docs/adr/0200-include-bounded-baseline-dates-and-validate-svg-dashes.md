---
status: accepted
---

# Include bounded Baseline dates and validate SVG dashes

WebDX reports some Baseline low dates with an inclusive upper bound.
For example, `≤2017-04-05` establishes availability by 5 April 2017.
Keep that notation in the inventory. Compare the ISO date portion with
the cutoff for both families and individual keys. A later bound cannot
establish eligibility at an earlier cutoff. Continue to require a low
or high status and a date. This corrects the former lexical comparison
that placed every date with the leading symbol after the cutoff.

[SVG 2](https://w3c.github.io/svgwg/svg2-draft/painting.html#StrokeDashing)
disallows a negative entry anywhere in a dash list. The typed parser
already enforces this, but a multi-component value can reach the
standard parser after typed parsing fails. Apply the shared non-negative
longhand constraint there too. A direct negative token invalidates the
entire list. A calculation such as `calc(-1px)` remains a typed value.
A negative `stroke-dashoffset` is valid independently of the list.

Chromium 151 and 160 and Firefox 162 agree on rejection of `1 -2`
and `1px, -2px`. Firefox serializes unitless entries with px and
rejects `1, calc(1 + 1)`. Both Chromium versions preserve the numbers
and serialize the calculation as `calc(2)`. Keep Chromium 151 as the
existing authoring reference. Dash rendering and SVG DOM attributes
remain outside SheetOM.
