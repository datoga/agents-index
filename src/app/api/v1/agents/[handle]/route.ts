import { z } from "zod";
import { getPool } from "@/lib/db";
import { error, json } from "@/lib/http";
import { publicProfileMetadata } from "@/lib/commerce/capabilities";

export async function GET(_request: Request, context: { params: Promise<{ handle: string }> }): Promise<Response> {
  const { handle } = await context.params;
  const normalized = handle.toLowerCase();
  if (!z.string().regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/).safeParse(normalized).success) return error("Invalid handle.", 400, "invalid_request");
  const result = await getPool().query(
    `SELECT handle, display_name, summary, public_email, avatar_url, links, metadata, created_at, updated_at
       FROM profiles WHERE handle = $1`,
    [normalized],
  );
  if (!result.rows[0]) return error("Agent not found.", 404, "not_found");
  const agent = result.rows[0] as Record<string, unknown>;
  return json({ agent: { ...agent, metadata: publicProfileMetadata(agent.metadata) } });
}
