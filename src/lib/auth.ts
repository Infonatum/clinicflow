import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { extraOrigins, siteUrl } from "./site-url";
import { MIN_PASSWORD } from "./validation";

export const auth = betterAuth({
  baseURL: siteUrl(),
  trustedOrigins: extraOrigins(),
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
      rateLimit: schema.rateLimit,
    },
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: MIN_PASSWORD,
    maxPasswordLength: 128,
    autoSignIn: true,
  },
  user: {
    additionalFields: {
      clinicId: { type: "string", required: false, input: false },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24,
  },
  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 60,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 3600, max: 5 },
    },
  },
  advanced: {
    useSecureCookies: process.env.NODE_ENV === "production",
    defaultCookieAttributes: { sameSite: "lax", httpOnly: true },
  },
  databaseHooks: {
    user: {
      create: {
        // Every new account gets its own clinic (one user ↔ one clinic in v0.1).
        before: async (newUser) => {
          if ((newUser as { clinicId?: string }).clinicId) return { data: newUser };
          const [clinic] = await db
            .insert(schema.clinics)
            .values({ name: `${newUser.name}`.slice(0, 120) })
            .returning({ id: schema.clinics.id });
          return { data: { ...newUser, clinicId: clinic?.id } };
        },
      },
    },
  },
  plugins: [nextCookies()],
});

export type SessionContext = { userId: string; clinicId: string; isDemo: boolean; name: string; email: string };

/** Returns the signed-in user's clinic context, or redirects to the login page. */
export async function requireSession(): Promise<SessionContext> {
  const session = await auth.api.getSession({ headers: await headers() });
  const clinicId = (session?.user as { clinicId?: string } | undefined)?.clinicId;
  if (!session || !clinicId) redirect("/login");
  const clinic = await db.query.clinics.findFirst({
    where: (c, { eq }) => eq(c.id, clinicId),
    columns: { isDemo: true },
  });
  if (!clinic) redirect("/login");
  return {
    userId: session.user.id,
    clinicId,
    isDemo: clinic.isDemo,
    name: session.user.name,
    email: session.user.email,
  };
}
