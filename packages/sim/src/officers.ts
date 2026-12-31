/**
 * Officerskåren, utbildningen och ledningen (plan/design-kvalitet.md). Kvalitet som byggs upp,
 * späds ut och går förlorad, i stället för fasta faktorer på en nations stridsvärde.
 *
 * - **Officerskåren** (econ.officers, tusental officerare och underofficerare i ledande ställning):
 *   varje division och flottilj behöver ett antal (OFFICERS_PER_*). *Täckningen* är kåren delad med
 *   behovet. Kåren växer ur sig själv (officerare utbildar officerare), snabbare med officersskolor
 *   och kortare kurser, och minskar med förlusterna i strid. En armé som växer snabbt späds därför
 *   ut, och en som slås ut i fickor förlorar det som tar längst tid att ersätta.
 * - **Utbildningstiden** (econ.trainingLevel) väljs av spelaren: kortare ger förband fortare men
 *   gröna, längre tvärtom. Gäller nya förband, ersättare, flygare och officerskurser.
 * - **Ledningstempot:** timmarna från order till avfärd för ett stillastående förband. Doktrin
 *   (uppdragstaktik), radio och täckningen kortar dem. Den som beslutar fortare hinner anfalla,
 *   stänga fickor och flytta reserver före den andre. Samordningen av olika vapenslag följer tempot.
 * - **Flygarna:** nya besättningar får flygtimmar efter skolor, utbildningstid och bränsle. När
 *   oljan tar slut blir ersättarna gröna.
 */
import { majorWar } from "./depots.js";
import { techMods } from "./research.js";
import type { GameState, NationEconomy, NationTag, TrainingLevel, Unit } from "./state.js";

/** Officerare (tusental) per division, per fordonsdivision (tekniker, vagnchefer), milis och flottilj. */
export const OFFICERS_PER_DIVISION = 0.5;
export const OFFICERS_PER_VEHICLE_DIVISION = 0.6;
export const OFFICERS_PER_MILITIA = 0.25;
export const OFFICERS_PER_WING = 0.15;
/** Kårens tillväxt per dag i krig utan tekniker och skolor: fördubbling på två och ett halvt år; i fred en tredjedel. */
export const OFFICER_GROWTH = 1 / 1300;
const PEACE_GROWTH = 0.37;
/** Saknas officerare befordras underofficerare och kurserna utökas: högst så mycket snabbare vid tom kår. */
const SHORTAGE_PUSH = 1.5;
/** Skolornas storlek i förhållande till kåren som störst: skolorna och staberna hemma går inte under med fältarmén. */
const SCHOOL_FLOOR = 1;
/**
 * I ett stort krig utbildar industrilandets civila: ingenjörer, lärare och förmän (tusental i
 * skolbas per IC). Skolorna
 * växer i takt med att landet ställer om till krig (warEconomy). USA gick från 15 000 officerare 1939 till över 800 000 1945.
 */
const CIVILIAN_SCHOOLS = 0.08;
/** Reservofficerarna kallas in i ett stort krig: så stor del av reserven per dag, upp till denna täckning. */
export const RESERVE_CALL_UP = 1 / 45;
export const RESERVE_COVERAGE = 0.9;
/** Över full täckning utbildas bara reserven, i denna andel av takten. */
const RESERVE_GROWTH = 0.3;
/** Skolorna utbildar inte fler än så här många gånger behovet (reserven). */
export const OFFICER_CEILING = 1.25;
/** Så stor del av de utslagna officerarna är borta för gott (resten kommer tillbaka från sjukhusen). */
export const OFFICER_LOSS = 0.6;

export interface TrainingInfo {
  name: string;
  text: string;
  /** Faktor på utbildningen (erfarenheten nya soldater kommer med). */
  quality: number;
  /** Faktor på byggtiden för divisioner och flottiljer. */
  time: number;
  /** Faktor på hur fort ersättare når förbanden. */
  refill: number;
  /** Faktor på officersskolornas takt. */
  officers: number;
}
export const TRAINING_LEVELS: Record<TrainingLevel, TrainingInfo> = {
  rushed: { name: "Rushed", text: "A few weeks: recruits learn to shoot and march", quality: 0.35, time: 0.75, refill: 1.4, officers: 1.5 },
  short: { name: "Short", text: "Eight weeks and off to the front", quality: 0.7, time: 0.88, refill: 1.2, officers: 1.25 },
  full: { name: "Full", text: "Sixteen weeks of basic and unit training", quality: 1, time: 1, refill: 1, officers: 1 },
  thorough: { name: "Thorough", text: "Long courses and large exercises", quality: 1.25, time: 1.25, refill: 0.7, officers: 0.85 },
};
export const TRAINING_ORDER: TrainingLevel[] = ["rushed", "short", "full", "thorough"];

