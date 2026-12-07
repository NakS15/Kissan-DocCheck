import { EXTRACTION_RULES } from "./common.ts";

export const policyReceiptPrompt = {
  version: "pmfby-policy-receipt.v1",
  text: `${EXTRACTION_RULES}

Document: crop-insurance policy, application receipt, or premium receipt.
Extract exactly:
- documentType: "PMFBY_POLICY_RECEIPT"
- applicationOrPolicyNumber
- farmerName, exactly as printed
- insuredCrop, in the printed language
- insuredAreaRaw, including the printed units
- season: KHARIF, RABI, or SUMMER only when clearly shown; otherwise null
- seasonYear: integer only when clearly shown; otherwise null
- surveyOrGatNumber
- premiumPaidPaise: integer paise only if the document explicitly states an unambiguous amount in rupees; convert rupees to paise by multiplying by 100. Never return a decimal or guess.`,
} as const;
