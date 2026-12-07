export default async function globalSetup() {
  const missing = ["DATABASE_URL", "DOCHECK_E2E_EMAIL", "DOCHECK_E2E_PASSWORD"]
    .filter((name) => !process.env[name]);
  if (missing.length > 0) {
    throw new Error(`E2E requires environment variables: ${missing.join(", ")}.`);
  }
}
