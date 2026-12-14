// Every sports part, drawn from tool results over recorded football-data.org responses.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { head2head, matches, scorers, standings, team } from "@/server/tools";
import {
  FixtureListView,
  FormStripView,
  H2HRecordView,
  MetricView,
  ScoreCardView,
  ScoreCardsView,
  ScreenView,
  SectionView,
  StatBarView,
  TableSliceView,
  TableView,
  TeamHeaderView,
  VersusView,
} from "@/components/parts";
import { ctx, NOW } from "./fixtures";

const html = (el: ReactElement) => renderToStaticMarkup(el);
const count = (s: string, needle: string) => s.split(needle).length - 1;

describe("parts on recorded data", () => {
  it("TeamHeader: crest, name, position", async () => {
    const t = await team({ team: 57 }, ctx());
    const out = html(<TeamHeaderView data={t} />);
    expect(out).toContain("Arsenal");
    expect(out).toContain("1st");
    expect(out).toContain("crests.football-data.org/57");
  });

  it("FormStrip: five results with opponents and scores", async () => {
    const t = await team({ team: 57 }, ctx());
    const out = html(<FormStripView items={t.form} label="Last five" />);
    expect(count(out, 'class="chip chip--')).toBe(5);
    expect(out).toMatch(/\d–\d/);
  });

  it("FormStrip also takes a standings row's W/D/L list", async () => {
    const s = await standings({ competition: "PL", zone: "top", size: 1 }, ctx());
    const out = html(<FormStripView items={s.rows[0].form} />);
    expect(count(out, "chip--W") + count(out, "chip--D") + count(out, "chip--L")).toBe(5);
  });

  it("ScoreCard: a live match shows its score and the live badge", async () => {
    const today = await matches({ when: "live" }, ctx());
    const out = html(<ScoreCardView match={today.rows[0]} />);
    expect(out).toContain("badge--live");
    expect(out).toContain('data-status="live"');
    expect(out).toContain(`data-match="${today.rows[0].id}"`);
    expect(out).toMatch(/score__goals num">\d/);
  });

  it("ScoreCard: an upcoming match shows kick-off, no score", async () => {
    const t = await team({ team: 57 }, ctx());
    const out = html(<ScoreCardView match={t.next} />);
    expect(out).toContain("badge--ko");
    expect(out).toContain("Bournemouth");
  });

  it("ScoreCards: one card per match, and the empty text", async () => {
    const today = await matches({ when: "today" }, ctx());
    expect(count(html(<ScoreCardsView matches={today.rows} />), "data-match=")).toBe(today.rows.length);
    expect(html(<ScoreCardsView matches={[]} empty="Nothing on." />)).toContain("Nothing on.");
  });

  it("FixtureList: grouped by day, times or scores per line", async () => {
    const up = await matches({ competition: "PL", when: "upcoming", days: 10 }, ctx());
    // Day labels are relative to the reader's today: pin it to the night the fixtures were recorded.
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const out = html(<FixtureListView matches={up.rows} />);
    vi.useRealTimers();
    expect(count(out, "data-match=")).toBe(up.rows.length);
    expect(out).toContain("fixtures__day");
    expect(out).toContain("Tomorrow");
  });

  it("TableSlice gaps: relegation zone, safety gaps, legend", async () => {
    const s = await standings({ competition: "PD", zone: "bottom", size: 6 }, ctx());
    const out = html(<TableSliceView standings={s} columns="gaps" />);
    expect(count(out, "<tr class=\"z-rel")).toBe(3);
    expect(out).toContain("Safety");
    expect(out).toContain("Relegation");
  });

  it("TableSlice highlights the asked team", async () => {
    const s = await standings({ team: 57 }, ctx());
    expect(html(<TableSliceView standings={s} />)).toMatch(/is-hl[^>]*>[\s\S]*?Arsenal/);
  });

  it("Versus + StatBar: team colours, best side marked", async () => {
    const a = await team({ team: 5 }, ctx());
    const b = await team({ team: 4 }, ctx());
    const out = html(
      <VersusView a={a} b={b}>
        <StatBarView label="Points" left={a.points} right={b.points} />
      </VersusView>,
    );
    expect(out).toContain("Bayern");
    expect(out).toContain("Dortmund");
    expect(out).toContain("is-best");
  });

  it("H2HRecord: wins, draws and goals", async () => {
    const h = await head2head({ teamA: 57, teamB: 1044 }, ctx());
    const out = html(<H2HRecordView data={h} />);
    expect(out).toContain("Arsenal wins");
    expect(out).toContain(`Last ${h.played} meetings`);
  });

  it("Table: plucked columns, team cells with crests", async () => {
    const s = await scorers({ competition: "PL", limit: 5 }, ctx());
    const out = html(
      <TableView
        columns={[
          { label: "Player", values: s.rows.map((r) => r.player) },
          { label: "Club", values: s.rows.map((r) => r.team), kind: "team" },
          { label: "Goals", values: s.rows.map((r) => r.goals), kind: "number" },
        ]}
      />,
    );
    expect(out).toContain("Haaland");
    expect(count(out, "<tr>")).toBe(6);
  });

  it("parts draw a placeholder on the empty defaults the model writes", () => {
    expect(html(<TeamHeaderView data={{ team: {} }} />)).toContain("teamhead--loading");
    expect(html(<TableSliceView standings={{ rows: [] }} />)).toContain("table--loading");
    expect(html(<MetricView label="Points" value={null} />)).toContain("–");
    expect(html(<ScoreCardView match={null} />)).toContain("score--loading");
  });

  it("ScoreCards: a busy day becomes a board with one heading per competition, live first", async () => {
    const m = await matches({ when: "today" }, ctx());
    const out = html(<ScoreCardsView matches={m.rows} />);
    const comps = new Set(m.rows.map((r) => r.compName));
    expect(count(out, 'class="board__comp"')).toBe(comps.size);
    const first = out.indexOf('class="board__comp"');
    expect(out.slice(first, first + 300)).toContain("live</span>");
    expect(count(out, "data-match=")).toBe(m.rows.length);
  });

  it("drops a subtitle or label that only repeats its heading", () => {
    expect(html(<ScreenView title="Bundesliga Matchday 14" subtitle="Matchday 14"><i /></ScreenView>)).not.toContain("screen__dek");
    expect(html(<ScreenView title="This weekend in PL" subtitle="Premier League"><i /></ScreenView>)).toContain("Premier League");
    const out = html(
      <SectionView title="Last five">
        <FormStripView items={["W", "D", "L"]} label="Last five" />
      </SectionView>,
    );
    expect(out).not.toContain("form__label");
  });
});
