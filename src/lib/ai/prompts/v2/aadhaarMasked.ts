import { EXTRACTION_RULES } from "./common.ts";

export const aadhaarMaskedPrompt = {
  version: "aadhaar-masked.v2",
  text: `${EXTRACTION_RULES}

Document: masked Aadhaar identity page.
Extract exactly:
- documentType: "AADHAAR_MASKED"
- name: printed name
- nameLocalScript: the name in the original local script, if printed; do not translate it
- aadhaarLast4: only the final four visible digits, or null. Never transcribe any preceding digits.`,
} as const;
