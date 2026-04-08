import "dotenv/config";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { config } from "./config/adapter.js";

async function main() {
  const transport = new StdioServerTransport();

  console.error(`[ACP MCP Adapter] connecting to backend at ${config.ACP_BACKEND_URL}`);

  await transport.close?.();
}

main().catch((err) => {
  console.error("[ACP MCP Adapter] fatal:", err);
  process.exit(1);
});
