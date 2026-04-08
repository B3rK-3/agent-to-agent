import { z } from "zod";

const adapterEnvSchema = z.object({
  ACP_BACKEND_URL: z.string().url().default("http://localhost:3000"),
});

export type AdapterConfig = z.infer<typeof adapterEnvSchema>;

function loadConfig(): AdapterConfig {
  const parsed = adapterEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const errors = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Adapter config validation failed: ${errors}`);
  }
  return parsed.data;
}

export const config = loadConfig();
