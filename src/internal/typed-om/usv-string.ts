export function toUsvString(value: unknown): string {
  // In Unicode mode the class matches only unpaired UTF-16 surrogates.
  return `${value}`.replace(/[\uD800-\uDFFF]/gu, "\uFFFD");
}
