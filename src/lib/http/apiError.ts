import { NextResponse } from "next/server";
import { AuthenticationError, AuthorizationError } from "@/lib/auth/requireActor";
import { AadhaarLeakError } from "@/lib/security/aadhaarGuard";
import { RequestOriginError } from "@/lib/security/sameOrigin";
import { PayloadTooLargeError } from "@/lib/http/readBodyLimited";
import { AiProviderError } from "@/lib/ai/providerError";

export function apiError(error: unknown): Response {
  if (error instanceof AuthenticationError) {
    return NextResponse.json({ error: error.message }, { status: 401 });
  }
  if (error instanceof AuthorizationError || error instanceof RequestOriginError) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }
  if (error instanceof AadhaarLeakError) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  if (error instanceof PayloadTooLargeError) {
    return NextResponse.json({ error: error.message }, { status: 413 });
  }
  if (error instanceof AiProviderError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }

  console.error("DocCheck API request failed", error);
  return NextResponse.json({ error: "The request could not be completed." }, { status: 500 });
}
