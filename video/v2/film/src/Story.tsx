// Matchday v2 demo film. Matchday's own look: a deep pitch-green backdrop with faint mowing stripes, the app's
// fonts (Big Shoulders for headlines, Barlow for text) and its live yellow. The real app (CDP screencast at 2x,
// never mocked up) is shown as cropped floating cards; each card has a camera (crop rect + zoom keyframes) that
// eases between framings. Model waits are jump-cut, nothing is sped up. Timeline and voice cues: timeline.json.
import React from 'react';
import {AbsoluteFill, Easing, OffthreadVideo, Sequence, continueRender, delayRender, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import TL from './timeline.json';

export const FPS = TL.fps;
export const W = 1920;
export const H = 1080;
export const STORY_FRAMES = Math.round(TL.duration * FPS);
const fr = (s: number) => Math.round(s * FPS);
const CLAMP = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
const OUT = Easing.bezier(0.16, 1, 0.3, 1);
const IN = Easing.bezier(0.5, 0, 0.75, 0);
const INOUT = Easing.bezier(0.45, 0, 0.25, 1);

const C = {
	pitch: '#0c2a1b',
	pitch2: '#103724',
	ink: '#ffffff',
	soft: '#cfe3d6',
	muted: '#8fb3a0',
	live: '#f2c200',
	liveInk: '#1a1400',
};
const DISPLAY = '"Big Shoulders", "Barlow", sans-serif';
const BODY = 'Barlow, sans-serif';

// ---------------------------------------------------------------- fonts
const FONTS: [string, string, string][] = [
	['Big Shoulders', 'fonts/bigshoulders.woff2', '100 900'],
	['Barlow', 'fonts/barlow-400.woff2', '400'],
	['Barlow', 'fonts/barlow-500.woff2', '500'],
	['Barlow', 'fonts/barlow-600.woff2', '600'],
	['Barlow', 'fonts/barlow-700.woff2', '700'],
];
let fontsLoading: Promise<void> | null = null;
const useFonts = () => {
	const [handle] = React.useState(() => delayRender('fonts'));
	React.useEffect(() => {
		fontsLoading =
			fontsLoading ??
			Promise.all(
				FONTS.map(([family, file, weight]) =>
					new FontFace(family, `url(${staticFile(file)})`, {weight}).load().then((f) => {
						document.fonts.add(f);
					}),
				),
			).then(() => undefined);
		fontsLoading.then(() => continueRender(handle));
	}, [handle]);
};

// ---------------------------------------------------------------- beats and time
type Seg = [number, number, number];
type BeatName = keyof typeof TL.beats;
const B = (name: BeatName) => TL.beats[name] as {at: number; take: string; segs: Seg[]};
const beatDur = (name: BeatName) => B(name).segs.reduce((n, [a, b, r]) => n + (b - a) / r, 0);
/** Film time of a source time inside a beat. */
const ft = (name: BeatName, src: number) => {
	const {at, segs} = B(name);
	let acc = at;
	for (const [a, b, r] of segs) {
		if (src <= b) return acc + Math.max(0, src - a) / r;
		acc += (b - a) / r;
	}
	return acc;
};

const blurInOut = (f: number, a: number, b: number, o: {inDur?: number; outDur?: number; blur?: number; rise?: number} = {}) => {
	const {inDur = 12, outDur = 10, blur = 16, rise = 10} = o;
	const pin = interpolate(f, [a, a + inDur], [0, 1], {...CLAMP, easing: OUT});
	const pout = interpolate(f, [b - outDur, b], [0, 1], {...CLAMP, easing: IN});
	return {
		opacity: Math.min(pin * 1.5, 1) * (1 - pout),
		filter: `blur(${(blur * (1 - pin) + blur * pout).toFixed(2)}px)`,
		transform: `translateY(${(rise * (1 - pin)).toFixed(2)}px)`,
	};
};

// ---------------------------------------------------------------- backdrop: pitch at night
const Backdrop: React.FC = () => {
	const f = useCurrentFrame();
	const t = f / FPS;
	return (
		<AbsoluteFill style={{background: `linear-gradient(180deg, ${C.pitch2} 0%, ${C.pitch} 70%, #08200f 100%)`}}>
			<AbsoluteFill
				style={{
					inset: -200,
					transform: `translateX(${(-t * 6).toFixed(2)}px) rotate(-8deg) scale(1.15)`,
					backgroundImage: 'repeating-linear-gradient(90deg, rgba(255,255,255,0.028) 0 150px, rgba(255,255,255,0) 150px 300px)',
					maskImage: 'radial-gradient(80% 75% at 50% 55%, black 20%, transparent 100%)',
				}}
			/>
			<AbsoluteFill
				style={{
					background: [
						`radial-gradient(38% 46% at ${88 + Math.sin(t / 8) * 3}% ${-4 + Math.cos(t / 7) * 3}%, rgba(242,194,0,0.13), rgba(242,194,0,0) 70%)`,
						`radial-gradient(50% 60% at ${8 + Math.sin(t / 9) * 4}% ${104 + Math.sin(t / 6) * 3}%, rgba(80,190,120,0.16), rgba(80,190,120,0) 72%)`,
						'radial-gradient(120% 90% at 50% 50%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.35) 100%)',
					].join(','),
				}}
			/>
		</AbsoluteFill>
	);
};

// ---------------------------------------------------------------- words
type Word = {w: string; accent?: boolean};
const parse = (line: string): Word[] => line.split(' ').map((w) => (w.startsWith('*') ? {w: w.slice(1), accent: true} : {w}));
const Words: React.FC<{lines: string[]; starts: number[]; end: number; size: number; weight?: number; stagger?: number; color?: string; font?: string; align?: 'center' | 'left'; tracking?: string}> = ({
	lines,
	starts,
	end,
	size,
	weight = 800,
	stagger = 4,
	color = C.ink,
	font = DISPLAY,
	align = 'center',
	tracking = '-0.005em',
}) => {
	const f = useCurrentFrame();
	let k = 0;
	const total = lines.reduce((n, l) => n + parse(l).length, 0);
	return (
		<div style={{fontFamily: font, fontWeight: weight, fontSize: size, letterSpacing: tracking, lineHeight: 1.04, color, textAlign: align}}>
			{lines.map((l, li) => (
				<div key={li} style={{whiteSpace: 'nowrap'}}>
					{parse(l).map((wd, wi, arr) => {
						const i = k++;
						const st = blurInOut(f, starts[li] + wi * stagger, end - (total - i) * 1.2, {inDur: 11, outDur: 9, blur: 16, rise: 0});
						return (
							<span key={wi} style={{display: 'inline-block', marginRight: wi < arr.length - 1 ? '0.24em' : 0, color: wd.accent ? C.live : undefined, ...st}}>
								{wd.w}
							</span>
						);
					})}
				</div>
			))}
		</div>
	);
};

/** One-line caption over the cards. */
const Caption: React.FC<{text: string; a: number; b: number}> = ({text, a, b}) => {
	const f = useCurrentFrame();
	if (f < fr(a) - 2 || f > fr(b) + 2) return null;
	return (
		<div style={{position: 'absolute', left: 0, right: 0, top: 40, display: 'flex', justifyContent: 'center'}}>
			<Words lines={[text]} starts={[fr(a)]} end={fr(b)} size={58} weight={800} stagger={2} />
		</div>
	);
};

/** Small source note, bottom left. */
const Tag: React.FC<{text: string; a: number; b: number; dot?: string}> = ({text, a, b, dot = C.live}) => {
	const f = useCurrentFrame();
	if (f < fr(a) - 2 || f > fr(b) + 2) return null;
	return (
		<div style={{position: 'absolute', left: 48, bottom: 22, fontFamily: BODY, fontWeight: 500, fontSize: 23, color: C.soft, display: 'flex', alignItems: 'center', gap: 12, ...blurInOut(f, fr(a), fr(b), {blur: 8, rise: 0, inDur: 14, outDur: 10})}}>
			<span style={{width: 10, height: 10, borderRadius: 5, background: dot}} />
			{text}
		</div>
	);
};

/** Model-call counter, top right; `steps` are [film time, count]. */
const Calls: React.FC<{a: number; b: number; steps: [number, number][]; note: string}> = ({a, b, steps, note}) => {
	const f = useCurrentFrame();
	if (f < fr(a) - 2 || f > fr(b) + 2) return null;
	const t = f / FPS;
	let n = steps[0][1];
	let changed = -99;
	for (const [at, v] of steps) if (t >= at) {
		if (v !== n) changed = at;
		n = v;
	}
	const since = t - changed;
	const pop = since >= 0 && since < 0.6 ? Math.sin((since / 0.6) * Math.PI) : 0;
	return (
		<div
			style={{
				position: 'absolute',
				right: 48,
				top: 34,
				display: 'flex',
				alignItems: 'center',
				gap: 16,
				padding: '10px 22px 10px 20px',
				borderRadius: 14,
				background: 'rgba(5,22,13,0.72)',
				border: '1px solid rgba(255,255,255,0.12)',
				boxShadow: '0 10px 30px rgba(0,0,0,0.35)',
				...blurInOut(f, fr(a), fr(b), {blur: 8, rise: 0, inDur: 12, outDur: 10}),
			}}
		>
			<div style={{display: 'flex', flexDirection: 'column', alignItems: 'flex-end'}}>
				<span style={{fontFamily: BODY, fontWeight: 700, fontSize: 19, letterSpacing: '0.12em', color: C.soft}}>MODEL CALLS</span>
				<span style={{fontFamily: BODY, fontWeight: 500, fontSize: 17, color: C.muted}}>{note}</span>
			</div>
			<span
				style={{
					fontFamily: DISPLAY,
					fontWeight: 800,
					fontSize: 62,
					lineHeight: 1,
					minWidth: 44,
					textAlign: 'center',
					color: n === 0 ? C.live : C.ink,
					transform: `scale(${(1 + 0.35 * pop).toFixed(3)})`,
					textShadow: pop > 0 ? `0 0 ${(24 * pop).toFixed(1)}px rgba(242,194,0,0.9)` : undefined,
				}}
			>
				{n}
			</span>
		</div>
	);
};

// ---------------------------------------------------------------- cards and cameras
type Rect = [number, number, number, number];
type Key = {at: number; dur?: number; r: Rect; k: number};
// The camera eases the crop's centre and the card's size linearly and the zoom in log space, so a push-in
// keeps a steady card and a natural zoom speed.
const camAt = (keys: Key[], t: number) => {
	const st = (key: Key) => [key.r[0] + key.r[2] / 2, key.r[1] + key.r[3] / 2, key.r[2] * key.k, key.r[3] * key.k, Math.log(key.k)];
	let s = st(keys[0]);
	for (const key of keys.slice(1)) {
		if (t < key.at) break;
		const p = INOUT(Math.min(1, (t - key.at) / (key.dur ?? 0.8)));
		const e = st(key);
		s = s.map((v, i) => v + (e[i] - v) * p);
	}
	const [cx, cy, dw, dh, lk] = s;
	const k = Math.exp(lk);
	return {r: [cx - dw / 2 / k, cy - dh / 2 / k, dw / k, dh / k] as Rect, k};
};

const SHADOW = '0 2px 4px rgba(0,0,0,0.18), 0 12px 28px rgba(0,0,0,0.28), 0 40px 90px rgba(0,0,0,0.38), 0 0 0 1px rgba(255,255,255,0.07)';

/** The footage of a beat: its clip (prep.py: segments joined, the beat's crop at `px` per CSS px), from the beat's start. */
const Footage: React.FC<{name: BeatName; r: Rect; k: number}> = ({name, r, k}) => {
	const b = B(name) as unknown as {at: number; crop: Rect};
	return (
		<Sequence from={fr(b.at)} durationInFrames={Math.max(1, fr(beatDur(name)) + 2)} layout="none">
			<OffthreadVideo
				src={staticFile(`clips/${name}.mp4`)}
				muted
				style={{position: 'absolute', left: -(r[0] - b.crop[0]) * k, top: -(r[1] - b.crop[1]) * k, width: b.crop[2] * k, height: b.crop[3] * k, maxWidth: 'none'}}
			/>
		</Sequence>
	);
};

/** A spotlight ring around a region (capture CSS px) of the card, from film time `at`. */
type Ring = {at: number; until: number; rect: Rect; label?: string; dim?: number};
const RingView: React.FC<{ring: Ring; r: Rect; k: number}> = ({ring, r, k}) => {
	const f = useCurrentFrame();
	const t = f / FPS;
	if (t < ring.at - 0.05 || t > ring.until + 0.4) return null;
	const pin = interpolate(t, [ring.at, ring.at + 0.45], [0, 1], {...CLAMP, easing: OUT});
	const pout = interpolate(t, [ring.until, ring.until + 0.4], [0, 1], {...CLAMP, easing: IN});
	const o = pin * (1 - pout);
	const pad = 8;
	const x = (ring.rect[0] - r[0]) * k - pad;
	const y = (ring.rect[1] - r[1]) * k - pad;
	const w = ring.rect[2] * k + pad * 2;
	const h = ring.rect[3] * k + pad * 2;
	return (
		<div
			style={{
				position: 'absolute',
				left: x,
				top: y,
				width: w,
				height: h,
				borderRadius: 10,
				border: `4px solid ${C.live}`,
				opacity: o,
				transform: `scale(${(1.04 - 0.04 * pin).toFixed(4)})`,
				boxShadow: `0 0 0 9999px rgba(8,24,14,${((ring.dim ?? 0.4) * o).toFixed(3)}), 0 0 30px rgba(242,194,0,${(0.55 * o).toFixed(3)})`,
			}}
		>
			{ring.label ? (
				<div style={{position: 'absolute', right: -4, top: -46, padding: '6px 14px', borderRadius: 8, background: C.live, color: C.liveInk, fontFamily: BODY, fontWeight: 700, fontSize: 24, whiteSpace: 'nowrap'}}>{ring.label}</div>
			) : null}
		</div>
	);
};

/** A floating card showing a beat through a camera. */
const Card: React.FC<{name: BeatName; keys: Key[]; enter: number; exit: number; cx?: number; cy?: number; rings?: Ring[]; push?: number; children?: React.ReactNode}> = ({
	name,
	keys,
	enter,
	exit,
	cx = W / 2,
	cy = 582,
	rings = [],
	push = 0.03,
	children,
}) => {
	const f = useCurrentFrame();
	const {fps} = useVideoConfig();
	const a = fr(enter);
	const b = fr(exit);
	if (f < a - 2 || f > b + 1) return null;
	const t = f / FPS;
	const {r, k} = camAt(keys, t);
	const w = r[2] * k;
	const h = r[3] * k;
	const sp = spring({frame: f - a, fps, config: {damping: 15, stiffness: 120, mass: 0.9}});
	const out = interpolate(f, [b - 9, b], [0, 1], {...CLAMP, easing: IN});
	const p = interpolate(f, [a, b], [0, 1], {...CLAMP, easing: Easing.inOut(Easing.sin)});
	const blur = 14 * (1 - interpolate(f, [a, a + 12], [0, 1], {...CLAMP, easing: OUT})) + 14 * out;
	const drift = Math.sin((f - a) / 60) * 3;
	const s = (0.95 + 0.05 * sp) * (1 + push * p) * (1 - 0.03 * out);
	return (
		<div
			style={{
				position: 'absolute',
				left: cx - w / 2,
				top: cy - h / 2 + drift,
				width: w,
				height: h,
				borderRadius: 18,
				overflow: 'hidden',
				background: '#f1f3f0',
				boxShadow: SHADOW,
				opacity: Math.min(1, sp * 1.7) * (1 - out),
				transform: `translateY(${((1 - sp) * 36).toFixed(2)}px) scale(${s.toFixed(4)})`,
				filter: blur > 0.2 ? `blur(${blur.toFixed(2)}px)` : undefined,
			}}
		>
			<Footage name={name} r={r} k={k} />
			{rings.map((g, i) => (
				<RingView key={i} ring={g} r={r} k={k} />
			))}
			{children}
		</div>
	);
};

// ---------------------------------------------------------------- the beats
const end = (n: BeatName) => B(n).at + beatDur(n);
const MAIN: Rect = [80, 170, 1120, 640];

// 1. Hook: Today's matches in rewind; goals land on the Query's refresh, the camera pushes into the live cards.
const goal = ft('hook', 61.85);
const Hook: React.FC = () => (
	<Card
		name="hook"
		enter={0}
		exit={end('hook')}
		keys={[
			{at: 0, r: [80, 112, 1120, 640], k: 1.3},
			{at: goal - 1.25, dur: 1.1, r: [66, 352, 730, 418], k: 2.0},
		]}
		push={0.02}
	/>
);

// 2. Sentence card.
const Card1: React.FC = () => {
	const [a, b] = TL.card1.map(fr);
	return (
		<AbsoluteFill style={{alignItems: 'center', justifyContent: 'center'}}>
			<Words lines={['Ask about football.', 'Get a *screen, not a paragraph.']} starts={[a + 6, a + 22]} end={b} size={132} stagger={3} />
		</AbsoluteFill>
	);
};

// 3. The question is typed (the ask bar, close), then the screen streams in; then its Program.
const programAt = ft('ask2', 11.713);
const Ask1: React.FC = () => <Card name="ask1" enter={B('ask1').at} exit={end('ask1') + 0.1} keys={[{at: 0, r: [88, 47, 660, 58], k: 2.3}]} cy={560} push={0.04} />;
const Ask2: React.FC = () => (
	<Card
		name="ask2"
		enter={B('ask2').at - 0.05}
		exit={end('ask2') + 0.05}
		keys={[
			{at: 0, r: [80, 118, 1120, 640], k: 1.34},
			{at: programAt - 0.05, dur: 0.85, r: [88, 171, 1104, 560], k: 1.42},
		]}
	/>
);

// 4. "add their top scorer": one block is added, the rest stays.
const edited = ft('edit', 22.45);
const Edit: React.FC = () => (
	<Card
		name="edit"
		enter={B('edit').at}
		exit={end('edit')}
		keys={[
			{at: 0, r: [80, 300, 1120, 640], k: 1.34},
			{at: edited + 0.9, dur: 0.9, r: [80, 650, 1000, 282], k: 1.6},
		]}
		rings={[{at: edited + 0.15, until: end('edit') - 0.2, rect: [96, 753, 528, 111], label: 'New block', dim: 0.3}]}
	/>
);

// 5. A different question: the La Liga relegation fight (preset, recorded answer, live data); then league chips.
const chip = ft('releg', 6.5);
const Releg: React.FC = () => (
	<Card
		name="releg"
		enter={B('releg').at}
		exit={end('releg')}
		keys={[
			{at: 0, r: MAIN, k: 1.34},
			{at: chip - 0.9, dur: 0.9, r: [80, 326, 1000, 450], k: 1.58},
		]}
	/>
);

// 6. Pin, My Matchday, reload.
const reload = ft('pin', 20.34);
const Pin: React.FC = () => {
	const f = useCurrentFrame();
	const t = f / FPS;
	const o = interpolate(t, [reload - 0.25, reload, reload + 1.1, reload + 1.5], [0, 1, 1, 0], CLAMP);
	const spin = interpolate(t, [reload - 0.25, reload + 0.9], [0, 360], {...CLAMP, easing: INOUT});
	return (
		<Card name="pin" enter={B('pin').at} exit={end('pin')} keys={[{at: 0, r: [80, 0, 1120, 640], k: 1.34}]}>
			{o > 0 ? (
				<div style={{position: 'absolute', left: '50%', top: '46%', transform: `translate(-50%,-50%) scale(${(0.9 + 0.1 * o).toFixed(3)})`, opacity: o, display: 'flex', alignItems: 'center', gap: 16, padding: '18px 34px', borderRadius: 16, background: 'rgba(8,30,18,0.9)', color: '#fff', fontFamily: DISPLAY, fontWeight: 800, fontSize: 56, boxShadow: '0 20px 50px rgba(0,0,0,0.4)'}}>
					<svg width="52" height="52" viewBox="0 0 24 24" style={{transform: `rotate(${spin.toFixed(1)}deg)`}} fill="none" stroke={C.live} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
						<path d="M21 12a9 9 0 1 1-3-6.7" />
						<path d="M21 3v6h-6" />
					</svg>
					Reload
				</div>
			) : null}
		</Card>
	);
};

// 7. Phone, dark: Bayern v Dortmund streams in and scrolls.
const Phone: React.FC = () => {
	const f = useCurrentFrame();
	const {fps} = useVideoConfig();
	const a = fr(B('phone').at);
	const b = fr(end('phone'));
	if (f < a - 2 || f > b + 1) return null;
	const k = 450 / 390;
	const sw = 450;
	const sh = Math.round(844 * k);
	const sp = spring({frame: f - a, fps, config: {damping: 16, stiffness: 110, mass: 1}});
	const out = interpolate(f, [b - 10, b], [0, 1], {...CLAMP, easing: IN});
	const blur = 14 * (1 - interpolate(f, [a, a + 12], [0, 1], {...CLAMP, easing: OUT})) + 14 * out;
	const bez = 12;
	return (
		<>
			<div
				style={{
					position: 'absolute',
					left: 1270 - sw / 2 - bez,
					top: 540 - sh / 2 - bez + Math.sin((f - a) / 60) * 3,
					width: sw + bez * 2,
					height: sh + bez * 2,
					borderRadius: 64,
					background: '#050807',
					boxShadow: '0 0 0 2px rgba(255,255,255,0.16), 0 30px 80px rgba(0,0,0,0.55), 0 0 120px rgba(242,194,0,0.08)',
					opacity: Math.min(1, sp * 1.6) * (1 - out),
					transform: `translateY(${((1 - sp) * 60).toFixed(2)}px) scale(${(0.96 + 0.04 * sp).toFixed(4)})`,
					filter: blur > 0.2 ? `blur(${blur.toFixed(2)}px)` : undefined,
				}}
			>
				<div style={{position: 'absolute', left: bez, top: bez, width: sw, height: sh, borderRadius: 52, overflow: 'hidden', background: '#111'}}>
					<Footage name="phone" r={[0, 0, 390, 844]} k={k} />
				</div>
			</div>
			<div style={{position: 'absolute', left: 190, top: 380}}>
				<Words lines={['Phone-sized.', 'Dark *too.']} starts={[a + 14, a + 40]} end={b} size={120} align="left" stagger={4} />
			</div>
		</>
	);
};

// 8. End card.
const End: React.FC = () => {
	const f = useCurrentFrame();
	const [a, b] = TL.end.map(fr);
	const line = interpolate(f, [a + 16, a + 42], [0, 1], {...CLAMP, easing: OUT});
	const fade = interpolate(f, [b - 16, b], [0, 1], {...CLAMP, easing: IN});
	return (
		<AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', opacity: 1 - fade}}>
			<div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: -10}}>
				<Words lines={['Matchday']} starts={[a + 4]} end={b + 30} size={230} weight={900} stagger={3} />
				<div style={{height: 8, width: 620 * line, background: C.live, borderRadius: 4, marginTop: 6}} />
				<div style={{marginTop: 38}}>
					<Words lines={['Ask about football. Get a *live screen.']} starts={[a + 20]} end={b + 30} size={52} weight={600} font={BODY} stagger={2} tracking="0" />
				</div>
				<div style={{marginTop: 54, display: 'flex', gap: 28, alignItems: 'center', fontFamily: BODY, fontWeight: 500, fontSize: 30, color: C.soft, ...blurInOut(f, a + 40, b + 30, {blur: 10})}}>
					<span>Built with OpenUI</span>
					<span style={{width: 6, height: 6, borderRadius: 3, background: C.live}} />
					<span>Data by football-data.org</span>
				</div>
				<div style={{marginTop: 34, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, ...blurInOut(f, a + 52, b + 30, {blur: 10})}}>
					<span style={{fontFamily: BODY, fontWeight: 700, fontSize: 36, color: C.live}}>master.d19cf8jvhss91.amplifyapp.com</span>
					<span style={{fontFamily: BODY, fontWeight: 500, fontSize: 26, color: C.muted}}>github.com/kelsies195c/matchday</span>
				</div>
			</div>
		</AbsoluteFill>
	);
};

