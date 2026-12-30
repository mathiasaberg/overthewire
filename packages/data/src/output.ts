/**
 * Tillverkning per stormakt och år (plan/design-krigsekonomi.md): kör ett scenario med bara AI och
 * summerar vad IC:n går till (konsumtion, förnödenheter, påfyllning, uppgradering, forskning och
 * produktionskön per slag) och hur många förband, flottiljer och fartyg som blir färdiga. Jämförs
 * med den historiska vapenproduktionen, som är det rätta måttet (IC är bara kapaciteten).
 *
 * Kör:  pnpm --filter @otw/data output [scenario-id] [slutdatum] [frö] > fil.json
 */
import { dateAt, formatDate, HOURS_PER_DAY, step, type NationTag } from "@otw/sim";
import { createInitialState, loadScenario } from "./index.js";

const [id = "world_1939", end = "1946-01-01", seed = "0"] = process.argv.slice(2);
const TAGS: NationTag[] = ["USA", "SOV", "ENG", "GER", "JAP", "ITA"];
const ARMOR = new Set(["light_armor", "armor", "heavy_armor"]);
const s = createInitialState(loadScenario(id));
if (Number(seed)) s.rngState = Number(seed);
const out: Record<string, Record<NationTag, Record<string, number>>> = {};
const date = () => formatDate(dateAt(s.startDate, s.tick)).slice(0, 10);
while (date() < end) {
  const year = date().slice(0, 4);
  const add = (t: NationTag, k: string, v: number) => {
    const o = ((out[year] ??= {})[t] ??= {});
    o[k] = (o[k] ?? 0) + v;
  };
  for (let h = 0; h < HOURS_PER_DAY; h++)
    for (const e of step(s)) {
      if (e.type === "capitulated" || e.type === "armistice" || e.type === "nationAnnexed") console.error(date(), e.type, e.nation);
      if (e.type === "unitDeployed" && TAGS.includes(e.owner)) add(e.owner, `n:${s.units[e.unitId]?.type ?? "?"}`, 1);
      if (e.type === "wingDeployed" && TAGS.includes(e.owner)) add(e.owner, `n:${s.wings?.[e.wingId]?.type ?? "?"}`, 1);
      if (e.type === "shipLaunched" && TAGS.includes(e.owner)) add(e.owner, `n:${s.fleets?.[e.fleetId]?.ships[0]?.type ?? "?"}`, 1);
    }
  // Förloppet på stderr, varje kvartal: divisioner/flottiljer, krigsekonomi och serievana.
  if (/-(01|04|07|10)-01$/.test(date())) {
    const line = [...TAGS, "FRA"].map((t) => {
      const e = s.economy?.[t];
      const n = Object.values(s.units).filter((u) => u.owner === t).length, w = Object.values(s.wings ?? {}).filter((x) => x.owner === t).length;
      return `${t} ${n}/${w} we${Math.round(100 * (e?.warEconomy ?? 0))} s${["infantry", "vehicles", "aircraft", "ships"].map((c) => Math.round(100 * ((e?.serial as Record<string, number> | undefined)?.[c] ?? 0))).join(",")}`;
    });
    console.error(date(), "|", line.join(" | "));
  }
  for (const t of TAGS) {
    const e = s.economy?.[t];
    if (!e) continue;
    add(t, "dagar", 1);
    for (const k of ["ic", "consumerGoods", "supplyProduced", "reinforce", "upgradeIc", "production", "unused", "industryFactor", "oilFactor"] as const) add(t, k, (e as unknown as Record<string, number>)[k] ?? 0);
    for (const q of e.queue) {
      const k = q.building ? "bygge" : q.attachTo ? "brigad" : s.shipTypes?.[q.type] ? "flotta" : s.airTypes?.[q.type] ? "flyg" : ARMOR.has(q.type) ? "pansar" : "infanteri";
      add(t, `ic:${k}`, q.daily ?? 0);
    }
  }
}
console.log(JSON.stringify(out));
