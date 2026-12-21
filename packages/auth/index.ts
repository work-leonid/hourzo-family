import { betterAuth } from "better-auth";
import { emailOTP } from "better-auth/plugins/email-otp";

declare global {
  interface Env {
    BETTER_AUTH_SECRET: string;
    CALENDAR_KEY: string;
    SITE_ORIGIN?: string;
    GOOGLE_ID?: string;
    GOOGLE_SECRET?: string;
  }
}
export const isLocal = (env: Env) =>
  /^http:\/\/127\.0\.0\.1:878[78]$/.test(env.ORIGIN);
export function authentication(env: Env) {
  const local = isLocal(env);
  return betterAuth({
    appName: "Hourzo",
    baseURL: env.ORIGIN,
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB,
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    rateLimit: { enabled: !local, storage: "database", window: 60, max: 60 },
    trustedOrigins: [env.ORIGIN],
    account: { encryptOAuthTokens: true },
    socialProviders:
      env.GOOGLE_ID && env.GOOGLE_SECRET
        ? {
            google: {
              clientId: env.GOOGLE_ID,
              clientSecret: env.GOOGLE_SECRET,
            },
          }
        : {},
    plugins: local
      ? [
          emailOTP({
            storeOTP: "hashed",
            expiresIn: 300,
            allowedAttempts: 3,
            async sendVerificationOTP({ otp, type }) {
              if (!local || type !== "sign-in")
                throw Error("Unsupported verification");
              console.log("Hourzo local code", otp);
            },
          }),
        ]
      : [],
  });
}
