// Matchday's OpenUI component library: small, generic sports parts the model composes into a screen.
// `npm run spec` turns this file into src/generated/spec.json, which the server uses for the prompt and the guard.

import { action, createLibrary, defineComponent, reactive, useIsQueryLoading } from "@openuidev/react-lang";
import { z } from "zod/v4";
import {
  FixtureListView,
  FormStripView,
  H2HRecordView,
  MetricView,
  NoteView,
  RowView,
  ScoreCardView,
  ScoreCardsView,
  ScreenView,
  SectionView,
  StatBarView,
  TableSliceView,
  TableView,
  TagView,
  TeamHeaderView,
  TextView,
  VersusView,
} from "../components/parts";
import { CalendarButtonView, FollowButtonView, FollowUpsView, NotCoveredView, PickerView, StepperView } from "../components/controls";

const data = z.any();
const str = (v: unknown) => (v == null ? undefined : String(v));

const Text = defineComponent({
  name: "Text",
  description: "One short sentence. Never a number you typed.",
  props: z.object({ content: z.any(), tone: z.enum(["body", "muted", "lead"]).optional() }),
  component: ({ props }) => <TextView content={props.content} tone={props.tone} />,
});

const Note = defineComponent({
  name: "Note",
  description: "A highlighted aside: what the data can't show, or a tip.",
  props: z.object({ title: z.string(), body: z.any().optional() }),
  component: ({ props }) => <NoteView title={props.title} body={props.body} />,
});

const Tag = defineComponent({
  name: "Tag",
  description: "A small label, e.g. Tag(t.competition.name). tone live|good|bad|plain.",
  props: z.object({ text: z.any(), tone: z.enum(["plain", "live", "good", "bad"]).optional() }),
  component: ({ props }) => <TagView text={props.text} tone={props.tone} />,
});

const Metric = defineComponent({
  name: "Metric",
  description: "One big number with a label; value is a Query field, e.g. Metric(\"Points\", t.points).",
  props: z.object({ label: z.string(), value: z.any(), hint: z.any().optional() }),
  component: ({ props }) => <MetricView label={props.label} value={props.value} hint={str(props.hint)} />,
});

const TeamHeader = defineComponent({
  name: "TeamHeader",
  description: "A club's masthead: crest, colours, coach, ground, league position. Pass the whole team result.",
  props: z.object({ team: data }),
  component: ({ props }) => <TeamHeaderView data={props.team} />,
});

const FormStrip = defineComponent({
  name: "FormStrip",
  description: "Last results as W/D/L chips with opponent and score, oldest to latest. items = team.form (matches) or a standings row's form.",
  props: z.object({ items: data, label: z.string().optional() }),
  component: ({ props }) => <FormStripView items={props.items} label={props.label} />,
});

const ScoreCard = defineComponent({
  name: "ScoreCard",
  description: "One match, large: crests, score or kick-off time in the reader's timezone, live badge. match = one match, e.g. t.next or t.last.",
  props: z.object({ match: data }),
  component: ({ props }) => <ScoreCardView match={props.match} />,
});

const ScoreCards = defineComponent({
  name: "ScoreCards",
  description: "A grid of compact score cards, best for live and today's matches. matches = a matches result's rows.",
  props: z.object({ matches: data, empty: z.string().optional() }),
  component: function ScoreCardsPart({ props }) {
    return <ScoreCardsView matches={props.matches} empty={props.empty} loading={useIsQueryLoading()} />;
  },
});

const FixtureList = defineComponent({
  name: "FixtureList",
  description: "Compact list of matches, one line each, grouped by day (default), competition, matchday or none. Kick-off times are shown in the reader's timezone.",
  props: z.object({ matches: data, groupBy: z.enum(["day", "competition", "matchday", "none"]).optional(), empty: z.string().optional() }),
  component: function FixtureListPart({ props }) {
    return <FixtureListView matches={props.matches} groupBy={props.groupBy} empty={props.empty} loading={useIsQueryLoading()} />;
  },
});

const TableSlice = defineComponent({
  name: "TableSlice",
  description:
    "League table rows with zone colours and a legend. standings = the whole standings result. columns: compact (P GD form Pts), full (adds W D L GF GA), gaps (points to the safety line and matches left: relegation), race (points behind the leader: title race). highlight = team id(s) to mark.",
  props: z.object({ standings: data, columns: z.enum(["compact", "full", "gaps", "race"]).optional(), highlight: z.any().optional() }),
  component: ({ props }) => <TableSliceView standings={props.standings} columns={props.columns} highlight={props.highlight} />,
});

const StatBar = defineComponent({
  name: "StatBar",
  description: "Two numbers face to face with a split bar, coloured by the teams of the enclosing Versus. left/right are Query fields. lowerIsBetter for goals conceded.",
  props: z.object({ label: z.string(), left: z.any(), right: z.any(), lowerIsBetter: z.boolean().optional() }),
  component: ({ props }) => <StatBarView label={props.label} left={props.left} right={props.right} lowerIsBetter={props.lowerIsBetter} />,
});

const Versus = defineComponent({
  name: "Versus",
  description: "Two clubs side by side (crests, names, colours) above a list of StatBars or other parts. teamA/teamB = team results or TeamRefs.",
  props: z.object({ teamA: data, teamB: data, children: z.array(z.any()) }),
  component: ({ props, renderNode }) => (
    <VersusView a={props.teamA} b={props.teamB}>
      {renderNode(props.children)}
    </VersusView>
  ),
});