export const trainingLevelOf = (state: GameState, tag: NationTag): TrainingLevel => state.economy?.[tag]?.trainingLevel ?? "full";
export const trainingInfo = (state: GameState, tag: NationTag): TrainingInfo => TRAINING_LEVELS[trainingLevelOf(state, tag)];

export function setTrainingLevel(state: GameState, tag: NationTag, level: TrainingLevel): string | null {
  const econ = state.economy?.[tag];
  if (!econ) return "Your nation has no economy";
  if (!TRAINING_LEVELS[level]) return "Unknown training level";
  econ.trainingLevel = level;
  return null;
}

/** Officerare (tusental) som divisionen behöver vid full styrka. */
export function officersFor(state: GameState, u: Pick<Unit, "type">): number {
  if (u.type === "militia" || u.type === "garrison") return OFFICERS_PER_MILITIA;
  return (state.unitTypes[u.type]?.oilUse ?? 0) > 0 ? OFFICERS_PER_VEHICLE_DIVISION : OFFICERS_PER_DIVISION;
}

/** Täckningen: officerare mot behovet, 1 utan officersdata (ett läge utan scenario). Högst OFFICER_CEILING. */
export function officerCoverage(state: GameState, tag: NationTag): number {
  const e = state.economy?.[tag];
  if (!e || e.officers === undefined) return 1;
  const need = e.officerNeed ?? 0;
  return need > 0 ? Math.max(0.1, Math.min(OFFICER_CEILING, e.officers / need)) : OFFICER_CEILING;
}

/** Behovet just nu. */
export function officerNeed(state: GameState, tag: NationTag, units?: Unit[]): number {
  let n = 0;
  for (const u of units ?? Object.values(state.units)) if (u.owner === tag) n += officersFor(state, u);
  for (const w of Object.values(state.wings ?? {})) if (w.owner === tag) n += OFFICERS_PER_WING;
  return n;
}

/** Nya officerare i dag. */
export function officerGrowth(state: GameState, tag: NationTag, econ: NationEconomy): number {
  if (econ.officers === undefined) return 0;
  const room = (econ.officerNeed ?? 0) * OFFICER_CEILING - econ.officers;
  if (room <= 0) return 0;
  const schools = 1 + (state.research?.[tag]?.done.length ? techMods(state, tag).officers / 100 : 0);
  // En liten kår i ett stort land kan aldrig växa ur ingenting: minst en liten grundskola.
  const war = state.wars.some(([a, b]) => a === tag || b === tag);
  const pace = (war ? 1 : PEACE_GROWTH) * (econ.officers >= (econ.officerNeed ?? 0) ? RESERVE_GROWTH : 1 + (war ? SHORTAGE_PUSH * (1 - econ.officers / Math.max(0.01, econ.officerNeed ?? 0)) : 0));
  // Skolorna och staberna hemma finns kvar även när fältarmén gått under.
  const base = Math.max(econ.officers, (econ.officerPeak ?? 0) * SCHOOL_FLOOR, war && majorWar(state, tag) ? (econ.ic ?? 0) * (econ.warEconomy ?? 1) * CIVILIAN_SCHOOLS : 0);
  return Math.min(room, Math.max(0.01, base * OFFICER_GROWTH) * pace * schools * trainingInfo(state, tag).officers);
}

/** Varje dag, i runEconomy. */
export function runOfficers(state: GameState, tag: NationTag, econ: NationEconomy, units: Unit[]) {
  if (econ.officers === undefined) return;
  econ.officerNeed = Math.round(officerNeed(state, tag, units) * 100) / 100;
  econ.officers += officerGrowth(state, tag, econ);
  // Reservofficerarna: civila med en kurs bakom sig, bara så många att arméns luckor täcks.
  const reserve = econ.officerReserve ?? 0;
  const gap = econ.officerNeed * RESERVE_COVERAGE - econ.officers;
  if (reserve > 0 && gap > 0 && majorWar(state, tag)) {
    const call = Math.min(gap, Math.max(0.1, reserve * RESERVE_CALL_UP), reserve);
    econ.officerReserve = Math.round((reserve - call) * 1000) / 1000;
    econ.officers += call;
  }
  econ.officers = Math.round(econ.officers * 1000) / 1000;
  econ.officerPeak = Math.max(econ.officerPeak ?? 0, econ.officers);
}

/** Förluster i strid: `points` styrkepoäng av divisionen, `final` när hela förbandet gått under. */
export function loseOfficers(state: GameState, u: Unit, points: number, final = false) {
  const e = state.economy?.[u.owner];
  if (!e || e.officers === undefined || points <= 0) return;
  e.officers = Math.max(0, e.officers - (points / 100) * officersFor(state, u) * (final ? 1 : OFFICER_LOSS));
}

// --- Ledningen --------------------------------------------------------------------------------

/** Timmar från order till avfärd vid tempo 1. */
export const COMMAND_HOURS = 14;
/** Så många gånger längre tid tar en order medan staberna är överraskade. */
export const SURPRISED_DELAY = 2.5;

