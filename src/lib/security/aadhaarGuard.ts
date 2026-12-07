const FULL_AADHAAR_LIKE = /(?:\d[\s-]?){11}\d/;

export class AadhaarLeakError extends Error {
  constructor() {
    super("A stored value contains a 12-digit number and was rejected.");
    this.name = "AadhaarLeakError";
  }
}

export function assertNoFullAadhaar(value: unknown): void {
  const visited = new WeakSet<object>();

  const inspect = (item: unknown): void => {
    if (typeof item === "string") {
      if (FULL_AADHAAR_LIKE.test(item)) throw new AadhaarLeakError();
      return;
    }

    if (item === null || typeof item !== "object" || item instanceof Date) return;
    if (visited.has(item)) return;
    visited.add(item);

    if (Array.isArray(item)) {
      for (const entry of item) inspect(entry);
      return;
    }

    for (const entry of Object.values(item)) inspect(entry);
  };

  inspect(value);
}
