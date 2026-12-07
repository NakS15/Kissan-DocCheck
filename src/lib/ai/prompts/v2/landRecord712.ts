import { EXTRACTION_RULES } from "./common.ts";

export const landRecord712Prompt = {
  version: "land-record-7-12.v2",
  text: [
    EXTRACTION_RULES,
    "",
    "Document: Maharashtra 7/12 (Satbara) land extract.",
    "Extract exactly:",
    '- documentType: "LAND_RECORD_7_12"',
    "- holderNames: every holder name in printed order, preserving each name's original script",
    "- surveyOrGatNumber",
    "- village",
    "- taluka",
    "- district",
    "- areaRaw: copy the area notation and units exactly",
    "- extractDate: ISO YYYY-MM-DD only when unambiguous; otherwise null",
    "- cropsListed: every visibly listed crop as a separate field",
    "",
    "Do not translate administrative place names or crop names.",
  ].join("\n"),
} as const;