const H2HRecord = defineComponent({
  name: "H2HRecord",
  description: "Head-to-head record: wins, draws, wins as a split bar with goals. Pass the whole head2head result.",
  props: z.object({ h2h: data }),
  component: ({ props }) => <H2HRecordView data={props.h2h} />,
});

const Col = defineComponent({
  name: "Col",
  description: "A Table column: label and a plucked list, e.g. Col(\"Goals\", s.rows.goals, \"number\"). kind team draws crest + name.",
  props: z.object({ label: z.string(), values: z.any(), kind: z.enum(["text", "number", "team", "date"]).optional() }),
  component: () => null,
});

const Table = defineComponent({
  name: "Table",
  description: "A plain table from columns, for lists that have no dedicated part (top scorers...).",
  props: z.object({ columns: z.array(Col.ref) }),
  component: ({ props }) => (
    <TableView
      columns={(props.columns ?? []).map((c) => {
        const p = (c as { props?: { label: string; values: unknown; kind?: string } })?.props;
        return { label: p?.label ?? "", values: p?.values, kind: p?.kind };
      })}
    />
  ),
});

const Picker = defineComponent({
  name: "Picker",
  description: "A select bound to a $variable, so Queries that read it re-run with no model call. items = rows with value/label (teams or competitions tool), value = $variable.",
  props: z.object({ label: z.string(), items: data, value: reactive(z.any()) }),
  component: ({ props }) => <PickerView label={props.label} items={props.items} value={props.value} />,
});

const Stepper = defineComponent({
  name: "Stepper",
  description: "‹ Matchday 16 › buttons bound to a numeric $variable. start = the number shown while the $variable is null (e.g. r.matchday from the matches result).",
  props: z.object({ label: z.string(), value: reactive(z.any()), min: z.number().optional(), max: z.number().optional(), start: z.any().optional() }),
  component: ({ props }) => <StepperView label={props.label} value={props.value} min={props.min} max={props.max} start={props.start} />,
});

const FollowUps = defineComponent({
  name: "FollowUps",
  description: "2-3 short follow-up questions the fan can tap; each opens a new screen.",
  props: z.object({ items: z.array(z.string()) }),
  component: ({ props }) => <FollowUpsView items={props.items} />,
});

const FollowButton = defineComponent({
  name: "FollowButton",
  description:
    "Follow a club: its live card goes on My Matchday and the fan gets an alert for kick-off, goals and full time. team = the team result (t) or a TeamRef; action = @Run(f) where f = Mutation(\"follow\", {team: <id>}).",
  props: z.object({ team: data, action: action().optional() }),
  component: ({ props }) => <FollowButtonView team={props.team} action={props.action} />,
});

const CalendarButton = defineComponent({
  name: "CalendarButton",
  description: "Download the club's fixtures still to come as a calendar file. team = the team result or a TeamRef; action = @Run(c) where c = Mutation(\"calendar\", {team: <id>}).",
  props: z.object({ team: data, action: action().optional() }),
  component: ({ props }) => <CalendarButtonView team={props.team} action={props.action} />,
});

const NotCovered = defineComponent({
  name: "NotCovered",
  description: "The answer when the fan asks about a club, league, cup or player's club the data doesn't have: says so and lists the covered competitions as taps. asked = what they named, e.g. \"Celtic\"; reason = optional short sentence.",
  props: z.object({ asked: z.string(), reason: z.string().optional() }),
  component: ({ props }) => <NotCoveredView asked={props.asked} reason={props.reason} />,
});

const Row = defineComponent({
  name: "Row",
  description: "Small parts side by side (Metrics, Tags, Pickers, FollowButton and CalendarButton). Wraps on phones.",
  props: z.object({ children: z.array(z.any()) }),
  component: ({ props, renderNode }) => <RowView>{renderNode(props.children)}</RowView>,
});

const Section = defineComponent({
  name: "Section",
  description: "A titled block of the screen. Sections sit in two columns on wide screens; wide=true spans both.",
  props: z.object({ title: z.string().optional(), children: z.array(z.any()), wide: z.boolean().optional() }),
  component: ({ props, renderNode }) => (
    <SectionView title={props.title} wide={props.wide}>
      {renderNode(props.children)}
    </SectionView>
  ),
});

const Screen = defineComponent({
  name: "Screen",
  description: "The whole screen: a headline (2-5 words), a one-line subtitle, then its blocks.",
  props: z.object({ title: z.any(), subtitle: z.any().optional(), children: z.array(z.any()) }),
  component: ({ props, renderNode }) => (
    <ScreenView title={str(props.title)} subtitle={str(props.subtitle)}>
      {renderNode(props.children)}
    </ScreenView>
  ),
});

export const library = createLibrary({
  root: "Screen",
  components: [Screen, Section, Row, TeamHeader, FormStrip, ScoreCard, ScoreCards, FixtureList, TableSlice, Versus, StatBar, H2HRecord, Metric, Tag, Table, Col, Text, Note, NotCovered, Picker, Stepper, FollowButton, CalendarButton, FollowUps],
  componentGroups: [
    { name: "Layout", components: ["Screen", "Section", "Row"] },
    { name: "Football", components: ["TeamHeader", "FormStrip", "ScoreCard", "ScoreCards", "FixtureList", "TableSlice", "Versus", "StatBar", "H2HRecord"] },
    { name: "Generic", components: ["Metric", "Tag", "Table", "Col", "Text", "Note", "NotCovered"] },
    { name: "Filters and follow-ups", components: ["Picker", "Stepper", "FollowUps"] },
    { name: "Actions (Mutations)", components: ["FollowButton", "CalendarButton"] },
  ],
});
