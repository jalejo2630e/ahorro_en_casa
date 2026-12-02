import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { authorizeRemoteMcp } from "@/mcp/auth";
import { createMcpServer } from "@/mcp/server";

/**
 * MCP para la IA del celular (p. ej. el conector personalizado de Claude, que no deja poner cabeceras): la clave va en
 * la propia dirección, /api/mcp/<MCP_REMOTE_TOKEN>. Sin MCP_REMOTE_TOKEN (mínimo 32 caracteres) queda apagado.
 */
async function handle(req: Request, ctx: RouteContext<"/api/mcp/[token]">): Promise<Response> {
  const { token } = await ctx.params;
  const denied = authorizeRemoteMcp(token);
  if (denied) return denied;
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await createMcpServer().connect(transport);
  return transport.handleRequest(req);
}

export { handle as GET, handle as POST, handle as DELETE };
