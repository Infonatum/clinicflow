import { createHash, createHmac } from "node:crypto";

/** Mirrors assistant/auth_token.py: base64url(JSON with sorted keys) + "." + base64url(HMAC-SHA256). */
export function signAssistantToken(
  claims: { clinic_id: string; locale: string; today: string },
  secret: string,
  ttlSeconds = 60,
): string {
  if (secret.length < 32) throw new Error("ASSISTANT_TOKEN_SECRET must have at least 32 characters");
  const payload = {
    clinic_id: claims.clinic_id,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    locale: claims.locale,
    today: claims.today,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${mac}`;
}

export function hashIp(ip: string, secret: string): string {
  return createHash("sha256").update(`${secret}:${ip}`).digest("hex").slice(0, 32);
}
