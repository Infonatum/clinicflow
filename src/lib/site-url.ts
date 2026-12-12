type Env = Record<string, string | undefined>;

/**
 * Public base URL of this deployment, without a trailing slash.
 * BETTER_AUTH_URL wins when set; on Vercel the system variables fill it in otherwise:
 * the production domain for production deployments, the deployment URL for previews.
 */
export function siteUrl(env: Env = process.env): string | undefined {
  const explicit = env.BETTER_AUTH_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  if (env.VERCEL_ENV === "production" && env.VERCEL_PROJECT_PRODUCTION_URL)
    return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (env.VERCEL_URL) return `https://${env.VERCEL_URL}`;
  return undefined;
}

/** Other origins of the same deployment (deployment and branch URLs) that may serve the app. */
export function extraOrigins(env: Env = process.env): string[] {
  return [env.VERCEL_URL, env.VERCEL_BRANCH_URL, env.VERCEL_PROJECT_PRODUCTION_URL]
    .filter((host): host is string => Boolean(host))
    .map((host) => `https://${host}`);
}
