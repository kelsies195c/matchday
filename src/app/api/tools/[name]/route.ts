// GET /api/tools/<name>?args=<json>&tz=<minutes>: the tools the screens' Query() statements call.
import { runTool, warm } from "@/server/football";
import { ToolError } from "@/server/tools";
import { UpstreamError } from "@/server/upstream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const url = new URL(req.url);
  let args: Record<string, unknown> = {};
  try {
    const raw = url.searchParams.get("args");
    args = raw ? JSON.parse(raw) : {};
    if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error();
  } catch {
    return Response.json({ error: "args must be a JSON object" }, { status: 400 });
  }
  const tz = Math.max(-840, Math.min(840, Number(url.searchParams.get("tz")) || 0));
  try {
    warm();
    const data = await runTool(name, args, tz);
    const live = name === "team" || (name === "matches" && (args.when === "today" || args.when === "live"));
    // A CDN in front (Amplify) shares one copy between fans, so a crowd can't multiply upstream calls.
    return Response.json(data, { headers: { "Cache-Control": `public, max-age=0, s-maxage=${live ? 20 : 120}, stale-while-revalidate=60` } });
  } catch (err) {
    if (err instanceof ToolError) return Response.json({ error: err.message }, { status: err.status });
    const status = err instanceof UpstreamError && err.status === 429 ? 503 : 502;
    console.error(`[matchday] tool ${name} failed: ${(err as Error).message}`);
    return Response.json({ error: "Live football data is unavailable for a moment. It will retry by itself." }, { status, headers: { "Retry-After": "30" } });
  }
}
