const CROP_ALIASES = new Map<string, string>([
  ["soybean", "soybean"],
  ["soya", "soybean"],
  ["soyabean", "soybean"],
  ["सोयाबीन", "soybean"],
  ["cotton", "cotton"],
  ["कापूस", "cotton"],
  ["कपास", "cotton"],
  ["wheat", "wheat"],
  ["गेहूं", "wheat"],
  ["गहू", "wheat"],
  ["rice", "rice"],
  ["paddy", "rice"],
  ["धान", "rice"],
  ["भात", "rice"],
  ["maize", "maize"],
  ["corn", "maize"],
  ["मक्का", "maize"],
  ["मका", "maize"],
  ["sorghum", "sorghum"],
  ["jowar", "sorghum"],
  ["ज्वार", "sorghum"],
  ["ज्वारी", "sorghum"],
  ["chickpea", "chickpea"],
  ["gram", "chickpea"],
  ["चना", "chickpea"],
  ["हरभरा", "chickpea"],
]);

export function normalizeCropName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const normalized = raw.normalize("NFKC").trim().toLocaleLowerCase("en-US").replace(/\s+/g, " ");
  if (!normalized) return null;
  return CROP_ALIASES.get(normalized) ?? normalized;
}
