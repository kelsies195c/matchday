// GET /api/status: upstream budget and cache, to check the quota under load; rewind clock when on. No secrets.
import { clock, rewinding, rewindSpeed, upstream } from "@/server/football";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({
    upstream: upstream().stats(),
    model: Boolean(process.env.OPENUI_LLM_API_KEY),
    rewind: rewinding ? { clock: new Date(clock()).toISOString(), speed: rewindSpeed } : null,
  });
}
