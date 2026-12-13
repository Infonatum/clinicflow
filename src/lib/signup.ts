/**
 * Real sign-up and log-in are off unless SIGNUP_ENABLED is "true". While off, the login and sign-up
 * screens stay visible as placeholders: submitting them writes nothing and offers the demo instead.
 */
export function signupEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.SIGNUP_ENABLED?.trim().toLowerCase() === "true";
}

/** True for Better Auth's password sign-in route while the deployment is demo-only (see the auth route). */
export function blocksPasswordSignIn(pathname: string, env: Record<string, string | undefined> = process.env) {
  return !signupEnabled(env) && /\/sign-in\/email\/*$/i.test(pathname);
}