// ---------------------------------------------------------------- the film
const between = (f: number, a: number, b: number) => f >= fr(a) - 2 && f <= fr(b) + 2;
export const Story: React.FC = () => {
	useFonts();
	const f = useCurrentFrame();
	const askEnter = ft('ask1', 4.34);
	const editEnter = ft('edit', 21.09);
	return (
		<AbsoluteFill style={{background: C.pitch}}>
			<Backdrop />
			{between(f, 0, end('hook')) ? <Hook /> : null}
			{between(f, TL.card1[0], TL.card1[1]) ? <Card1 /> : null}
			<Ask1 />
			<Ask2 />
			<Edit />
			<Releg />
			<Pin />
			<Phone />
			{f >= fr(TL.end[0]) - 2 ? <End /> : null}

			<Caption text="Goals land by themselves. *0 model calls." a={0.3} b={end('hook') - 0.1} />
			<Caption text="Ask about football" a={B('ask1').at + 0.1} b={end('ask1')} />
			<Caption text="A model writes the screen in *OpenUI *Lang" a={B('ask2').at + 0.1} b={programAt - 0.1} />
			<Caption text="The program it wrote. Data comes from *Queries." a={programAt} b={end('ask2')} />
			<Caption text="Change it in plain words. *Only *one *block *changes." a={B('edit').at + 0.1} b={end('edit') - 0.05} />
			<Caption text="Another question, *another *screen, same parts" a={B('releg').at + 0.1} b={chip - 0.5} />
			<Caption text="Another league: the Query re-runs" a={chip - 0.4} b={end('releg') - 0.05} />
			<Caption text="Pin it. Reload: *back *at *once." a={B('pin').at + 0.1} b={end('pin') - 0.05} />

			<Calls a={0.5} b={end('hook') - 0.1} steps={[[0, 0]]} note="since the screen opened" />
			<Calls a={askEnter - 0.8} b={end('ask2') - 0.1} steps={[[0, 0], [askEnter, 1]]} note="live model" />
			<Calls a={B('edit').at + 0.2} b={end('edit') - 0.1} steps={[[0, 1], [editEnter, 2]]} note="live model" />
			<Calls a={chip - 0.4} b={end('pin') - 0.1} steps={[[0, 0]]} note="since the screen was written" />

			<Tag text="Replay of the evening of 12 Dec 2026, from football-data.org responses recorded that night, 10× speed" a={0.4} b={end('hook')} />
			<Tag text="Live model, real speed. Model waits are cut." a={B('ask1').at + 0.2} b={end('edit')} dot="#4fd08a" />
			<Tag text="Recorded answer of a preset question. Every number is live." a={B('releg').at + 0.2} b={end('pin')} dot="#4fd08a" />
			<Tag text="390 px phone, dark theme. Recorded answer, live data." a={B('phone').at + 0.3} b={end('phone')} dot="#4fd08a" />
		</AbsoluteFill>
	);
};
