declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    PAYMENT_PROOFS?: R2Bucket;
    ADMIN_EMAIL?: string;
    OWNER_EMAIL?: string;
    EMAIL_FROM?: string;
    BREVO_API_KEY?: string;
    ADMIN_LOGIN_USERNAME?: string;
    ADMIN_LOGIN_PASSWORD?: string;
    SUPER_ADMIN_LOGIN_USERNAME?: string;
    SUPER_ADMIN_LOGIN_PASSWORD?: string;
    ADMIN_SESSION_SECRET?: string;
    AUTH_PROVIDER?: string;
    CLOUDFLARE_ACCESS_TEAM_DOMAIN?: string;
    CLOUDFLARE_ACCESS_AUD?: string;
  }
}
