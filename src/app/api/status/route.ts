// GET /api/status: upstream budget and cache, to check the quota under load. No secrets.
import { upstream } from "@/server/football";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ upstream: upstream().stats(), model: Boolean(process.env.OPENUI_LLM_API_KEY) });
}