/** Ledningstempot: 1 är en armé utan radio och med order uppifrån. 1 i ett läge utan officersdata. */
export function commandTempo(state: GameState, tag: NationTag): number {
  const e = state.economy?.[tag];
  if (!e || e.officers === undefined) return 1;
  const tech = state.research?.[tag]?.done.length ? techMods(state, tag).command / 100 : 0;
  return Math.max(0.4, (1 + tech) * (0.3 + 0.7 * Math.min(1.15, officerCoverage(state, tag))));
}

export function surprised(state: GameState, tag: NationTag): boolean {
  return (state.economy?.[tag]?.surprisedUntil ?? 0) > state.tick;
}

/** Timmar innan ett stillastående förband kommer i väg (0 utan officersdata). */
export function commandDelay(state: GameState, tag: NationTag): number {
  if (state.economy?.[tag]?.officers === undefined) return 0;
  return Math.round((COMMAND_HOURS / commandTempo(state, tag)) * (surprised(state, tag) ? SURPRISED_DELAY : 1));
}

/**
 * När ett förband som får en order kommer i väg: ett stillastående först när ordern nått fram, ett
 * som redan är på väg direkt (eller när den förra orderns väntan är slut).
 */
export function departTick(state: GameState, u: Unit): number | undefined {
  if (u.path.length > 0) return u.waitUntil !== undefined && u.waitUntil > state.tick ? u.waitUntil : undefined;
  const d = commandDelay(state, u.owner);
  return d > 0 ? state.tick + d : undefined;
}

/** Samordningen av olika vapenslag (bonus när mjuka och hårda förband slåss ihop). */
export function coordinationBonus(state: GameState, tag: NationTag | undefined, base: number): number {
  return tag ? base * Math.min(2, commandTempo(state, tag)) : base;
}

/** Organisationens återhämtning: ett förband utan officerare samlar sig långsamt. */
export function officerOrgFactor(state: GameState, tag: NationTag): number {
  return 0.55 + 0.45 * Math.min(1.1, officerCoverage(state, tag));
}

/**
 * Överraskning: armén står i kasern och övningsläger. Organisationen faller, nedgrävningen är inte
 * bemannad och flyget står på marken; staberna är långsamma i `days` dagar.
 */
export function surpriseArmy(state: GameState, tag: NationTag, org: number, days: number) {
  for (const u of Object.values(state.units)) {
    if (u.owner !== tag) continue;
    u.org *= org;
    u.entrench = 0;
  }
  for (const w of Object.values(state.wings ?? {})) if (w.owner === tag) w.org *= org;
  const e = state.economy?.[tag];
  if (e) e.surprisedUntil = state.tick + Math.round(days * 24);
}

/** Utrensning: en andel av officerskåren försvinner. */
export function purgeOfficers(state: GameState, tag: NationTag, share: number) {
  const e = state.economy?.[tag];
  if (e?.officers !== undefined) e.officers *= 1 - share;
}

// --- Flygarna ---------------------------------------------------------------------------------

/** Utbildningen (erfarenhet 0–100) för nya besättningar, utan tekniker. */
export const PILOT_TRAINING = 20;
/** Under så många dagars oljelager får flygskolorna mindre bränsle. */
export const PILOT_FUEL_DAYS = 60;

/** Bränslet till flygskolorna 0,25–1. */
export function pilotFuel(state: GameState, tag: NationTag): number {
  const e = state.economy?.[tag];
  if (!e?.stock || !e.oilNeed) return 1;
  const days = (e.stock.oil ?? 0) / e.oilNeed;
  return Math.max(0.25, Math.min(1, days / PILOT_FUEL_DAYS)) * ((e.oilFactor ?? 1) < 1 ? 0.6 : 1);
}
export function pilotTraining(state: GameState, tag: NationTag): number {
  if (state.economy?.[tag]?.officers === undefined) return 0;
  const tech = state.research?.[tag]?.done.length ? techMods(state, tag).pilots : 0;
  return Math.min(70, (PILOT_TRAINING + tech) * trainingInfo(state, tag).quality * pilotFuel(state, tag) * Math.min(1.1, officerCoverage(state, tag)));
}

// --- AI ---------------------------------------------------------------------------------------

/**
 * AI:ns utbildningstid, en gång i månaden: full som regel, lång i fred när kåren räcker, kort när
 * officerarna eller männen inte räcker till i krig och hastig bara i nödläget.
 */
export function aiTraining(state: GameState, tag: NationTag, econ: NationEconomy) {
  if (econ.officers === undefined || Math.floor(state.tick / 24) % 30 !== 0) return;
  const war = state.wars.some(([a, b]) => a === tag || b === tag);
  const c = officerCoverage(state, tag);
  econ.trainingLevel = econ.aiEmergency ? "rushed" : !war ? (c >= 1.05 ? "thorough" : "full") : c < 0.6 || (econ.manpowerFunding ?? 1) < 0.8 ? "short" : "full";
}
