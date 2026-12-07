import type { DocumentType, DocumentExtraction } from "../schemas/documents.ts";

export function createEmptyExtraction(documentType: DocumentType): DocumentExtraction {
  const blank = <T extends string | number = string>(value: T | null = null) => ({
    value,
    confidence: 0,
    sourceText: null,
  });
  switch (documentType) {
    case "AADHAAR_MASKED":
      return {
        documentType,
        name: blank(),
        nameLocalScript: blank(),
        aadhaarLast4: blank(),
      };
    case "BANK_PASSBOOK":
      return {
        documentType,
        accountHolderName: blank(),
        accountNumberLast4: blank(),
        ifsc: blank(),
        bankName: blank(),
        branch: blank(),
      };
    case "LAND_RECORD_7_12":
      return {
        documentType,
        holderNames: [blank()],
        surveyOrGatNumber: blank(),
        village: blank(),
        taluka: blank(),
        district: blank(),
        areaRaw: blank(),
        extractDate: blank(),
        cropsListed: [],
      };
    case "PMFBY_POLICY_RECEIPT":
      return {
        documentType,
        applicationOrPolicyNumber: blank(),
        farmerName: blank(),
        insuredCrop: blank(),
        insuredAreaRaw: blank(),
        season: blank<"KHARIF" | "RABI" | "SUMMER">(),
        seasonYear: blank<number>(),
        surveyOrGatNumber: blank(),
        premiumPaidPaise: blank<number>(),
      };
    case "SOWING_DECLARATION":
      return {
        documentType,
        farmerName: blank(),
        crop: blank(),
        sownAreaRaw: blank(),
        surveyOrGatNumber: blank(),
        declarationDate: blank(),
      };
  }
}
