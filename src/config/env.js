import dotenv from "dotenv";

dotenv.config();

const parseBoolean = (value, fallback) => {
  if (value === undefined) {
    return fallback;
  }

  return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
};

export const env = {
  port: Number(process.env.PORT || 4000),
  mongodbUri: process.env.MONGODB_URI || "",
  apifyToken: process.env.APIFY_TOKEN || "",
  apifyZillowActorId: process.env.APIFY_ZILLOW_ACTOR_ID || "maxcopell~zillow-scraper",
  jwtSecret: process.env.JWT_SECRET || "change-me",
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || "change-me-too",
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:5173",
  appName: process.env.APP_NAME || "Property Intel SaaS",
  openaiApiKey: process.env.OPENAI_API_KEY || "",
  openaiModel: process.env.OPENAI_MODEL || "gpt-4.1-mini",
  playwrightExecutablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || "",
  playwrightHeadless: parseBoolean(process.env.PLAYWRIGHT_HEADLESS, false),
  playwrightSlowMo: Number(process.env.PLAYWRIGHT_SLOW_MO || 120),
  superAdminName: process.env.SUPER_ADMIN_NAME || "Platform Admin",
  superAdminEmail: process.env.SUPER_ADMIN_EMAIL || "admin@propertyintel.local",
  superAdminMobile: process.env.SUPER_ADMIN_MOBILE || "9999999999",
  superAdminPassword: process.env.SUPER_ADMIN_PASSWORD || "Admin@123"
};
