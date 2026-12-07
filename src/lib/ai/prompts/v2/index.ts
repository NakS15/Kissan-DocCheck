import type { DocumentType } from "../../../schemas/documents.ts";
import { aadhaarMaskedPrompt } from "./aadhaarMasked.ts";
import { bankPassbookPrompt } from "./bankPassbook.ts";
import { landRecord712Prompt } from "./landRecord712.ts";
import { policyReceiptPrompt } from "./policyReceipt.ts";
import { sowingDeclarationPrompt } from "./sowingDeclaration.ts";

export const extractionPrompts = {
  AADHAAR_MASKED: aadhaarMaskedPrompt,
  BANK_PASSBOOK: bankPassbookPrompt,
  LAND_RECORD_7_12: landRecord712Prompt,
  PMFBY_POLICY_RECEIPT: policyReceiptPrompt,
  SOWING_DECLARATION: sowingDeclarationPrompt,
} satisfies Record<DocumentType, { version: string; text: string }>;
