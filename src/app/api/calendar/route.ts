// GET /api/calendar?team=57: the club's fixtures still to come as an .ics file. Calendar apps can also
// subscribe to this URL (webcal://) and refresh it, so moved kick-off times follow.
import { clock, upstream, warm } from "@/server/football";
import { slug, toIcs } from "@/server/ics";
import { fixturesAhead, ToolError } from "@/server/tools";
import { UpstreamError } from "@/server/upstream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  try {
    warm();
    const data = await fixturesAhead({ team: url.searchParams.get("team") }, { up: upstream(), now: clock(), tz: 0 });
    const body = toIcs(data.team, data.rows, clock(), `${url.origin}/`);
    const download = url.searchParams.get("download") !== "0";
    return new Response(body, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        ...(download ? { "Content-Disposition": `attachment; filename="matchday-${slug(data.team.name)}.ics"` } : {}),
        "X-Fixture-Count": String(data.rows.length),
        "Cache-Control": "public, max-age=0, s-maxage=1800, stale-while-revalidate=3600",
      },
    });
  } catch (err) {
    if (err instanceof ToolError) return Response.json({ error: err.message }, { status: err.status });
    const status = err instanceof UpstreamError && err.status === 429 ? 503 : 502;
    console.error(`[matchday] calendar failed: ${(err as Error).message}`);
    return Response.json({ error: "Fixtures are unavailable for a moment. Try again in a minute." }, { status, headers: { "Retry-After": "30" } });
  }
}
