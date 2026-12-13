/** Public sign-up is open unless SIGNUP_ENABLED is "false" (the demo works either way). */
export function signupEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.SIGNUP_ENABLED?.trim().toLowerCase() !== "false";
}
