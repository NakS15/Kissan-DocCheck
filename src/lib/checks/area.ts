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

function normalizeDigits(value: string): string {
  return [...value].map((character) => DEVANAGARI_DIGITS[character] ?? character).join("");
}

function toSquareMetres(hectares: number): number | null {
  if (!Number.isFinite(hectares) || hectares < 0) return null;
  return Math.round(hectares * 10_000);
}

/**
 * Parses explicit hectare.are.square-metre values (for example 0.82.00 H.R),
 * decimal hectares with a unit, and explicit are/square-metre values.
 * Ambiguous unitless decimals are rejected rather than guessed.
 */
export function parseAreaSquareMetres(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const value = normalizeDigits(raw.normalize("NFKC"))
    .trim()
    .replace(/,/g, "")
    .replace(/\s+/g, " ");
  if (!value) return null;

  const hectareAreSquareMetre = value.match(
    /^\s*(\d+)\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})(?:\s*(?:h\.?\s*r\.?|hectare(?:s)?\.?))?\s*$/i,
  );
  if (hectareAreSquareMetre) {
    const hectares = Number(hectareAreSquareMetre[1]);
    const ares = Number(hectareAreSquareMetre[2]);
    const squareMetres = Number(hectareAreSquareMetre[3]);
    if (ares >= 100 || squareMetres >= 100) return null;
    return hectares * 10_000 + ares * 100 + squareMetres;
  }

  const decimalHectares = value.match(
    /^\s*(\d+(?:\.\d+)?)\s*(?:ha|hectares?|हेक्ट(?:र|ेयर))\.?\s*$/i,
  );
  if (decimalHectares) return toSquareMetres(Number(decimalHectares[1]));

  const ares = value.match(/^\s*(\d+(?:\.\d+)?)\s*(?:ares?|आर)\.?\s*$/i);
  if (ares) {
    const area = Number(ares[1]);
    return Number.isFinite(area) && area >= 0 ? Math.round(area * 100) : null;
  }

  const squareMetres = value.match(/^\s*(\d+(?:\.\d+)?)\s*(?:sq\.?\s*m|m²|वर्ग\s*मीटर)\.?\s*$/i);
  if (squareMetres) {
    const area = Number(squareMetres[1]);
    return Number.isFinite(area) && area >= 0 ? Math.round(area) : null;
  }

  return null;
}
