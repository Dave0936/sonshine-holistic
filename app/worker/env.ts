export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  /** "true" opens the demo: staff pick a demo login, and customer sign-in codes are shown on screen when no email sender is set. Never with real customers. */
  DEMO_AUTH?: string;
  /** Cloudflare Access for Studio Management: team domain (your-team.cloudflareaccess.com) and the application's AUD tag. */
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  /** Owner sign-in emails, comma-separated. Anyone else needs an owner or admin profile with their email. */
  OWNER_EMAILS?: string;
  /** Resend, for sign-in codes. Secrets. */
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  /** The app's address, for links in emails. */
  PUBLIC_BASE_URL?: string;
}

export const accessEnabled = (env: Env) => Boolean(env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD);
/** Demo logins only when asked for, and never once Access is set up. */
export const demoEnabled = (env: Env) => env.DEMO_AUTH === 'true' && !accessEnabled(env);
export const emailsOn = (env: Env) => Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);
export const staffSignIn = (env: Env): 'access' | 'demo' | 'none' => (accessEnabled(env) ? 'access' : demoEnabled(env) ? 'demo' : 'none');
