import { EXTRACTION_RULES } from "./common.ts";

export const bankPassbookPrompt = {
  version: "bank-passbook.v2",
  text: `${EXTRACTION_RULES}

Document: bank passbook or bank-account proof.
Extract exactly:
- documentType: "BANK_PASSBOOK"
- accountHolderName
- accountNumberLast4: only the final four digits, or null
- ifsc: printed IFSC, preserving letters and digits
- bankName
- branch`,
} as const;
