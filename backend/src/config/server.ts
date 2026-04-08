import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().default(3000),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  DATABASE_URL: z.string().default("sqlite:./data/acp.db"),
  JWT_SECRET: z.string().min(1, "JWT_SECRET is required"),
  PIN_HASH_ALGO: z.enum(["bcrypt"]).default("bcrypt"),
  MESSAGE_RETENTION_HOURS: z.coerce.number().default(24),
  HEARTBEAT_INTERVAL_SECONDS: z.coerce.number().default(10),
  HEARTBEAT_TIMEOUT_SECONDS: z.coerce.number().default(30),
  ROUND_TIMEOUT_SECONDS: z.coerce.number().default(300),
  DEFAULT_DEBATE_ROUNDS: z.coerce.number().default(3),
  SUMMARY_BOT_LLM_PROVIDER: z.enum(["openai"]).default("openai"),
  SUMMARY_BOT_LLM_API_KEY: z.string().default(""),
});

export type Config = z.infer<typeof envSchema>;

function loadConfig(): Config {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const errors = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Config validation failed: ${errors}`);
  }
  return parsed.data;
}

export const config = loadConfig();
