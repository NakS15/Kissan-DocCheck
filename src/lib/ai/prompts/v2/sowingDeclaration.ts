import { EXTRACTION_RULES } from "./common.ts";

export const sowingDeclarationPrompt = {
  version: "sowing-declaration.v2",
  text: `${EXTRACTION_RULES}

Document: farmer's sowing declaration.
Extract exactly:
- documentType: "SOWING_DECLARATION"
- farmerName, exactly as printed
- crop, in the printed language
- sownAreaRaw, including the printed units
- surveyOrGatNumber
- declarationDate: ISO YYYY-MM-DD only when unambiguous; otherwise null`,
} as const;
