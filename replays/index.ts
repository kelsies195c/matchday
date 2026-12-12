// The recorded answers, bundled at build time (no file reads at run time, so any host serves them).
import arsenal from "./1-arsenal.json";
import weekend from "./2-pl-weekend.json";
import relegation from "./3-laliga-relegation.json";
import compare from "./4-bayern-dortmund.json";
import today from "./5-today.json";

export const REPLAYS = [arsenal, weekend, relegation, compare, today];
