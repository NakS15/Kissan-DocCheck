import { auth } from "@/auth";
import { prisma } from "@/lib/db";

export class AuthenticationError extends Error {
  readonly status = 401;

  constructor() {
    super("Authentication is required.");
    this.name = "AuthenticationError";
  }
}

export class AuthorizationError extends Error {
  readonly status = 403;

  constructor() {
    super("You do not have permission to perform this action.");
    this.name = "AuthorizationError";
  }
}

export async function requireActor() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) throw new AuthenticationError();

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, organisationId: true, role: true, active: true },
  });
  if (!user?.active) throw new AuthenticationError();
  let farmerId: string | undefined;
  if (user.role === "farmer") {
    const linked = await prisma.user.findFirst({
      where: { id: user.id, active: true, role: "farmer", organisationId: user.organisationId },
      select: { farmerId: true, farmer: { select: { organisationId: true } } },
    });
    if (!linked?.farmerId || linked.farmer?.organisationId !== user.organisationId) {
      throw new AuthorizationError();
    }
    farmerId = linked.farmerId;
  }

  return {
    id: user.id,
    organisationId: user.organisationId,
    role: user.role,
    farmerId,
  };
}

export function requireOperator(actor: Awaited<ReturnType<typeof requireActor>>) {
  if (actor.role !== "admin" && actor.role !== "operator") throw new AuthorizationError();
}

export function requireAdmin(actor: Awaited<ReturnType<typeof requireActor>>) {
  if (actor.role !== "admin") throw new AuthorizationError();
}
