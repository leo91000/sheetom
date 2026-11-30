// Deliberately self-contained so the same authored operations execute in a
// browser realm and on both packaged SheetOM facades.
export function observeTypedOM(api, factoryNames) {
  function describe(value) {
    return {
      className: value.constructor.name,
      css: String(value),
      unit: value.unit,
      value: value instanceof api.CSSUnitValue ? value.value : undefined,
      type: value instanceof api.CSSNumericValue ? value.type() : undefined,
    };
  }

  function outcome(operation) {
    try { return operation(); } catch (error) { return { error: error.name }; }
  }

  const factories = factoryNames.map(name => {
    const make = api.CSS[name];
    return [name, describe(make(1.25)), describe(make("2")), outcome(() => describe(make(Infinity))), outcome(() => describe(make()))];
  });
  const numeric = ["1in", "calc(1px + 3%)", "calc(1px * 2px)", "calc(1px / 1s)", "calc(NaN)",
    "calc(1px+ 2px)", "calc(1s + 2px)", "min(1s, 2s)", "clamp(1px, 3%, 10px)"].map(
    source => [source, outcome(() => describe(api.CSSNumericValue.parse(source)))],
  );
  const length = api.CSS.px(96);
  const arithmetic = [
    describe(length.to("in")),
    describe(length.add(api.CSS.percent(10))),
    describe(length.mul(api.CSS.s(2))),
    describe(length.div(api.CSS.s(2))),
    describe(length.min(api.CSS.px(24))),
    describe(length.max(api.CSS.px(144))),
    describe(length.sub(api.CSS.px(24))),
    outcome(() => describe(length.add(api.CSS.s(2)))),
    outcome(() => describe(length.div(0))),
    length.equals(api.CSS.px(96)),
    [...length.toSum("px", "em").values].map(describe),
  ];

  const sheet = new api.CSSStyleSheet();
  sheet.replaceSync(".typed { width: 1in; animation-duration: 1s, 200ms; --accent: var(--base, red); }");
  const rule = sheet.cssRules[0];
  const { styleMap, style } = rule;
  const initial = [...styleMap].map(([name, values]) => [name, values.map(describe)]);
  const sameMap = styleMap === rule.styleMap;
  style.setProperty("width", "2px", "important");
  styleMap.set("width", api.CSS.px(12));
  const invalidWrite = outcome(() => styleMap.set("width", api.CSS.s(4)));
  styleMap.append("animation-duration", api.CSS.s(3));
  const typedDuration = styleMap.getAll("animation-duration").map(describe);
  const width = describe(styleMap.get("width"));
  const priority = style.getPropertyPriority("width");
  const invalidAppend = outcome(() => styleMap.append("width", api.CSS.px(4)));
  const accent = styleMap.get("--accent");
  const variable = { name: accent[0].variable, fallback: String(accent[0].fallback), css: String(accent) };
  styleMap.delete("--accent");
  const removed = !styleMap.has("--accent");
  styleMap.clear();
  const cleared = style.length === 0 && styleMap.size === 0;
  const parsed = [describe(api.CSSStyleValue.parse("width", "10PX")),
    api.CSSStyleValue.parseAll("animation-duration", "1s, 200ms").map(describe),
    describe(api.CSSStyleValue.parse("background-image", 'url("x.png")')),
    describe(api.CSSStyleValue.parse("color", "inherit")),
    outcome(() => describe(api.CSSStyleValue.parse("width", "2s"))),
  ];
  const keyword = new api.CSSKeywordValue("a b");
  const keywordError = outcome(() => { keyword.value = ""; });
  const tokens = new api.CSSUnparsedValue(["a", new api.CSSVariableReferenceValue("--x", new api.CSSUnparsedValue([" 10px"])), "b"]);
  tokens[3] = "c";
  const transform = api.CSSStyleValue.parse("transform", "translateX(10px) scale(2)");
  const matrix = transform.toMatrix();
  const translate = transform[0];
  const badAxis = outcome(() => { translate.z = api.CSS.percent(10); });
  translate.x = api.CSS.percent(10);
  const unresolvedMatrix = outcome(() => transform.toMatrix());
  translate.x = api.CSS.px(20);
  const rotate = new api.CSSRotate(api.CSS.deg(30));
  const initialRotation = String(rotate);
  rotate.is2D = false;
  const matrixValue = api.CSSStyleValue.parse("transform", "matrix(1, 0, 0, 1, 4, 5)")[0];
  matrixValue.matrix.e = 25;
  const transforms = {
    value: { css: String(transform), is2D: transform.is2D, length: transform.length, components: [...transform].map(String) },
    matrix: [matrix.m11, matrix.m22, matrix.m41, matrix.m42, matrix.is2D],
    badAxis, unresolvedMatrix,
    rotate: [initialRotation, String(rotate), String(rotate.x), String(rotate.y), String(rotate.z), String(rotate.angle)],
    skew: [String(new api.CSSSkew(api.CSS.deg(10), api.CSS.deg(0))), String(new api.CSSSkewX(api.CSS.deg(10))), String(new api.CSSSkewY(api.CSS.deg(10)))],
    perspective: String(new api.CSSPerspective("none")),
    matrixValue: [String(matrixValue), matrixValue.toMatrix().m41],
  };

  return { factories, numeric, arithmetic, initial, sameMap, invalidWrite, typedDuration, width,
    priority, invalidAppend, variable, removed, cleared, parsed, transforms,
    keyword: [String(keyword), keyword.value, keywordError],
    unicode: [
      String(new api.CSSUnparsedValue(["é", "--😀"])),
      String(api.CSSStyleValue.parse("--😀", "var(--名, 🔴)")),
    ],
    tokens: [String(tokens), tokens.length, [...tokens.keys()]],
  };
}
