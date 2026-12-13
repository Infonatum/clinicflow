import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";
import { blocksPasswordSignIn } from "@/lib/signup";

const handler = toNextJsHandler(auth);

export const GET = handler.GET;

/**
 * In a demo-only deployment (SIGNUP_ENABLED not "true") nobody signs in with a password over HTTP:
 * visitors get a sandbox through the "Try the demo" server action, which calls auth.api directly.
 * Better Auth's disableSignUp already closes /sign-up.
 */
export async function POST(request: Request) {
  if (blocksPasswordSignIn(new URL(request.url).pathname)) return Response.json({ code: "DEMO_ONLY" }, { status: 403 });
  return handler.POST(request);
}
