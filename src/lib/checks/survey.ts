const DEVANAGARI_DIGITS: Record<string, string> = {
  "०": "0",
  "१": "1",
  "२": "2",
  "३": "3",
  "४": "4",
  "५": "5",
  "६": "6",
  "७": "7",
  "८": "8",
  "९": "9",
};

export function normalizeSurveyNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digitsNormalized = [...raw.normalize("NFKC")]
    .map((character) => DEVANAGARI_DIGITS[character] ?? character)
    .join("")
    .toLocaleUpperCase("en-US");

  const withoutLabel = digitsNormalized
    .replace(/^\s*(?:(?:GAT|SURVEY)\s*NO\.?|S\.?\s*NO\.?|GAT|(?:गट|सर्वे)\s*(?:नं|क्र)?\.?)\s*[:#.-]?\s*/i, "")
    .replace(/\s+/g, "");
  const normalized = withoutLabel.replace(/\/{2,}/g, "/").replace(/^\/|\/$/g, "");
  return normalized && /[A-Z0-9]/.test(normalized) ? normalized : null;
}
