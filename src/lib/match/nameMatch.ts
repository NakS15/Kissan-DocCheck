/**
 * Name consistency checker for Indian identity / bank / land-record documents.
 *
 * DESIGN RULES
 * - Deterministic. No LLM. The LLM only extracts raw strings from documents;
 *   this module decides whether two extracted names are consistent.
 * - Conservative: anything that is not an exact match is surfaced, because
 *   enrolment guidance repeatedly says names must match across documents.
 *   Severity tells the user how worried to be; it never says "this will be accepted".
 * - Thresholds are configurable and MUST be calibrated against real rejection data.
 */

export type Verdict =
  | "EXACT"
  | "FORMAT_DIFF" // order, case, punctuation, honorific, initial-vs-full
  | "TRANSLITERATION_VARIANT" // same sounds, different spelling or script
  | "SPELLING_DIFFERENCE" // very close but sounds differ slightly (e.g. Patil/Patel)
  | "MISSING_OR_EXTRA_NAME" // one side has extra name parts (e.g. father's name)
  | "MISMATCH"; // probably different strings/persons

export type Severity = "OK" | "WARN" | "HIGH" | "CRITICAL";

export interface NameMatchConfig {
  /** Similarity (0..1) on phonetic keys at or above which a token pair is "close". */
  closeTokenSimilarity: number;
}

export const DEFAULT_CONFIG: NameMatchConfig = { closeTokenSimilarity: 0.75 };

export interface NameComparison {
  verdict: Verdict;
  severity: Severity;
  /** 0..1, higher = more similar. Informational only. */
  score: number;
  tokensA: string[];
  tokensB: string[];
  /** Stable i18n key for the UI; never show raw English to farmers. */
  messageKey: string;
  /** Extra hints for the UI/checklist, e.g. "possible_mutation". */
  hints: string[];
}

/* ------------------------------------------------------------------ */
/* Normalisation                                                       */
/* ------------------------------------------------------------------ */

const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g;

const HONORIFICS_LATIN = new Set([
  "shri", "shree", "sri", "shrimati", "smt", "mr", "mrs", "ms", "miss",
  "kumari", "kum", "late", "dr", "saubhagyavati", "sau", "mohd",
]);
// "mohd" is an abbreviation of Mohammad, not an honorific: handled separately below.
HONORIFICS_LATIN.delete("mohd");

const HONORIFICS_DEVANAGARI = new Set([
  "श्री", "श्रीमती", "सौ", "कुमारी", "कु", "कै", "स्व", "चि", "श्रीयुत",
]);

/** Common abbreviation expansions (Latin, lowercase). */
const ABBREVIATIONS: Record<string, string> = {
  mohd: "mohammad",
  md: "mohammad",
  mohamad: "mohammad",
  muhammad: "mohammad",
  mohammed: "mohammad",
  mohmmad: "mohammad",
};

const isDevanagari = (s: string) => /[\u0900-\u097F]/.test(s);

