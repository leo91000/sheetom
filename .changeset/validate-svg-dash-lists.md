---
"sheetom": patch
---

Reject negative numbers, lengths and percentages anywhere in a `stroke-dasharray` list. Invalid writes now preserve the previous declaration and its priority on both native and WebAssembly backends.
