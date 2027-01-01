import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import { traceAgent, traceTools, UncoilClient } from "@uncoil.dev/sdk";
import { z } from "zod";

const server = new McpServer({ name: "orders", version: "1.0.0" });
server.registerTool("get_order", { inputSchema: z.object({ id: z.string() }) }, async ({ id }) => {
  if (id !== "A123") {
    return { isError: true, content: [{ type: "text", text: "Order not found" }] };
  }
  return { content: [{ type: "text", text: "Order A123 has shipped" }] };
});

const mcp = new Client({ name: "order-lookup", version: "1.0.0" });
const uncoil = new UncoilClient({ environment: "development" });
const tools = traceTools({
  get_order: (id: string) => mcp.callTool({ name: "get_order", arguments: { id } }),
}, { client: uncoil });

const run = traceAgent(async () => {
  // The first call resolves. Check the result before trying the corrected ID.
  const order = await tools.get_order("A132");
  if (order.isError) await tools.get_order("A123");
}, { name: "order-lookup", environment: "development" });

async function main() {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverSide);
    await mcp.connect(clientSide);
    await run();
  } finally {
    await Promise.all([mcp.close(), server.close()]);
  }
}

main().catch(() => { console.error("Order lookup failed."); process.exitCode = 1; });