/** Split a raw name into cleaned tokens, dropping honorifics and relation words. */
export function tokenize(raw: string): string[] {
  const cleaned = raw
    .normalize("NFC")
    .replace(ZERO_WIDTH, "")
    // treat "S/o", "D/o", "W/o" and everything after as a relation, not part of the name
    .replace(/\b(s\/o|d\/o|w\/o|c\/o)\b.*$/i, "")
    .replace(/[.,;:()\[\]{}'"`’‘_\-\/\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return [];
  return cleaned
    .split(" ")
    .map((t) => (isDevanagari(t) ? t : t.toLowerCase()))
    .filter((t) => {
      if (isDevanagari(t)) return !HONORIFICS_DEVANAGARI.has(t);
      return !HONORIFICS_LATIN.has(t);
    });
}

/* ------------------------------------------------------------------ */
/* Devanagari -> rough Latin                                           */
/* ------------------------------------------------------------------ */

const CONSONANTS: Record<string, string> = {
  क: "k", ख: "kh", ग: "g", घ: "gh", ङ: "n",
  च: "ch", छ: "chh", ज: "j", झ: "jh", ञ: "n",
  ट: "t", ठ: "th", ड: "d", ढ: "dh", ण: "n",
  त: "t", थ: "th", द: "d", ध: "dh", न: "n",
  प: "p", फ: "ph", ब: "b", भ: "bh", म: "m",
  य: "y", र: "r", ल: "l", ळ: "l", व: "v",
  श: "sh", ष: "sh", स: "s", ह: "h",
  // nukta forms
  क़: "k", ख़: "kh", ग़: "g", ज़: "j", ड़: "d", ढ़: "dh", फ़: "ph",
};

const INDEPENDENT_VOWELS: Record<string, string> = {
  अ: "a", आ: "aa", इ: "i", ई: "ii", उ: "u", ऊ: "uu", ऋ: "ri",
  ए: "e", ऐ: "ai", ओ: "o", औ: "au", ऑ: "o",
};

const MATRAS: Record<string, string> = {
  "ा": "aa", "ि": "i", "ी": "ii", "ु": "u", "ू": "uu", "ृ": "ri",
  "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e",
};

const VIRAMA = "\u094D";
const NUKTA = "\u093C";
const ANUSVARA = "\u0902";
const CHANDRABINDU = "\u0901";
const VISARGA = "\u0903";

export function devanagariToRoman(word: string): string {
  // Precompose nukta consonants into base so the table lookup is simple.
  const w = word.normalize("NFC").replace(new RegExp(NUKTA, "g"), "");
  // Special conjunct: ज्ञ is pronounced "gny/dny" in Marathi, "gy" in Hindi.
  const prepared = w.replace(/ज्ञ/g, "ग्न्य");
  const chars = [...prepared];
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (CONSONANTS[c] !== undefined) {
      out += CONSONANTS[c];
      const next = chars[i + 1];
      if (next === VIRAMA) {
        i++; // consonant cluster: no vowel
      } else if (next !== undefined && MATRAS[next] !== undefined) {
        out += MATRAS[next];
        i++;
      } else if (next === undefined) {
        // word-final inherent schwa is dropped (ramesh, not ramesha)
      } else {
        out += "a"; // inherent vowel
      }
    } else if (INDEPENDENT_VOWELS[c] !== undefined) {
      out += INDEPENDENT_VOWELS[c];
    } else if (c === ANUSVARA || c === CHANDRABINDU) {
      out += "n";
    } else if (c === VISARGA) {
      out += "h";
    } else if (/[\u0966-\u096F]/.test(c)) {
      out += String(c.charCodeAt(0) - 0x0966);
    } else if (/[a-z0-9]/i.test(c)) {
      out += c.toLowerCase();
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Phonetic key                                                        */
/* ------------------------------------------------------------------ */

/**
 * Collapse romanisation variants to a comparable key.
 * Vowels are KEPT (normalised) so that Patil != Patel; only spelling noise is removed.
 */
export function phoneticKey(token: string): string {
  let s = isDevanagari(token) ? devanagariToRoman(token) : token.toLowerCase();
  s = ABBREVIATIONS[s] ?? s; // Mohd -> Mohammad: raw differs (surfaced), sound key matches
  s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); // strip diacritics (ś, ṣ, ā...)

  // Marathi/Hindi "gya" cluster: Dnyaneshwar / Gyaneshwar / Jnaneshwar / Gnyan -> gn
  s = s.replace(/(?:dny|gny|jny|jn|gn|gy)(?=a)/g, "gn");

  s = s
    .replace(/chh/g, "C")
    .replace(/ch/g, "C")
    .replace(/sh/g, "s")
    .replace(/kh/g, "k")
    .replace(/gh/g, "g")
    .replace(/jh/g, "j")
    .replace(/th/g, "t")
    .replace(/dh/g, "d")
    .replace(/bh/g, "b")
    .replace(/ph/g, "f")
    .replace(/w/g, "v")
    .replace(/z/g, "j")
    .replace(/q/g, "k")
    .replace(/c(?=[ei])/g, "s")
    .replace(/c/g, "k")
    .replace(/C/g, "c") // placeholder back to single symbol for "ch"
    .replace(/m(?=[pb])/g, "n"); // Sampat / Sanpat

  // vowel normalisation (keeps distinctions between a/e/i/o/u)
  s = s
    .replace(/aa+/g, "a")
    .replace(/ee+|ii+|ea/g, "i")
    .replace(/oo+|uu+/g, "u")
    .replace(/ai|ay(?=[^aeiou]|$)/g, "e")
    .replace(/au|ow/g, "o")
    .replace(/y$/g, "i")
    .replace(/(.)\1+/g, "$1"); // collapse doubled letters

  return s;
}

/* ------------------------------------------------------------------ */
/* Similarity                                                          */
/* ------------------------------------------------------------------ */

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(
        prev[j] + 1,
        prev[j - 1] + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diagonal = tmp;
    }
  }
  return prev[b.length];
}

export function similarity(a: string, b: string): number {
  const max = Math.max(a.length, b.length);
  return max === 0 ? 1 : 1 - levenshtein(a, b) / max;
}

/* ------------------------------------------------------------------ */
/* Comparison                                                          */
/* ------------------------------------------------------------------ */

interface Prepared {
  raw: string;
  key: string;
  initial: boolean;
}

function prepare(tokens: string[]): Prepared[] {
  return tokens.map((raw) => ({
    raw,
    key: phoneticKey(raw),
    initial: [...raw].length === 1,
  }));
}

/** Greedy best-pair alignment between two token lists, order-insensitive. */
function align(a: Prepared[], b: Prepared[], cfg: NameMatchConfig) {
  const usedB = new Set<number>();
  const pairs: { ai: number; bi: number; sim: number; exactKey: boolean; exactRaw: boolean; initial: boolean }[] = [];
  const unmatchedA: number[] = [];

  for (let i = 0; i < a.length; i++) {
    let best = -1;
    let bestSim = -1;
    for (let j = 0; j < b.length; j++) {
      if (usedB.has(j)) continue;
      let sim: number;
      let initial = false;
      if (a[i].initial || b[j].initial) {
        // initial matches any token starting with the same sound
        sim = a[i].key[0] === b[j].key[0] ? 0.9 : 0;
        initial = sim > 0;
      } else {
        sim = similarity(a[i].key, b[j].key);
      }
      if (sim > bestSim) {
        bestSim = sim;
        best = j;
      }
    }
    if (best >= 0 && bestSim >= cfg.closeTokenSimilarity) {
      usedB.add(best);
      pairs.push({
        ai: i,
        bi: best,
        sim: bestSim,
        exactKey: a[i].key === b[best].key,
        exactRaw: a[i].raw === b[best].raw,
        initial: a[i].initial || b[best].initial,
      });
    } else {
      unmatchedA.push(i);
    }
  }
  const unmatchedB = b.map((_, j) => j).filter((j) => !usedB.has(j));
  return { pairs, unmatchedA, unmatchedB };
}

export function compareNames(
  rawA: string,
  rawB: string,
  cfg: NameMatchConfig = DEFAULT_CONFIG,
): NameComparison {
  const tokensA = tokenize(rawA);
  const tokensB = tokenize(rawB);
  const base = { tokensA, tokensB, hints: [] as string[] };

  if (tokensA.length === 0 || tokensB.length === 0) {
    return { ...base, verdict: "MISMATCH", severity: "CRITICAL", score: 0, messageKey: "name.empty" };
  }

  const a = prepare(tokensA);
  const b = prepare(tokensB);
  const { pairs, unmatchedA, unmatchedB } = align(a, b, cfg);

  const matchedCount = pairs.length;
  const total = Math.max(a.length, b.length);
  const avgSim = pairs.length ? pairs.reduce((s, p) => s + p.sim, 0) / pairs.length : 0;
  const score = Number(((matchedCount / total) * avgSim).toFixed(3));

  const extras = unmatchedA.length + unmatchedB.length;
  const allRawExact = pairs.every((p) => p.exactRaw && !p.initial);
  const allKeyExact = pairs.every((p) => p.exactKey || p.initial);
  const sameOrder = pairs.every((p, idx) => idx === 0 || p.bi > pairs[idx - 1].bi);
  const sameLength = a.length === b.length;
  const hasInitial = pairs.some((p) => p.initial);

  // Nothing lined up at all.
  if (matchedCount === 0) {
    return {
      ...base, verdict: "MISMATCH", severity: "CRITICAL", score, messageKey: "name.mismatch",
      hints: ["possible_different_person", "possible_mutation_or_tenancy_proof"],
    };
  }

  // Everything lined up, no leftovers.
  if (extras === 0) {
    if (allRawExact && sameOrder && sameLength) {
      return { ...base, verdict: "EXACT", severity: "OK", score: 1, messageKey: "name.exact" };
    }
    if (allRawExact) {
      return { ...base, verdict: "FORMAT_DIFF", severity: "WARN", score, messageKey: "name.order_differs", hints: ["same_words_different_order"] };
    }
    if (allKeyExact) {
      const verdict: Verdict = hasInitial ? "FORMAT_DIFF" : "TRANSLITERATION_VARIANT";
      return {
        ...base, verdict, severity: "WARN", score,
        messageKey: hasInitial ? "name.initial_vs_full" : "name.transliteration_variant",
        hints: sameOrder ? [] : ["same_words_different_order"],
      };
    }
    return {
      ...base, verdict: "SPELLING_DIFFERENCE", severity: "HIGH", score,
      messageKey: "name.spelling_differs", hints: ["get_correction_at_source"],
    };
  }

  // Some parts matched, some are extra (e.g. father's/middle name present on one side only).
  if (matchedCount >= 2 || (matchedCount >= 1 && total >= 3)) {
    return {
      ...base, verdict: "MISSING_OR_EXTRA_NAME", severity: "HIGH", score,
      messageKey: "name.extra_or_missing_part", hints: ["get_correction_at_source"],
    };
  }

  // One token matched, rest unrelated (e.g. only surname in common).
  return {
    ...base, verdict: "MISMATCH", severity: "CRITICAL", score, messageKey: "name.mismatch",
    hints: ["possible_different_person", "possible_mutation_or_tenancy_proof"],
  };
}

/** Compare N documents' names pairwise and return the worst pair for the UI. */
export function compareAll(
  names: { source: string; value: string }[],
  cfg: NameMatchConfig = DEFAULT_CONFIG,
) {
  const rank: Record<Severity, number> = { OK: 0, WARN: 1, HIGH: 2, CRITICAL: 3 };
  const results: { a: string; b: string; result: NameComparison }[] = [];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      results.push({
        a: names[i].source,
        b: names[j].source,
        result: compareNames(names[i].value, names[j].value, cfg),
      });
    }
  }
  const worst = results.reduce<typeof results[number] | null>(
    (w, r) => (!w || rank[r.result.severity] > rank[w.result.severity] ? r : w),
    null,
  );
  return { results, worst };
}
