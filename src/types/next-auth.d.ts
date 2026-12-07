import "next-auth";
import "next-auth/jwt";
import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface User {
    role: "admin" | "operator" | "farmer";
    organisationId: string;
  }

  interface Session {
    user: {
      id: string;
      role: "admin" | "operator" | "farmer";
      organisationId: string;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    role?: "admin" | "operator" | "farmer";
    organisationId?: string;
  }
}
