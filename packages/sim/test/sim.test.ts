import { advantage, battleOutlook, unitFactors } from "../src/battleview.js";
import { battleReport as reportOf, findBattles as battlesIn } from "../src/combat.js";
import { fogView as fogFor } from "../src/intel.js";
import { historyView } from "../src/history.js";
import { oilCrisis } from "../src/amphibai.js";
import { CIVIL_OIL_FLOOR, runResources } from "../src/resources.js";
import { industryShare, setOccupation } from "../src/occupation.js";
import { REINFORCE_COST_PER_POINT } from "../src/production.js";
import { dailyDissent, noteDissentEvents } from "../src/dissent.js";
import { forceTally, forceTotals, initForceTally, noteProduced } from "../src/tally.js";
import { supplyAttackFactor, supplyCombatFactor } from "../src/supply.js";
import { OVERLOAD_FLOOR, overseasArea, overseasFactor, PORT_DIVISIONS } from "../src/overseas.js";
import { BASE_LANDING_CRAFT, landingCraft, PORT_WRECK_DAYS } from "../src/landing.js";
import { captureIfHostile } from "../src/tick.js";
import { canDock } from "../src/naval.js";
import { commission } from "../src/commanders.js";
import { commandOf } from "../src/leaders.js";
import type { Army } from "../src/state.js";
import { describe, expect, it } from "vitest";
import { HOMELAND_RATE, runWarEconomy, WAR_ECONOMY_RATE } from "../src/dissent.js";
import { depotAllowance } from "../src/depots.js";
import { commandDelay, COMMAND_HOURS, loseOfficers, OFFICER_LOSS, officerCoverage, runOfficers, surpriseArmy } from "../src/officers.js";
import { runSerial, serialCap, SERIAL_BASE } from "../src/serial.js";
import { modifierFactor } from "../src/modifiers.js";
import { addWar } from "../src/diplomacy.js";
import { AI_INTERVAL } from "../src/ai.js";
import { emptyEconomy, itemCost } from "../src/production.js";
import { bindText, EVENT_DEADLINE_HOURS, optionsFor, processEvents, purgeLeaders } from "../src/events.js";
import { deliveryBlocker, embargoed, isSmallTrade, OIL_PATRON_RELATION, oilPatronBlocks, proposeTrade, runTrade } from "../src/trade.js";
import { setRelation } from "../src/relations.js";
import { CANALS, canalHolder, canalOpen, straitClosed } from "../src/canals.js";
import { rearmamentDivisions } from "../src/rearmament.js";
import { applyTribute, claimableProvinces, liberatable } from "../src/puppets.js";
import { aiAcceptsPeace, peaceRuleBlocker, signPeace, validatePeace, willingToConcede } from "../src/peace.js";
import { landChooser } from "../src/aichoice.js";
import { aiMobilize, planAIProduction, productionShares } from "../src/aiproduction.js";
import { aiShipType } from "../src/navalai.js";
import { daylight, NIGHT_LAND_ATTACK, nightAttackFactor } from "../src/daylight.js";
import { raiseLocation } from "../src/production.js";
import { computeSupply } from "../src/supply.js";
import { gaugeMismatch, LOAD_HOURS, railCapacity, railUsed, REGAUGE_DAYS, runRailways, runRegauging } from "../src/railway.js";
import { DISMANTLE_DAYS, evacuationBlocker, evacuationReadiness, RESTART_DAYS, runEvacuations } from "../src/evacuation.js";
import { dailyCooperation, militaryAI } from "../src/cooperation.js";
import { economyView, initPublicBuildings, knownBuildingsAt, rememberBuildings, researchView } from "../src/intel.js";
import { hasAccess } from "../src/diplomacy.js";
import {
  admiralFire,
  checkCondition,
  keepArmiesTogether,
  autoArmyName,
  aiChoice,
  breakoutFactor,
  gainXp,
  promoteBlocker,
  xpToNextSkill,
  airCommandFactor,
  airCommandFire,
  airCommandProtection,
  airCommandStrike,
  admiralProtection,
  availableAdmirals,
  fleetCommandFactor,
  applyOrder,
  battleReport,
  statsOf,
  atWar,
  dateAt,
  findPath,
  formatDate,
  nextRandom,
  step,
  warScore,
  newFleet,
  newWing,
  missionBlocker,
  nationModel,
  modelOf,
  exclusiveChoice,
  researchBlocker,
  runUpgrades,
  researchCost,
  climateAt,
  relationOf,
  evaluate,
  initRelations,
  belligerenceOf,
  diploPointsOf,
  visionOf,
  fogView,
  landLevel,
  surpriseFactor,
  cryptoAdvantage,
  weatherMoveFactor,
  weatherAttackFactor,
  weatherAirFactor,
  harshWinter,
  regionOf,
  groundOf,
  updateWeather,
  pathHours,
  paradropBlocker,
  runParadropAI,
  runAirAI,
  airCover,
  airSupplyCut,
  industryAll,
  EXPERIENCE_MAX_BONUS,
  trainingOf,
  idleCapacityFactor,
  CARRIER_STRIKE,
  baseCapacityFactor,
  runNavalAI,
  fleetCapacity,
  loseExcessCargo,
  SHORE_BOMBARD_FACTOR,
  fireAt,
  computeSeaControl,
  blockaded,
  seaRoute,
  routeLoss,
  RAID_LOSS,
  zoneClosed,
  detectChance,
  inSeaBattle,
  fleetSpeed,
  baseDistances,
  fleetOilUse,
  intelProvinces,
  movementVisible,
  armyOf,
  commandFactor,
  provinceValue,
  capitulationStatus,
  industryOf,
  economyOf,
  TRADE_PRICE,
  leaderAvailable,
  leaderFire,
  rankTitle,
  leaderTitle,
  leaderRank,
  leaderUnavailableReason,
  governmentFromSliders,
  policyBlocker,
  policyFactor,
  warNeutralityFor,
  WAR_NEUTRALITY,
  isolationBlocker,
  allianceBlocker,
  campDrift,
  techFactor,
  modelLabel,
  genericModelLabel,
  unitModelLabel,
  techNationalName,
  brigadeModelLabel,
  consumerDemand,
  CONSUMER_DISSENT,
  CONSUMER_RELIEF,
  VICTORY_RELIEF,
  dissentCombatFactor,
  dissentIcFactor,
  dissentRecruitFactor,
  provinceOutputFactor,
  ownNeed,
  tradeRoute,
  stepHours,
  supplyAt,
  power,
  deployLocation,
  researchOf,
  runAIDiplomacy,
  runAITrade,
  type Condition,
  type Effect,
  type EventDef,
  type GameState,
  type SimEvent,
  type Unit,
} from "../src/index.js";

/**
 * Testkarta (x i kartpixlar, 1 px = 1 km):
 *
 *   a(GER) — b(GER) — c(GER)
 *              |
 *            x(POL) — y(POL)
 *              |
 *            n(SWE, neutral)
 */
function makeState(): GameState {
  const p = (id: string, owner: string, neighbors: string[], x: number, y = 0) => ({
    id, name: id, owner, controller: owner, terrain: "plains" as const, infra: 1, neighbors, x, y,
  });
  return {
    tick: 0,
    startDate: "1939-09-01",
    rngState: 42,
    kmPerPixel: 1,
    provinces: {
      a: p("a", "GER", ["b"], 0),
      b: p("b", "GER", ["a", "c", "x"], 80),
      c: p("c", "GER", ["b"], 160),
      x: p("x", "POL", ["b", "y", "n"], 80, 80),
      y: p("y", "POL", ["x"], 160, 80),
      n: p("n", "SWE", ["x"], 80, 160),
    },
    nations: {
      GER: { tag: "GER", name: "Germany", color: "#666666" },
      POL: { tag: "POL", name: "Poland", color: "#aa5566" },
      SWE: { tag: "SWE", name: "Sweden", color: "#4466aa" },
    },
    unitTypes: {
      infantry: { id: "infantry", name: "Infantry Division", symbol: "infantry", speed: 4, softAttack: 4, hardAttack: 1, defense: 6, toughness: 4, softness: 1, morale: 1, maxOrg: 60, cost: 100, buildDays: 10 },
    },
    units: {},
    wars: [],
    battles: {},
    events: [],
    flags: {},
    firedEvents: {},
    pendingEvents: [],
    // Som standard spelas alla av människor, så att AI:n inte lägger sig i testerna.
    humanNations: ["GER", "POL", "SWE"],
    capitulated: [],
    peaceOffers: [],
    warStart: {},
    peaceCooldowns: {},
    settings: { historicalAI: false },
    supply: {},
    economy: {},
    nextUnitSeq: 1,
  };
}

function addUnit(s: GameState, id: string, owner: string, location: string): Unit {
  const u: Unit = { id, owner, name: id, type: "infantry", location, strength: 100, org: 60, path: [], progress: 0 };
  s.units[id] = u;
  return u;
}

function run(s: GameState, hours: number) {
  const events: SimEvent[] = [];
  for (let i = 0; i < hours; i++) events.push(...step(s));
  return events;
}

describe("tid", () => {
  it("räknar datum från ticks", () => {
    expect(formatDate(dateAt("1939-09-01", 0))).toBe("1939-09-01 00:00");
    expect(formatDate(dateAt("1939-09-01", 24 * 30 + 5))).toBe("1939-10-01 05:00");
  });
});

describe("diplomati och vägar", () => {
  it("går inte in i fiendeland utan krig", () => {
    const s = makeState();
    const u = addUnit(s, "g1", "GER", "a");
    expect(findPath(s, u, "c")).toEqual(["b", "c"]);
    expect(findPath(s, u, "x")).toBeNull();
  });

  it("krigsförklaring öppnar vägen, men inte genom neutrala", () => {
    const s = makeState();
    const u = addUnit(s, "g1", "GER", "a");
    const r = applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    expect(r.ok).toBe(true);
    expect(atWar(s, "POL", "GER")).toBe(true);
    expect(findPath(s, u, "y")).toEqual(["b", "x", "y"]);
    expect(findPath(s, u, "n")).toBeNull();
    expect(applyOrder(s, "GER", { type: "declareWar", target: "POL" }).ok).toBe(false);
  });

  it("militär passage: gästen får gå in och försörjas i värdlandet, men inte efter krig", () => {
    const s = makeState();
    s.nations.POL!.capital = "y";
    s.access = [["POL", "SWE"]];
    const u = addUnit(s, "p1", "POL", "y");
    expect(findPath(s, u, "n")).toEqual(["x", "n"]);
    run(s, 1);
    expect(s.supply.POL!.n).toBe(1);
    applyOrder(s, "SWE", { type: "declareWar", target: "POL" });
    run(s, 1);
    // I krig gäller passagen inte längre; n är då fientligt (anfall), inte försörjt.
    expect(s.supply.POL!.n).toBeUndefined();
  });

  it("avvisar order för annans enhet", () => {
    const s = makeState();
    addUnit(s, "g1", "GER", "a");
    expect(applyOrder(s, "POL", { type: "move", unitId: "g1", target: "c" }).ok).toBe(false);
  });
});

describe("rörelse och ockupation", () => {
  it("flyttar enheten längs vägen över tid", () => {
    const s = makeState();
    addUnit(s, "g1", "GER", "a");
    applyOrder(s, "GER", { type: "move", unitId: "g1", target: "c" });
    const moved = run(s, 24 * 5).flatMap((e) => (e.type === "unitMoved" ? [e.to] : []));
    expect(moved).toEqual(["b", "c"]);
    expect(s.units.g1!.location).toBe("c");
  });

  it("tar en tom fientlig provins", () => {
    const s = makeState();
    addUnit(s, "g1", "GER", "b");
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    applyOrder(s, "GER", { type: "move", unitId: "g1", target: "x" });
    const events = run(s, 48);
    expect(s.provinces.x!.controller).toBe("GER");
    expect(s.provinces.x!.owner).toBe("POL");
    expect(events.some((e) => e.type === "provinceCaptured" && e.province === "x")).toBe(true);
  });
});

describe("strid", () => {
  it("överlägsen anfallare slår ut försvararen, som retirerar", () => {
    const s = makeState();
    for (const id of ["g1", "g2", "g3"]) addUnit(s, id, "GER", "b");
    addUnit(s, "p1", "POL", "x");
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    for (const id of ["g1", "g2", "g3"]) applyOrder(s, "GER", { type: "move", unitId: id, target: "x" });

    const first = step(s);
    expect(first.some((e) => e.type === "battleStarted" && e.province === "x")).toBe(true);
    expect(s.battles.x?.attackers).toEqual(["g1", "g2", "g3"]);

    const events = run(s, 24 * 5);
    expect(events.some((e) => e.type === "unitRetreated" && e.unitId === "p1" && e.to === "y")).toBe(true);
    expect(events.some((e) => e.type === "battleEnded" && e.winner === "attackers")).toBe(true);
    expect(s.provinces.x!.controller).toBe("GER");
    expect(s.units.p1!.location).toBe("y");
    expect(s.units.p1!.strength).toBeLessThan(100);
  });

  it("inringad försvarare förintas", () => {
    const s = makeState();
    for (const id of ["g1", "g2", "g3"]) addUnit(s, id, "GER", "x");
    addUnit(s, "p1", "POL", "y"); // y har bara x som granne, och där står tyskarna
    s.provinces.x!.controller = "GER";
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    for (const id of ["g1", "g2", "g3"]) applyOrder(s, "GER", { type: "move", unitId: id, target: "y" });
    const events = run(s, 24 * 5);
    expect(events.some((e) => e.type === "unitDestroyed" && e.unitId === "p1" && e.encircled)).toBe(true);
    expect(s.units.p1).toBeUndefined();
    expect(s.provinces.y!.controller).toBe("GER");
  });

  it("ensam anfallare mot försvarare i bättre läge kör fast", () => {
    const s = makeState();
    addUnit(s, "g1", "GER", "b");
    addUnit(s, "p1", "POL", "x");
    s.provinces.x!.terrain = "hills";
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    applyOrder(s, "GER", { type: "move", unitId: "g1", target: "x" });
    const events = run(s, 24 * 7);
    expect(events.some((e) => e.type === "attackStalled" && e.unitId === "g1")).toBe(true);
    expect(s.provinces.x!.controller).toBe("POL");
    expect(s.units.g1!.location).toBe("b");
  });

  it("en anfallare med för lite organisation går inte in i striden igen", () => {
    const s = makeState();
    addUnit(s, "g1", "GER", "b");
    addUnit(s, "p1", "POL", "x");
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    applyOrder(s, "GER", { type: "move", unitId: "g1", target: "x" });
    // Nästan ingen organisation (under tiondelen): anfallet avbryts i stället för att börja.
    s.units.g1!.org = 1;
    const events = run(s, 1);
    expect(events.some((e) => e.type === "attackStalled" && e.unitId === "g1")).toBe(true);
    expect(s.units.g1!.path).toEqual([]);
    expect(Object.keys(s.battles)).toEqual([]);
  });
});

describe("determinism", () => {
  it("samma seed ger samma slumpserie", () => {
    const a = makeState();
    const b = makeState();
    expect(Array.from({ length: 5 }, () => nextRandom(a))).toEqual(Array.from({ length: 5 }, () => nextRandom(b)));
  });

  it("samma ordrar ger identiskt state, även med strid", () => {
    const go = () => {
      const s = makeState();
      for (const id of ["g1", "g2"]) addUnit(s, id, "GER", "b");
      addUnit(s, "p1", "POL", "x");
      applyOrder(s, "GER", { type: "declareWar", target: "POL" });
      for (const id of ["g1", "g2"]) applyOrder(s, "GER", { type: "move", unitId: id, target: "y" });
      run(s, 200);
      return JSON.stringify(s);
    };
    expect(go()).toBe(go());
  });
});

describe("events", () => {
  const annex = {
    id: "annex_x",
    title: "Annex",
    description: "",
    fire_for: ["GER"],
    trigger: { all: [{ date_after: "1939-09-02" }, { at_war: { a: "GER", b: "POL" } }] },
    mean_time_to_happen_days: 0,
    options: [
      { id: "yes", text: "Yes", ai_weight: 100, historical: true, effects: [{ transfer_province: { province: "x", to: "GER" } }, { set_flag: "annexed" }] },
      { id: "no", text: "No", ai_weight: 0, historical: false, effects: [] },
    ],
  };

  it("AI-nation får eventet direkt när villkoret uppfylls och väljer efter vikt", () => {
    const s = makeState();
    s.humanNations = ["POL", "SWE"];
    s.events = [annex];
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    run(s, 24); // 2 september 00:00 – villkoret precis uppfyllt
    expect(s.flags.annexed).toBe(true);
    expect(s.provinces.x!.owner).toBe("GER");
    // Avfyras bara en gång.
    const events = run(s, 24 * 3);
    expect(events.some((e) => e.type === "eventFired")).toBe(false);
  });

  it("mänsklig spelare får välja, och AI väljer när tiden gått ut", () => {
    const s = makeState();
    s.events = [annex];
    s.humanNations = ["GER"];
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    run(s, 24);
    expect(s.pendingEvents.map((p) => p.key)).toEqual(["annex_x:GER"]);
    expect(applyOrder(s, "POL", { type: "eventChoice", key: "annex_x:GER", option: "no" }).ok).toBe(false);
    expect(applyOrder(s, "GER", { type: "eventChoice", key: "annex_x:GER", option: "no" }).ok).toBe(true);
    expect(s.pendingEvents).toEqual([]);
    expect(s.provinces.x!.owner).toBe("POL");

    const t = makeState();
    t.events = [annex];
    t.humanNations = ["GER"];
    applyOrder(t, "GER", { type: "declareWar", target: "POL" });
    run(t, 24 + 14 * 24 + 1);
    expect(t.pendingEvents).toEqual([]);
    expect(t.provinces.x!.owner).toBe("GER");
  });
});

describe("kapitulation", () => {
  it("nation utan huvudstad och med under hälften av landet kapitulerar", () => {
    const s = makeState();
    s.nations.POL!.capital = "x";
    addUnit(s, "p1", "POL", "n"); // polsk enhet (i neutralt land, för testets skull)
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    s.provinces.x!.controller = "GER";
    s.provinces.y!.controller = "GER";
    const events = run(s, 24);
    expect(events.some((e) => e.type === "capitulated" && e.nation === "POL" && e.to === "GER")).toBe(true);
    expect(s.capitulated).toEqual(["POL"]);
    expect(atWar(s, "GER", "POL")).toBe(false);
    expect(s.units.p1).toBeUndefined();
    expect(applyOrder(s, "POL", { type: "declareWar", target: "GER" }).ok).toBe(false);
    // Kapitulation = annektering: ockupanten blir ägare.
    expect(s.provinces.x!.owner).toBe("GER");
    expect(s.provinces.y!.owner).toBe("GER");
  });

  it("med huvudstaden kvar kapitulerar man inte", () => {
    const s = makeState();
    s.nations.POL!.capital = "x";
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    s.provinces.y!.controller = "GER";
    run(s, 48);
    expect(s.capitulated).toEqual([]);
  });
});

describe("fred", () => {
  /** GER mot POL (AI). POL har huvudstad i x (värd 3) och y (värd 1). */
  function war() {
    const s = makeState();
    s.nations.POL!.capital = "x";
    s.humanNations = ["GER", "SWE"];
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    s.warStart["GER-POL"] = -31 * 24; // kriget har pågått en månad
    return s;
  }

  it("krigspoäng räknas på ockuperat land viktat efter värde", () => {
    const s = war();
    expect(warScore(s, "GER", "POL")).toBe(0);
    s.provinces.y!.controller = "GER";
    expect(warScore(s, "GER", "POL")).toBe(25);
    expect(warScore(s, "POL", "GER")).toBe(-25);
    s.provinces.a!.controller = "POL";
    expect(warScore(s, "GER", "POL")).toBe(25 - 33);
  });

  it("AI förhandlar inte i ett ungt krig, och man får vänta innan nästa förslag", () => {
    const s = war();
    s.warStart["GER-POL"] = 0;
    const r = applyOrder(s, "GER", { type: "proposePeace", target: "POL", demands: [], concessions: [] });
    expect(r.ok && r.events?.some((e) => e.type === "peaceRejected")).toBe(true);
    expect(atWar(s, "GER", "POL")).toBe(true);
    expect(applyOrder(s, "GER", { type: "proposePeace", target: "POL", demands: [], concessions: [] }).ok).toBe(false);
    run(s, 7 * 24);
    expect(applyOrder(s, "GER", { type: "proposePeace", target: "POL", demands: [], concessions: [] }).ok).toBe(true);
  });

  it("efter en månad av dödläge godtar AI vitfred; den som ligger efter måste ge upp det motparten håller", () => {
    const s = war();
    const r = applyOrder(s, "GER", { type: "proposePeace", target: "POL", demands: [], concessions: [] });
    expect(r.ok && r.events?.some((e) => e.type === "peaceSigned")).toBe(true);

    const t = war();
    t.provinces.a!.controller = "POL"; // POL håller en av tre tyska provinser
    expect(applyOrder(t, "GER", { type: "proposePeace", target: "POL", demands: [], concessions: [] }).ok).toBe(true);
    expect(atWar(t, "GER", "POL")).toBe(true);
    t.peaceCooldowns = {};
    applyOrder(t, "GER", { type: "proposePeace", target: "POL", demands: [], concessions: ["a"] });
    expect(atWar(t, "GER", "POL")).toBe(false);
    expect(t.provinces.a!.owner).toBe("POL");
  });

  it("AI godtar att den som leder behåller det den håller, men inte den som ligger efter", () => {
    const s = war();
    s.provinces.y!.controller = "GER";
    s.provinces.a!.controller = "POL";
    s.provinces.c!.controller = "POL"; // POL håller 2 av 3 tyska provinser → GER ligger efter
    expect(applyOrder(s, "GER", { type: "proposePeace", target: "POL", demands: ["y"], concessions: [] }).ok).toBe(true);
    expect(atWar(s, "GER", "POL")).toBe(true); // avböjt

    // Viljan att slåss: POL har kvar hälften av sitt land och avträder inget (Kina 1937–45).
    const u = war();
    u.provinces.y!.controller = "GER";
    expect(capitulationStatus(u, "POL").share).toBeGreaterThan(0.45);
    applyOrder(u, "GER", { type: "proposePeace", target: "POL", demands: ["y"], concessions: [] });
    expect(atWar(u, "GER", "POL")).toBe(true);

    const t = war();
    t.provinces.y!.controller = "GER"; // GER leder och kräver bara det den håller
    t.provinces.y!.victoryPoints = 8; // POL har kvar under 30 %: nära kapitulation, avträder
    addUnit(t, "g1", "GER", "y");
    const r = applyOrder(t, "GER", { type: "proposePeace", target: "POL", demands: ["y"], concessions: [] });
    expect(r.ok && r.events?.some((e) => e.type === "peaceSigned")).toBe(true);
    expect(atWar(t, "GER", "POL")).toBe(false);
    expect(t.provinces.y!.owner).toBe("GER");
    expect(t.provinces.x!.owner).toBe("POL");
    expect(t.units.g1!.location).toBe("y"); // står nu i eget land
  });

  it("vid fred lämnas övrigt ockuperat land tillbaka och trupper i främmande land flyttas hem", () => {
    const s = war();
    s.humanNations = ["GER", "POL", "SWE"];
    s.provinces.y!.controller = "GER";
    addUnit(s, "g1", "GER", "y");
    expect(applyOrder(s, "GER", { type: "proposePeace", target: "POL", demands: [], concessions: [] }).ok).toBe(true);
    expect(s.peaceOffers).toHaveLength(1);
    expect(applyOrder(s, "GER", { type: "respondPeace", offerId: s.peaceOffers[0]!.id, accept: true }).ok).toBe(false);
    expect(applyOrder(s, "POL", { type: "respondPeace", offerId: s.peaceOffers[0]!.id, accept: true }).ok).toBe(true);
    expect(atWar(s, "GER", "POL")).toBe(false);
    expect(s.provinces.y!.controller).toBe("POL");
    expect(s.units.g1!.location).toBe("b"); // närmaste egna provins
  });

  it("obesvarade förslag går ut", () => {
    const s = war();
    s.humanNations = ["GER", "POL", "SWE"];
    applyOrder(s, "GER", { type: "proposePeace", target: "POL", demands: [], concessions: [] });
    const events = run(s, 14 * 24);
    expect(events.some((e) => e.type === "peaceRejected" && e.reason === "expired")).toBe(true);
    expect(s.peaceOffers).toEqual([]);
  });

  it("annektering: kräver man allt och motparten godtar upphör nationen", () => {
    const s = war();
    s.humanNations = ["GER", "POL", "SWE"];
    addUnit(s, "p1", "POL", "y");
    applyOrder(s, "GER", { type: "proposePeace", target: "POL", demands: ["x", "y"], concessions: [] });
    applyOrder(s, "POL", { type: "respondPeace", offerId: s.peaceOffers[0]!.id, accept: true });
    expect(s.provinces.x!.owner).toBe("GER");
    expect(s.capitulated).toEqual(["POL"]);
    expect(s.units.p1).toBeUndefined();
  });

  it("annektering via event, och huvudstaden flyttas när den lämnas över", () => {
    const s = makeState();
    s.nations.POL!.capital = "x";
    s.events = [
      {
        id: "baltic", title: "", description: "", fire_for: ["GER"], trigger: { date_after: "1939-09-01" },
        mean_time_to_happen_days: 0,
        options: [{ id: "go", text: "", ai_weight: 1, historical: true, effects: [{ transfer_province: { province: "x", to: "GER" } }] }],
      },
    ];
    s.humanNations = [];
    run(s, 24);
    expect(s.provinces.x!.owner).toBe("GER");
    expect(s.nations.POL!.capital).toBe("y");
    s.events = [
      {
        id: "annex", title: "", description: "", fire_for: ["GER"], trigger: { date_after: "1939-09-01" },
        mean_time_to_happen_days: 0,
        options: [{ id: "go", text: "", ai_weight: 1, historical: true, effects: [{ annex: { nation: "POL", by: "GER" } }] }],
      },
    ];
    const events = run(s, 24);
    expect(events.some((e) => e.type === "nationAnnexed" && e.nation === "POL" && e.by === "GER")).toBe(true);
    expect(s.provinces.y!.owner).toBe("GER");
    expect(s.capitulated).toEqual(["POL"]);
  });
});

describe("produktion", () => {
  function eco() {
    const s = makeState();
    for (const p of Object.values(s.provinces)) p.industry = 10; // GER 30 IC, POL 20 IC
    s.nations.GER!.capital = "a";
    for (const t of ["GER", "POL"]) economyOf(s, t).manpower = 1000;
    return s;
  }

  it("arbetskraft: rekryter efter befolkning och lag, divisioner kostar arbetskraft", () => {
    const s = eco();
    for (const p of Object.values(s.provinces)) p.population = 0;
    s.provinces.a!.population = 36500; // 36,5 miljoner
    s.provinces.b!.population = 36500;
    s.provinces.b!.colonial = true; // räknas med 10 %
    const econ = economyOf(s, "GER");
    econ.manpower = 20;
    econ.mobilization = "limited"; // 0,6 % per år
    run(s, 24);
    // (36 500 + 3 650) × 0,006 / 365 = 0,66 tusen per dag
    expect(econ.manpowerGrowth).toBeCloseTo(0.66, 2);
    expect(applyOrder(s, "GER", { type: "queueProduction", unitType: "infantry", count: 1 }).ok).toBe(true);
    expect(econ.manpower).toBeCloseTo(20.66 - 12, 1);
    expect(applyOrder(s, "GER", { type: "queueProduction", unitType: "infantry", count: 1 }).ok).toBe(false);
    // Avbrott ger tillbaka arbetskraften.
    applyOrder(s, "GER", { type: "cancelProduction", itemId: econ.queue[0]!.id });
    expect(econ.manpower).toBeCloseTo(20.66, 1);
    // Total mobilisering kräver krig och sänker IC.
    expect(applyOrder(s, "GER", { type: "setMobilization", law: "total" }).ok).toBe(false);
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    expect(applyOrder(s, "GER", { type: "setMobilization", law: "total" }).ok).toBe(true);
    run(s, 24);
    expect(econ.ic).toBeCloseTo(30 * 0.85, 1);
    expect(econ.manpowerGrowth).toBeCloseTo((40150 * 0.032) / 365, 2);
  });

  it("påfyllning begränsas av arbetskraften", () => {
    const s = eco();
    for (const p of Object.values(s.provinces)) p.population = 0;
    for (let i = 1; i <= 4; i++) addUnit(s, `g${i}`, "GER", "a").strength = 50;
    const econ = economyOf(s, "GER");
    econ.manpower = 0.1;
    run(s, 24);
    // Behov: 4 × 1,2 poäng × 12/100 = 0,58 tusen; poolen räcker till ~17 %.
    expect(econ.manpowerFunding).toBeCloseTo(0.1 / 0.576, 1);
    expect(econ.manpower).toBeCloseTo(0, 3);
  });

  it("IC räknas på egna provinser, ockuperade ger 30 %", () => {
    const s = eco();
    expect(industryOf(s, "GER").total).toBe(30);
    s.provinces.x!.controller = "GER";
    expect(industryOf(s, "GER").total).toBe(33);
    expect(industryOf(s, "POL").total).toBe(10);
    // Annekterad mark (någon annans kärnland) ger hälften, egen kärna fullt.
    s.provinces.x!.owner = "GER";
    s.provinces.x!.core = "POL";
    expect(industryOf(s, "GER").total).toBe(35);
    expect(industryAll(s).get("GER")).toBe(35);
    s.provinces.x!.core = "GER";
    expect(industryOf(s, "GER").total).toBe(40);
  });

  it("beställningar byggs parallellt med tak per dag och sätts in i huvudstaden", () => {
    const s = eco();
    expect(applyOrder(s, "GER", { type: "queueProduction", unitType: "infantry", count: 3 }).ok).toBe(true);
    run(s, 24);
    // 30 IC − 8 % konsumtionsvaror (auktoritärt i fred) = 27,6; varje beställning tar högst 100/10 = 10 per dag.
    expect(s.economy.GER!.consumerGoods).toBeCloseTo(2.4, 5);
    expect(s.economy.GER!.queue.map((q) => Math.round(q.progress * 10) / 10)).toEqual([10, 10, 7.6]);
    expect(s.economy.GER!.unused).toBe(0);
    // Den tredje får 7,6 per dag tills de två första är klara och blir klar tre dagar senare.
    const events = run(s, 12 * 24);
    const deployed = events.filter((e) => e.type === "unitDeployed");
    expect(deployed).toHaveLength(3);
    const u = Object.values(s.units).find((x) => x.owner === "GER")!;
    expect(u.location).toBe("a");
    expect(u.name).toBe("1st Infantry Division");
    expect(u.org).toBeLessThanOrEqual(60);
  });

  it("kö: avbryt och prioritera", () => {
    const s = eco();
    applyOrder(s, "GER", { type: "queueProduction", unitType: "infantry", count: 2 });
    const [first, second] = s.economy.GER!.queue;
    expect(applyOrder(s, "GER", { type: "prioritizeProduction", itemId: second!.id }).ok).toBe(true);
    expect(s.economy.GER!.queue[0]!.id).toBe(second!.id);
    expect(applyOrder(s, "GER", { type: "cancelProduction", itemId: first!.id }).ok).toBe(true);
    expect(s.economy.GER!.queue).toHaveLength(1);
    expect(applyOrder(s, "POL", { type: "cancelProduction", itemId: second!.id }).ok).toBe(false);
  });

  it("förnödenheter: IC fyller lagret, trupperna förbrukar, påfyllning tar av lagret", () => {
    const s = eco();
    for (let i = 0; i < 6; i++) addUnit(s, `g${i}`, "GER", "a").strength = 50;
    s.supply = { GER: { a: 1, b: 1, c: 1 } };
    const econ = economyOf(s, "GER");
    econ.supplies = 0;
    econ.supplyTargetDays = 0;
    run(s, 24);
    // Förbrukning i fred: 6 × 0,4 × 50 % × 0,6 = 0,72. Påfyllning: 6 × 1,2 poäng × 100 IC × 0,0028 = 2,02.
    expect(econ.supplyUsed).toBeCloseTo(0.72, 1);
    expect(econ.reinforce).toBeCloseTo(2.02, 1);
    expect(econ.supplyProduced).toBeCloseTo(2.8, 1);
    expect(econ.production).toBe(0);
    expect(econ.unused).toBeCloseTo(30 - 2.4 - 2.8, 1);
    expect(econ.reinforceFunding).toBeCloseTo(1);
    expect(econ.supplyFactor).toBe(1);

    // Lagermål: 30 dagars förbrukning (36); det som saknas fylls på med 3 % per dag, och det som
    // blir över av IC:n läggs till hälften i lagret.
    applyOrder(s, "GER", { type: "setSupplyTarget", days: 30 });
    run(s, 24);
    expect(econ.supplies).toBeGreaterThan(3);

    // Utan IC tar lagret slut: trupperna får en del, påfyllningen stannar.
    for (const p of Object.values(s.provinces)) p.industry = 0;
    econ.supplies = 0.36;
    run(s, 24);
    expect(econ.supplyFactor).toBeCloseTo(0.5, 1);
    expect(econ.reinforceFunding).toBe(0);
    // Försörjningen som når fram: 25 % + 75 % × lagrets andel.
    expect(supplyAt(s, s.units.g0!)).toBeCloseTo(0.25 + 0.75 * 0.5, 1);
  });
});

describe("råvaror", () => {
  it("produktion, industrins förbrukning och brist som sänker IC", () => {
    const s = makeState();
    for (const p of Object.values(s.provinces)) p.industry = 10; // GER 30 IC
    s.nations.GER!.capital = "a";
    s.provinces.a!.resources = { coal: 30, ore: 10, rare: 3 };
    const econ = economyOf(s, "GER");
    econ.stock = { coal: 0, ore: 0, oil: 0, rare: 0 };
    run(s, 24);
    // Behov: kol 30, malm 15, strategiska 3 → malmen räcker till 10/15 = 2/3.
    expect(econ.industryFactor).toBeCloseTo(0.25 + 0.75 * (2 / 3), 2);
    expect(econ.ic).toBeCloseTo(30 * econ.industryFactor!, 1);
    expect(econ.stock!.ore).toBeCloseTo(0, 5);
    // Industrin går på 75 % och förbrukar kol därefter; malmen tar slut.
    expect(econ.stock!.coal).toBeCloseTo(30 - 22.5, 5);
    // Ockuperad källa ger hälften; utan förbindelse med hemlandet inget.
    s.provinces.x!.resources = { ore: 10 };
    s.provinces.x!.controller = "GER";
    run(s, 24);
    expect(econ.resProduced!.ore).toBeCloseTo(15, 5);
  });

  it("brist på strategiska material sänker IC mindre (ersättning), syntetmaterial av kol, lagret har tak", () => {
    const s = makeState();
    for (const p of Object.values(s.provinces)) p.industry = 10; // GER 30 IC
    s.nations.GER!.capital = "a";
    s.provinces.a!.resources = { coal: 100, ore: 15 };
    const econ = economyOf(s, "GER");
    econ.stock = { coal: 1e6, ore: 1e6, oil: 0, rare: 0 };
    run(s, 24);
    expect(econ.industryFactor).toBeCloseTo(0.6, 2);
    expect(econ.stock!.coal).toBeCloseTo(30 * 730, 0); // tak: två års förbrukning
    econ.syntheticRare = 1.5;
    run(s, 24);
    expect(econ.synthRareProduced).toBeCloseTo(1.5, 5);
    expect(econ.industryFactor).toBeCloseTo(0.6 + 0.4 * (1.5 / 3), 2);
  });

  it("olja: pansar förbrukar, brist gör dem långsammare och svagare; syntetbränsle av kol", () => {
    const s = makeState();
    s.nations.GER!.capital = "a";
    s.supply = { GER: { a: 1, b: 1, c: 1 } };
    const t = addUnit(s, "g1", "GER", "a");
    t.type = "armor";
    s.unitTypes.armor = { ...s.unitTypes.infantry!, id: "armor", oilUse: 1 };
    const econ = economyOf(s, "GER");
    econ.stock = { coal: 1e6, ore: 1e6, oil: 0.5, rare: 1e6 };
    const before = stepHours(s, t, s.provinces.a!, s.provinces.b!)!;
    run(s, 24);
    expect(econ.oilFactor).toBeCloseTo(0.5, 2);
    expect(stepHours(s, t, s.provinces.a!, s.provinces.b!)!).toBeGreaterThan(before);
    expect(supplyAt(s, t)).toBeCloseTo(0.4 + 0.6 * 0.5, 2);
    econ.syntheticOil = 2;
    run(s, 24);
    expect(econ.synthProduced).toBe(2);
    expect(econ.oilFactor).toBe(1);
  });
});

describe("handel", () => {
  function tradeState() {
    const s = makeState();
    s.humanNations = ["GER", "POL"]; // Sverige är AI
    for (const p of Object.values(s.provinces)) p.industry = 10; // GER 30, SWE 10 IC
    s.nations.GER!.capital = "a";
    s.nations.SWE!.capital = "n";
    s.provinces.n!.resources = { ore: 40 };
    s.provinces.a!.resources = { coal: 100, rare: 10 };
    for (const t of ["GER", "POL", "SWE"]) economyOf(s, t).stock = { coal: 0, ore: 0, oil: 0, rare: 0 };
    economyOf(s, "SWE").stock = { coal: 5000, ore: 5000, oil: 0, rare: 5000 };
    run(s, 24); // en dag så att produktion och behov är kända
    return s;
  }

  it("köp från AI med överskott, leverans och betalning; krig bryter avtalet", () => {
    const s = tradeState();
    const ger = economyOf(s, "GER");
    expect(ger.industryFactor).toBeCloseTo(0.25, 2); // ingen malm
    // Sverige: 40 malm − 5 eget behov = 35 över.
    expect(applyOrder(s, "GER", { type: "proposeTrade", partner: "SWE", resource: "ore", amount: 50, buy: true }).ok).toBe(false);
    expect(applyOrder(s, "GER", { type: "proposeTrade", partner: "SWE", resource: "ore", amount: 20, buy: true }).ok).toBe(true);
    run(s, 24);
    const t = s.trades![0]!;
    expect(t.delivered).toBe(20);
    expect(t.price).toBeCloseTo(20 * TRADE_PRICE.ore, 5);
    // GER: 30 IC − 1,6 i betalning; behöver 14,2 malm och har 20 → full industri.
    expect(ger.industryFactor).toBe(1);
    expect(ger.ic).toBeCloseTo(30 - 1.6, 1);
    expect(economyOf(s, "SWE").ic).toBeCloseTo(10 + 1.6, 1);
    applyOrder(s, "GER", { type: "declareWar", target: "SWE" });
    run(s, 24);
    expect(s.trades).toEqual([]);
  });

  it("AI frågar en spelare om det den inte får av AI-nationerna, högst en gång i kvartalet", () => {
    const s = tradeState();
    s.nations.SWE!.smallTrades = "ask";
    s.humanNations = ["SWE", "POL"]; // Tyskland är AI och saknar malm; Sverige är spelare med malm över
    s.tick = 7 * 24 * 10;
    const events: SimEvent[] = [];
    runAITrade(s, events);
    const req = s.diploRequests?.find((r) => r.kind === "trade");
    expect(req?.from).toBe("GER");
    expect(req?.to).toBe("SWE");
    expect(req?.trade?.resource).toBe("ore");
    expect(req?.trade?.buy).toBe(true);
    // Spelaren avböjer (förfrågan försvinner): ingen ny fråga förrän efter ett kvartal.
    s.diploRequests = [];
    s.tick += 7 * 24;
    runAITrade(s, events);
    expect(s.diploRequests).toEqual([]);
    s.tick += 13 * 7 * 24;
    runAITrade(s, events);
    expect(s.diploRequests?.length).toBe(1);
  });

  it("små köpförfrågningar: avböjs i tysthet, godtas eller visas efter spelarens val; allierade visas alltid", () => {
    const s = tradeState();
    s.humanNations = ["SWE", "POL"];
    s.tick = 7 * 24 * 10;
    expect(isSmallTrade(s, "GER", "SWE", 0.5)).toBe(true);
    s.economy!.GER!.icBase = 10;
    runAITrade(s, []);
    expect(s.diploRequests ?? []).toEqual([]);
    expect(s.trades ?? []).toEqual([]);
    expect(applyOrder(s, "SWE", { type: "smallTrades", mode: "accept" }).ok).toBe(true);
    s.tick += 7 * 24;
    runAITrade(s, []);
    expect(s.trades!.some((t) => t.importer === "GER" && t.exporter === "SWE")).toBe(true);
    s.factions = [{ id: "f", name: "F", leader: "SWE", members: ["GER", "SWE"] }] as never;
    expect(isSmallTrade(s, "GER", "SWE", 0.5)).toBe(false);
  });

  it("oljebolagens skyddsmakt stoppar försäljningen till dess fiender, om inte relationen är mycket god", () => {
    const s = tradeState();
    s.nations.SWE!.oilPatron = "POL";
    expect(oilPatronBlocks(s, "SWE", "GER", "oil")).toBe(null);
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    expect(oilPatronBlocks(s, "SWE", "GER", "oil")).toBe("POL");
    expect(oilPatronBlocks(s, "SWE", "GER", "ore")).toBe(null);
    setRelation(s, "SWE", "GER", OIL_PATRON_RELATION);
    expect(oilPatronBlocks(s, "SWE", "GER", "oil")).toBe(null);
  });

  it("byteshandel: malm mot kol till samma marknadsvärde, betalningen går åt andra hållet", () => {
    const s = tradeState();
    economyOf(s, "SWE").stock!.coal = 0; // Sverige behöver kol
    run(s, 24);
    const value = (20 * TRADE_PRICE.ore) / TRADE_PRICE.coal; // 32 kol
    expect(applyOrder(s, "GER", { type: "proposeTrade", partner: "SWE", resource: "ore", amount: 20, buy: true, payResource: "coal", payAmount: value - 5 }).ok).toBe(false);
    expect(applyOrder(s, "GER", { type: "proposeTrade", partner: "SWE", resource: "ore", amount: 20, buy: true, payResource: "coal", payAmount: value }).ok).toBe(true);
    const t = s.trades![0]!;
    expect(t.price).toBe(0);
    const coalBefore = economyOf(s, "SWE").stock!.coal ?? 0;
    run(s, 24);
    expect(t.delivered).toBe(20);
    // Sveriges kol: +32 från Tyskland, minus en dags egen förbrukning.
    expect((economyOf(s, "SWE").stock!.coal ?? 0) - coalBefore).toBeGreaterThan(value - 15);
  });

  /** Havszon S1 mellan tyska a och svenska n, och en polsk flotta. */
  function seaTradeState() {
    const s = tradeState();
    const a = s.provinces.a!, n = s.provinces.n!;
    a.coastal = n.coastal = true;
    s.seaZones = { S1: { id: "S1", name: "Sea One", neighbors: [], coasts: ["a", "n"], x: (a.x + n.x) / 2, y: (a.y + n.y) / 2 } };
    a.seaZones = ["S1"];
    n.seaZones = ["S1"];
    s.shipTypes = {
      battleship: { id: "battleship", name: "Battleship", short: "BB", role: "capital", seaAttack: 18, subAttack: 0, convoyAttack: 2, shoreBombard: 6, airAttack: 4, seaDefense: 20, airDefense: 8, detection: 4, visibility: 30, speed: 30, range: 3000, maxOrg: 40, cost: 4500, buildDays: 720, manpower: 2, oilUse: 4 },
      submarine: { id: "submarine", name: "Submarine Flotilla", short: "SS", role: "submarine", seaAttack: 4, subAttack: 0, convoyAttack: 8, shoreBombard: 0, airAttack: 0, seaDefense: 2, airDefense: 1, detection: 3, visibility: 3, speed: 30, range: 6000, maxOrg: 30, cost: 500, buildDays: 180, manpower: 0.5, oilUse: 0.5 },
      destroyer: { id: "destroyer", name: "Destroyer Flotilla", short: "DD", role: "screen", seaAttack: 3, subAttack: 6, convoyAttack: 2, shoreBombard: 1, airAttack: 3, seaDefense: 4, airDefense: 4, detection: 7, visibility: 10, speed: 60, range: 4000, maxOrg: 30, cost: 600, buildDays: 180, manpower: 0.5, oilUse: 1 },
    };
    s.fleets = {};
    return s;
  }

  it("blockad: en fiendeflotta som behärskar havet stänger sjövägen, landvägen finns kvar", () => {
    const s = seaTradeState();
    computeSeaControl(s);
    expect(tradeRoute(s, "GER", "SWE")).toBe("sea");
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    // Krig räcker inte: utan polsk flotta på havet är sjövägen öppen.
    expect(tradeRoute(s, "GER", "SWE")).toBe("sea");
    newFleet(s, "POL", "Flota", "S1", "x", [{ id: "p1", type: "battleship", name: "Pancernik", strength: 100, org: 40 }]);
    computeSeaControl(s);
    expect(blockaded(s, "GER")).toBe(true);
    expect(seaRoute(s, "GER", "SWE")).toBe(null);
    // Landvägen till Sverige går genom polska x – stängd.
    expect(tradeRoute(s, "GER", "SWE")).toBe(null);
    s.provinces.x!.controller = "GER";
    expect(tradeRoute(s, "GER", "SWE")).toBe("land");
    // En starkare tysk flotta i zonen bryter blockaden.
    s.provinces.x!.controller = "POL";
    newFleet(s, "GER", "Flotte", "S1", "a", [
      { id: "g1", type: "battleship", name: "Schlachtschiff 1", strength: 100, org: 40 },
      { id: "g2", type: "battleship", name: "Schlachtschiff 2", strength: 100, org: 40 },
    ]);
    computeSeaControl(s);
    expect(tradeRoute(s, "GER", "SWE")).toBe("sea");
  });

  it("kontraband: den starkare flottan stoppar handeln över havet, lika för båda sidor, men inte i den neutrales kustvatten", () => {
    const s = seaTradeState();
    // S1 vid Tyskland – S2 – S3 vid Sverige; polska flottan ligger i x vid S2.
    const z = s.seaZones!.S1!;
    s.seaZones = {
      S1: { ...z, neighbors: ["S2"], coasts: ["a"] },
      S2: { ...z, id: "S2", neighbors: ["S1", "S3"], coasts: ["x"] },
      S3: { ...z, id: "S3", neighbors: ["S2"], coasts: ["n"] },
    };
    s.provinces.a!.seaZones = ["S1"];
    s.provinces.n!.seaZones = ["S3"];
    s.provinces.x!.seaZones = ["S2"];
    s.provinces.x!.coastal = true;
    s.provinces.x!.navalBase = 5;
    s.provinces.a!.navalBase = 5;
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    const pol = newFleet(s, "POL", "Flota", "x", "x", [{ id: "p1", type: "battleship", name: "Pancernik", strength: 100, org: 40 }]);
    s.navalReach = undefined;
    computeSeaControl(s);
    // Zonerna är inte stängda (halv kraft i hamn), men lasten visiteras.
    expect(zoneClosed(s, "S2", "GER")).toBe(false);
    expect(seaRoute(s, "SWE", "GER", false)).toEqual(["S3", "S2", "S1"]);
    expect(seaRoute(s, "SWE", "GER")).toBe(null);
    expect(seaRoute(s, "SWE", "POL")).not.toBe(null);
    expect(deliveryBlocker(s, "SWE", "GER", "ore")).toMatch(/Contraband/);
    // En starkare tysk flotta vänder på det.
    newFleet(s, "GER", "Flotte", "a", "a", [1, 2, 3].map((i) => ({ id: `g${i}`, type: "battleship", name: `S${i}`, strength: 100, org: 40 })));
    s.navalReach = undefined;
    computeSeaControl(s);
    expect(seaRoute(s, "SWE", "GER")).not.toBe(null);
    expect(seaRoute(s, "SWE", "POL")).toBe(null);
    void pol;
  });

  it("en stormakt godtar ingen fred från en slagen stormakt, även när en bundsförvant håller dess land", () => {
    const s = makeState();
    s.wars = [["GER", "POL"], ["GER", "SWE"]];
    s.warStart = {};
    s.tick = 24 * 400;
    for (const t of ["GER", "SWE"]) economyOf(s, t).icBase = 100;
    s.nations.GER!.capital = "a";
    // Polen har tagit nästan allt; Sverige håller inget tyskt.
    for (const p of Object.values(s.provinces)) if (p.owner === "GER") p.controller = "POL";
    expect(warScore(s, "SWE", "GER")).toBeLessThanOrEqual(0);
    expect(aiAcceptsPeace(s, { from: "GER", to: "SWE", demands: [], concessions: [] })).toBe(false);
    s.eventChoices = { "unconditional_surrender:SWE": "open_door" };
    expect(aiAcceptsPeace(s, { from: "GER", to: "SWE", demands: [], concessions: [] })).toBe(true);
  });

  it("fredsvillkor: Tyskland sluter aldrig separatfred, och den som måste slås ut först när orterna och landet är förlorade", () => {
    const s = makeState();
    s.wars = [["GER", "SWE"], ["GER", "POL"]];
    s.warStart = {};
    s.tick = 24 * 400;
    economyOf(s, "SWE").icBase = 100;
    economyOf(s, "POL").icBase = 5;
    s.nations.GER!.peaceRule = { surrenderOnly: true };
    const white = { from: "SWE", to: "GER", demands: [], concessions: [] };
    expect(validatePeace(s, white)).toMatch(/no separate peace/);
    expect(validatePeace(s, { ...white, from: "GER", to: "SWE" })).toMatch(/no separate peace/);
    // En mindre motståndare får lämna kriget, men Tyskland avstår inget.
    expect(peaceRuleBlocker(s, { from: "POL", to: "GER", demands: [], concessions: [] })).toBe(null);
    const own = Object.values(s.provinces).filter((p) => p.owner === "GER").map((p) => p.id);
    expect(peaceRuleBlocker(s, { from: "POL", to: "GER", demands: [own[0]!], concessions: [] })).toMatch(/no separate peace/);
    for (const id of own) s.provinces[id]!.controller = "SWE";
    expect(willingToConcede(s, "GER")).toBe(false);
    for (const id of own) s.provinces[id]!.controller = "GER";
    // Sverige måste slås ut: orten och två tredjedelar av landet.
    const theirs = Object.values(s.provinces).filter((p) => p.owner === "SWE").map((p) => p.id);
    s.nations.SWE!.peaceRule = { knockedOut: { provinces: [theirs[0]!], share: 0.67, west: 180 } };
    expect(willingToConcede(s, "SWE")).toBe(false);
    for (const id of theirs) s.provinces[id]!.controller = "GER";
    expect(willingToConcede(s, "SWE")).toBe(true);
    expect(peaceRuleBlocker(s, { from: "SWE", to: "GER", demands: [], concessions: theirs })).toBe(null);
  });

  it("sund: ägarens fiender kommer inte igenom, en neutral ägare stänger för örlogsfartyg men inte för handel, ubåtar smyger förbi Gibraltar", () => {
    const s = makeState();
    const danish = CANALS.find((c) => c.name === "Danish Straits")!, gib = CANALS.find((c) => c.name === "Strait of Gibraltar")!;
    s.provinces.kobenhavn = { ...s.provinces.n!, id: "kobenhavn", owner: "SWE", controller: "SWE" };
    s.provinces.cadiz = { ...s.provinces.n!, id: "cadiz", owner: "SWE", controller: "SWE" };
    s.nations.ENG = { ...s.nations.POL!, tag: "ENG" };
    expect(straitClosed(s, danish.a, danish.b, "GER")).toBe(false);
    s.wars = [["ENG", "GER"]];
    expect(straitClosed(s, danish.a, danish.b, "GER")).toBe(true);
    expect(straitClosed(s, danish.a, danish.b, "GER", "merchant")).toBe(false);
    expect(straitClosed(s, danish.a, danish.b, "POL")).toBe(false);
    s.provinces.kobenhavn!.controller = "GER";
    expect(straitClosed(s, danish.b, danish.a, "GER")).toBe(false);
    expect(straitClosed(s, danish.b, danish.a, "ENG", "merchant")).toBe(true);
    // Gibraltar: brittisk fästning vid en neutral kust.
    expect(canalHolder(s, gib)).toBe("ENG");
    expect(canalOpen(s, "GER", gib)).toBe(false);
    expect(canalOpen(s, "GER", gib, "submarine")).toBe(true);
    expect(canalOpen(s, "ENG", gib)).toBe(true);
    s.provinces.cadiz!.controller = "GER";
    expect(canalOpen(s, "GER", gib)).toBe(true);
    expect(canalOpen(s, "ENG", gib)).toBe(false);
  });

  it("en flotta i hamn binder havet inom räckhåll; uppdraget i hamn gör det inte", () => {
    const s = seaTradeState();
    s.provinces.x!.navalBase = 5;
    s.provinces.x!.seaZones = ["S1"];
    s.seaZones!.S1!.coasts.push("x");
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    const f = newFleet(s, "POL", "Flota", "x", "x", [{ id: "p1", type: "battleship", name: "Pancernik", strength: 100, org: 40 }]);
    computeSeaControl(s);
    expect(s.seaControl!.S1!.power!.POL).toBeCloseTo(9.5, 5); // (18 + 20) / 2 × hälften
    f.ships.push({ id: "p2", type: "battleship", name: "Pancernik 2", strength: 100, org: 40 });
    computeSeaControl(s);
    expect(zoneClosed(s, "S1", "GER")).toBe(true);
    f.mission = "port";
    computeSeaControl(s);
    expect(zoneClosed(s, "S1", "GER")).toBe(false);
  });

  it("ubåtar på räd sänker en del av lasten; eskort minskar förlusterna", () => {
    const s = seaTradeState();
    s.humanNations = ["GER"];
    economyOf(s, "GER").stock = { coal: 5000, ore: 0, oil: 0, rare: 0 };
    expect(applyOrder(s, "GER", { type: "proposeTrade", partner: "SWE", resource: "ore", amount: 20, buy: true }).ok).toBe(true);
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    const subs = newFleet(s, "POL", "Okręty podwodne", "S1", "x", [
      { id: "u1", type: "submarine", name: "Orzeł", strength: 100, org: 30 },
      { id: "u2", type: "submarine", name: "Sęp", strength: 100, org: 30 },
    ]);
    subs.mission = "raid";
    computeSeaControl(s);
    const route = seaRoute(s, "SWE", "GER")!;
    expect(routeLoss(s, route, "GER")).toBeCloseTo(16 * RAID_LOSS, 5);
    const esc = newFleet(s, "GER", "Geleit", "S1", "a", [{ id: "d1", type: "destroyer", name: "Zerstörer", strength: 100, org: 30 }]);
    esc.mission = "escort";
    computeSeaControl(s);
    expect(routeLoss(s, route, "GER")).toBeCloseTo((16 - 7.5) * RAID_LOSS, 5);
    // Ubåtarna (konvojanfall) stör inte flottorna i strid här; lasten levereras minus förlusten.
    s.fleets![esc.id]!.mission = "patrol";
    s.fleets![subs.id]!.location = "x"; // ubåtarna i hamn: inga förluster
    run(s, 24);
    const t = s.trades!.find((x) => x.importer === "GER")!;
    expect(t.route).toBe("sea");
    expect(t.lost ?? 0).toBe(0);
  });
});

describe("AI", () => {
  it("tar en tom fientlig provins", () => {
    const s = makeState();
    s.humanNations = ["GER"];
    addUnit(s, "p1", "POL", "x");
    addUnit(s, "p2", "POL", "x");
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    run(s, 24 * 3);
    // b är tysk och tom – polackerna går in och tar den.
    expect(s.provinces.b!.controller).toBe("POL");
  });

  it("historisk återhållsamhet: inga anfall mot fienden förrän den tar eget land eller ett event häver den", () => {
    const s = makeState();
    s.humanNations = ["GER"];
    s.settings.historicalAI = true;
    s.aiHold = [{ nation: "POL", against: "GER" }];
    addUnit(s, "p1", "POL", "x");
    addUnit(s, "p2", "POL", "x");
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    run(s, 24 * 3);
    expect(s.provinces.b!.controller).toBe("GER"); // b är tom men polackerna håller sig
    // Tyskland tar polskt land (det tomma y) → återhållsamheten släpper (den är inte "firm").
    delete s.units.p1;
    delete s.units.p2;
    s.provinces.y!.neighbors.push("c");
    s.provinces.c!.neighbors.push("y");
    addUnit(s, "g1", "GER", "c");
    applyOrder(s, "GER", { type: "move", unitId: "g1", target: "y" });
    run(s, 24 * 2);
    expect(s.provinces.y!.controller).toBe("GER");
    expect(s.aiHold).toEqual([]);
  });

  it("anfaller inte en starkare försvarare", () => {
    const s = makeState();
    s.humanNations = ["GER"];
    for (const id of ["g1", "g2", "g3"]) addUnit(s, id, "GER", "b");
    addUnit(s, "p1", "POL", "x");
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    run(s, 24);
    expect(s.units.p1!.path).toEqual([]);
    expect(s.battles).toEqual({});
  });

  it("flyttar reserver till hotad front", () => {
    const s = makeState();
    s.humanNations = ["POL"];
    addUnit(s, "g1", "GER", "a"); // i baklandet
    addUnit(s, "p1", "POL", "x"); // hotar b
    addUnit(s, "p2", "POL", "x");
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    run(s, 12);
    expect(s.units.g1!.path.at(-1) ?? s.units.g1!.location).toBe("b");
  });

  it("styr inte mänskliga spelares enheter", () => {
    const s = makeState();
    addUnit(s, "g1", "GER", "a");
    addUnit(s, "p1", "POL", "x");
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    run(s, 48);
    expect(s.units.g1!.location).toBe("a");
    expect(s.units.p1!.location).toBe("x");
  });
});

describe("historisk AI", () => {
  it("väljer alltid det historiska alternativet när inställningen är på", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const s = makeState();
      s.rngState = seed;
      s.humanNations = [];
      s.settings.historicalAI = true;
      s.events = [{
        id: "e", title: "", description: "", fire_for: ["SWE"], trigger: { flag: "go" }, mean_time_to_happen_days: 0,
        options: [
          { id: "ahistorical", text: "", ai_weight: 1000, historical: false, effects: [] },
          { id: "historical", text: "", ai_weight: 1, historical: true, effects: [{ set_flag: "chosen_historical" }] },
        ],
      }];
      s.flags.go = true;
      run(s, 24);
      expect(s.flags.chosen_historical).toBe(true);
    }
  });
});

describe("terräng och floder", () => {
  it("anfall över flod är svagare än utan flod", () => {
    const go = (river: boolean) => {
      const s = makeState();
      if (river) {
        s.provinces.b!.rivers = ["x"];
        s.provinces.x!.rivers = ["b"];
      }
      for (const id of ["g1", "g2"]) addUnit(s, id, "GER", "b");
      addUnit(s, "p1", "POL", "x");
      applyOrder(s, "GER", { type: "declareWar", target: "POL" });
      for (const id of ["g1", "g2"]) applyOrder(s, "GER", { type: "move", unitId: id, target: "x" });
      run(s, 10);
      return s.units.p1!.org;
    };
    // Försvararen har mer organisation kvar när anfallet går över en flod.
    expect(go(true)).toBeGreaterThan(go(false));
  });

  it("försvar i berg är starkare än på slätt", () => {
    const go = (terrain: "plains" | "mountain") => {
      const s = makeState();
      s.provinces.x!.terrain = terrain;
      addUnit(s, "g1", "GER", "b");
      addUnit(s, "p1", "POL", "x");
      applyOrder(s, "GER", { type: "declareWar", target: "POL" });
      applyOrder(s, "GER", { type: "move", unitId: "g1", target: "x" });
      run(s, 10);
      return s.units.g1!.org;
    };
    expect(go("mountain")).toBeLessThan(go("plains"));
  });
});

describe("försörjning", () => {
  it("hemland har full försörjning, ockuperat land sjunker med avståndet", () => {
    const s = makeState();
    s.nations.GER!.capital = "a";
    addUnit(s, "g1", "GER", "b");
    s.provinces.x!.controller = "GER";
    s.provinces.y!.controller = "GER";
    run(s, 1);
    expect(s.supply.GER!.a).toBe(1);
    expect(s.supply.GER!.x).toBe(1); // ett steg från hemlandet
    expect(s.supply.GER!.y).toBe(1); // två steg – fortfarande full försörjning
    // Med en lång kedja av ockuperade provinser sjunker nivån.
    const chain = ["c1", "c2", "c3", "c4", "c5", "c6"];
    let prev = "y";
    chain.forEach((id, i) => {
      s.provinces[id] = { id, name: id, owner: "POL", controller: "GER", terrain: "plains", infra: 1, neighbors: [prev], x: 200 + i * 80, y: 80 };
      s.provinces[prev]!.neighbors.push(id);
      prev = id;
    });
    run(s, 1);
    expect(s.supply.GER!.c1).toBe(0.85);
    expect(s.supply.GER!.c4).toBe(0.4);
    expect(s.supply.GER!.c6).toBe(0.3);
  });

  it("inringad enhet utan försörjning nöts ned och fylls inte på", () => {
    const s = makeState();
    s.nations.POL!.capital = "y";
    s.provinces.x!.victoryPoints = 3; // x väger mer än huvudstaden, så Polen kapitulerar inte
    addUnit(s, "p1", "POL", "x");
    // x är polsk men avskuren: y (huvudstaden) är tyskockuperad.
    s.provinces.y!.controller = "GER";
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    run(s, 48);
    expect(s.nations.POL!.capital).toBe("x"); // regeringen har flyttat
    expect(s.supply.POL!.x).toBe(1); // och försörjningen utgår därifrån
    // Gör x till ockuperat polskt land långt bort: ingen väg till eget land alls.
    const t = makeState();
    addUnit(t, "g1", "GER", "y");
    t.provinces.y!.controller = "GER"; // tysk enhet i ockuperad provins …
    t.provinces.x!.controller = "POL"; // … avskuren från Tyskland av polsk mark
    t.provinces.b!.controller = "POL";
    applyOrder(t, "GER", { type: "declareWar", target: "POL" });
    run(t, 48);
    const early = t.units.g1!.strength;
    expect(early).toBeGreaterThan(98); // de medförda förråden räcker de första dygnen
    run(t, 24 * 10);
    expect(t.supply.GER!.y).toBe(0);
    expect(t.units.g1!.strength).toBeLessThan(early - 8);
    expect(t.units.g1!.org).toBeLessThan(60);
  });

  it("enhet utan försörjning slåss sämre", () => {
    const go = (cutOff: boolean) => {
      const s = makeState();
      for (const id of ["g1", "g2"]) addUnit(s, id, "GER", "b");
      addUnit(s, "p1", "POL", "x");
      if (cutOff) {
        // Tyskarna i b är avskurna: a och c är polska.
        s.provinces.a!.controller = "POL";
        s.provinces.c!.controller = "POL";
        s.provinces.b!.owner = "POL";
      }
      applyOrder(s, "GER", { type: "declareWar", target: "POL" });
      for (const id of ["g1", "g2"]) applyOrder(s, "GER", { type: "move", unitId: id, target: "x" });
      run(s, 6);
      return s.units.p1!.org;
    };
    expect(go(true)).toBeGreaterThan(go(false));
  });
});

describe("försörjning över havet", () => {
  it("avskilt eget kustområde försörjs över havet, inlandsområde inte", () => {
    const s = makeState();
    s.nations.GER!.capital = "a";
    // y blir en tysk exklav (ägd och kontrollerad), avskild av polska x.
    s.provinces.y!.owner = "GER";
    s.provinces.y!.controller = "GER";
    addUnit(s, "g1", "GER", "y");
    run(s, 1);
    expect(s.supply.GER!.y).toBe(0); // inland
    s.provinces.y!.coastal = true;
    run(s, 1);
    expect(s.supply.GER!.y).toBe(0.85); // kust → sjöförsörjning
  });
});

describe("försörjning över havet för ockuperat land", () => {
  it("ockuperad kustprovins eller flodhamn som inte nås över land får hamnförsörjning", () => {
    const s = makeState();
    s.nations.GER!.capital = "a";
    s.provinces.a!.coastal = true; // Tyskland har kust
    // y är polsk men tyskockuperad, avskild från Tyskland av polska x.
    s.provinces.y!.controller = "GER";
    addUnit(s, "g1", "GER", "y");
    run(s, 1);
    expect(s.supply.GER!.y).toBe(0);
    s.provinces.y!.port = true;
    run(s, 1);
    expect(s.supply.GER!.y).toBe(0.7);
  });
});

describe("kvalitet och insättning", () => {
  it("truppkvalitet skalar stridskraften", () => {
    const s = makeState();
    const g = addUnit(s, "g1", "GER", "a");
    const before = power(s, g, "attack");
    s.nations.GER!.quality = 0.5;
    expect(power(s, g, "attack")).toBeCloseTo(before * 0.5);
  });

  it("nya enheter sätts in närmast fronten när huvudstaden inte når den över land", () => {
    const s = makeState();
    // Tysk ö "i" med huvudstaden; a–c på fastlandet gränsar till Polen.
    s.provinces.i = { id: "i", name: "i", owner: "GER", controller: "GER", terrain: "plains", infra: 1, neighbors: [], x: 0, y: 200, coastal: true };
    s.provinces.a!.coastal = true;
    s.nations.GER!.capital = "i";
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    run(s, 1);
    expect(deployLocation(s, "GER")).toBe("b"); // gränsar till polska x
    s.nations.GER!.capital = "a";
    expect(deployLocation(s, "GER")).toBe("a"); // huvudstaden når fronten
  });
});

describe("robusthet", () => {
  it("enhet som förintas i en strid kraschar inte en annan strid samma timme", () => {
    const s = makeState();
    // p1 i x försvarar sig mot g1–g3 från b och anfaller samtidigt y (tyskockuperad med g4).
    for (const id of ["g1", "g2", "g3"]) addUnit(s, id, "GER", "b");
    s.provinces.y!.controller = "GER";
    addUnit(s, "g4", "GER", "y");
    const p1 = addUnit(s, "p1", "POL", "x");
    p1.strength = 0.6; // förintas direkt
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    for (const id of ["g1", "g2", "g3"]) applyOrder(s, "GER", { type: "move", unitId: id, target: "x" });
    p1.path = ["y"];
    expect(() => run(s, 5)).not.toThrow();
    expect(s.units.p1).toBeUndefined();
  });
});

describe("fraktioner och neutralitet", () => {
  /** POL och SWE i "Allies" (SWE leder); GER utanför. */
  function allies(s: GameState, leader = "SWE") {
    s.factions = [{ id: "allies", name: "Allies", leader, members: ["POL", "SWE"], color: "#3355aa" }];
    s.neutrality = { GER: 10, POL: 40, SWE: 40 };
  }

  it("hög neutralitet hindrar krigsförklaring; en krigsorsak tillåter den", () => {
    const s = makeState();
    s.neutrality = { GER: 70, POL: 40, SWE: 80 };
    const r = applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    expect(r.ok).toBe(false);
    s.casusBelli = [["GER", "POL"]];
    expect(applyOrder(s, "GER", { type: "declareWar", target: "POL" }).ok).toBe(true);
    // Krigsorsaken förbrukas; omvärlden blir mindre neutral, grannen mest.
    expect(s.casusBelli).toEqual([]);
    expect(s.neutrality.SWE).toBe(77);
  });

  it("anfall på en medlem kallar in fraktionen: AI svarar ja, en människa får frågan", () => {
    const s = makeState();
    allies(s);
    s.humanNations = ["GER", "POL"]; // SWE är AI
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    expect(atWar(s, "GER", "SWE")).toBe(true);

    const t = makeState();
    allies(t);
    applyOrder(t, "GER", { type: "declareWar", target: "POL" });
    expect(atWar(t, "GER", "SWE")).toBe(false);
    const req = t.diploRequests![0]!;
    expect(req).toMatchObject({ kind: "call", to: "SWE", enemy: "GER", defensive: true });
    expect(applyOrder(t, "POL", { type: "respondDiplo", requestId: req.id, accept: true }).ok).toBe(false);
    expect(applyOrder(t, "SWE", { type: "respondDiplo", requestId: req.id, accept: true }).ok).toBe(true);
    expect(atWar(t, "GER", "SWE")).toBe(true);
  });

  it("medlemmar har passage och försörjning hos varandra", () => {
    const s = makeState();
    allies(s);
    s.nations.SWE!.capital = "n";
    const u = addUnit(s, "s1", "SWE", "n");
    expect(findPath(s, u, "y")).toEqual(["x", "y"]);
    run(s, 1);
    expect(s.supply.SWE!.x).toBeGreaterThan(0);
  });

  it("befriat land hos en allierad återgår till ägaren", () => {
    const s = makeState();
    allies(s);
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    applyOrder(s, "SWE", { type: "respondDiplo", requestId: s.diploRequests![0]!.id, accept: true });
    s.provinces.x!.controller = "GER";
    addUnit(s, "s1", "SWE", "n");
    applyOrder(s, "SWE", { type: "move", unitId: "s1", target: "x" });
    run(s, 48);
    expect(s.provinces.x!.controller).toBe("POL");
  });

  it("separatfred: medlemmen lämnar fraktionen; ledaren kan sluta fred för alla", () => {
    const s = makeState();
    allies(s);
    s.humanNations = ["GER"];
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    expect(atWar(s, "GER", "SWE")).toBe(true);
    s.provinces.x!.controller = "GER";
    s.tick += 40 * 24; // kriget är inte längre "ungt"
    // GER föreslår vitfred med POL; POL (AI) ligger efter och godtar.
    applyOrder(s, "GER", { type: "proposePeace", target: "POL", demands: [], concessions: [] });
    expect(atWar(s, "GER", "POL")).toBe(false);
    expect(s.factions![0]!.members).toEqual(["SWE"]);

    const t = makeState();
    allies(t);
    t.humanNations = ["SWE"];
    applyOrder(t, "GER", { type: "declareWar", target: "POL" });
    applyOrder(t, "SWE", { type: "respondDiplo", requestId: t.diploRequests![0]!.id, accept: true });
    t.tick += 40 * 24;
    const r = applyOrder(t, "SWE", { type: "proposePeace", target: "GER", demands: [], concessions: [], forFaction: true });
    expect(r.ok).toBe(true);
    expect(t.wars).toEqual([]);
    expect(t.factions![0]!.members).toEqual(["POL", "SWE"]);
    expect(applyOrder(t, "POL", { type: "proposePeace", target: "GER", demands: [], concessions: [], forFaction: true }).ok).toBe(false);
  });

  it("att gå med kräver låg neutralitet; en AI-ledare godtar", () => {
    const s = makeState();
    s.factions = [{ id: "axis", name: "Axis", leader: "GER", members: ["GER"], color: "#555555" }];
    s.neutrality = { GER: 10, POL: 40, SWE: 80 };
    s.lean = { POL: "axis" }; // ledaren tar bara emot den som lutar åt fraktionen
    s.humanNations = ["SWE", "POL"];
    expect(applyOrder(s, "SWE", { type: "joinFaction", faction: "axis" }).ok).toBe(false);
    expect(applyOrder(s, "POL", { type: "joinFaction", faction: "axis" }).ok).toBe(true);
    expect(s.factions[0]!.members).toEqual(["GER", "POL"]);
    expect(applyOrder(s, "POL", { type: "leaveFaction" }).ok).toBe(true);
    expect(s.factions[0]!.members).toEqual(["GER"]);
  });
});

describe("passage, pakter och garantier", () => {
  it("passage begärs och dras tillbaka; gästens trupper går hem", () => {
    const s = makeState();
    s.factions = [{ id: "axis", name: "Axis", leader: "GER", members: ["GER"], color: "#555555" }];
    s.neutrality = { GER: 10, POL: 40, SWE: 80 };
    s.lean = { POL: "axis" };
    s.humanNations = ["GER"];
    expect(applyOrder(s, "GER", { type: "requestAccess", target: "POL" }).ok).toBe(true);
    expect(s.access).toEqual([["GER", "POL"]]);
    // SWE lutar inte åt Axis och säger nej.
    applyOrder(s, "GER", { type: "requestAccess", target: "SWE" });
    expect(s.access).toEqual([["GER", "POL"]]);
    const u = addUnit(s, "g1", "GER", "x");
    expect(applyOrder(s, "POL", { type: "revokeAccess", guest: "GER" }).ok).toBe(true);
    expect(s.access).toEqual([]);
    expect(s.provinces[u.location]!.owner).toBe("GER");
  });

  it("en pakt hindrar krig; uppsägningen tar 30 dagar", () => {
    const s = makeState();
    s.neutrality = { GER: 10, POL: 40, SWE: 80 };
    s.pacts = [{ a: "GER", b: "POL" }];
    expect(applyOrder(s, "GER", { type: "declareWar", target: "POL" }).ok).toBe(false);
    expect(applyOrder(s, "GER", { type: "cancelPact", target: "POL" }).ok).toBe(true);
    expect(s.neutrality.SWE).toBe(77); // grannen till Polen blir mindre neutral
    run(s, 29 * 24);
    expect(applyOrder(s, "GER", { type: "declareWar", target: "POL" }).ok).toBe(false);
    run(s, 24);
    expect(s.pacts).toEqual([]);
    expect(applyOrder(s, "GER", { type: "declareWar", target: "POL" }).ok).toBe(true);
  });

  it("garantimakten kallas in när den garanterade anfalls, och garantin upphör om den går med i en fraktion", () => {
    const s = makeState();
    s.neutrality = { GER: 10, POL: 40, SWE: 50 };
    s.humanNations = ["GER", "POL"];
    expect(applyOrder(s, "SWE", { type: "guarantee", target: "POL" }).ok).toBe(true);
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    expect(atWar(s, "GER", "SWE")).toBe(true);

    const t = makeState();
    t.neutrality = { GER: 10, POL: 40, SWE: 50 };
    t.guarantees = [["SWE", "POL"]];
    t.factions = [{ id: "axis", name: "Axis", leader: "GER", members: ["GER", "POL"], color: "#555555" }];
    run(t, 1);
    expect(t.guarantees).toEqual([]);
  });
});

describe("passage i krig", () => {
  it("en AI-värd släpper inte in en krigförande gäst förrän den själv är nära kriget", () => {
    const s = makeState();
    s.factions = [{ id: "axis", name: "Axis", leader: "GER", members: ["GER"], color: "#555555" }];
    s.neutrality = { GER: 10, POL: 40, SWE: 80 };
    s.lean = { POL: "axis" };
    s.humanNations = ["GER"];
    s.wars = [["GER", "SWE"]];
    applyOrder(s, "GER", { type: "requestAccess", target: "POL" });
    expect(s.access ?? []).toEqual([]);
    s.neutrality.POL = 25;
    applyOrder(s, "GER", { type: "requestAccess", target: "POL" });
    expect(s.access).toEqual([["GER", "POL"]]);
  });
});

describe("AI i fraktionskrig", () => {
  it("en AI utan egen front skickar trupper till den allierades hotade front", () => {
    const s = makeState();
    s.factions = [{ id: "allies", name: "Allies", leader: "POL", members: ["POL", "SWE"], color: "#3355aa" }];
    s.nations.SWE!.capital = "n";
    s.nations.POL!.capital = "y";
    s.humanNations = ["GER", "POL"];
    s.wars = [["GER", "POL"], ["GER", "SWE"]];
    for (const id of ["g1", "g2"]) addUnit(s, id, "GER", "b");
    const sw = addUnit(s, "s1", "SWE", "n");
    run(s, 24);
    expect(sw.location).toBe("x");
  });
});

describe("segerpoäng", () => {
  it("provinsvärde: 1 för kärnland, 0,25 för kolonier, plus segerpoäng; huvudstad utan poäng räknas som 2", () => {
    const s = makeState();
    s.nations.POL!.capital = "y";
    expect(provinceValue(s, s.provinces.x!)).toBe(1);
    expect(provinceValue(s, s.provinces.y!)).toBe(3);
    s.provinces.y!.victoryPoints = 10;
    expect(provinceValue(s, s.provinces.y!)).toBe(11);
    s.provinces.x!.colonial = true;
    expect(provinceValue(s, s.provinces.x!)).toBe(0.25);
  });

  it("krigspoängen styrs av segerpoängen: en storstad väger mer än många provinser", () => {
    const s = makeState();
    s.nations.POL!.capital = "y";
    s.provinces.y!.victoryPoints = 18; // POL: x 1 + y 19 = 20
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    s.provinces.x!.controller = "GER";
    expect(warScore(s, "GER", "POL")).toBe(5);
    s.provinces.x!.controller = "POL";
    s.provinces.y!.controller = "GER";
    expect(warScore(s, "GER", "POL")).toBe(95);
  });

  it("kapitulation räknas på värde: förlorad huvudstad och under 35 %", () => {
    const s = makeState();
    s.nations.POL!.capital = "y";
    s.provinces.n!.owner = s.provinces.n!.controller = "POL";
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    // Huvudstaden y (3) faller; x (1) och n (1) kvar = 40 % → ingen kapitulation.
    s.provinces.y!.controller = "GER";
    expect(capitulationStatus(s, "POL").share).toBeCloseTo(0.4);
    run(s, 25); // kapitulation prövas en gång per dag
    expect(s.capitulated).toEqual([]);
    // Med segerpoäng i y blir det polska kvarvarande landet för litet.
    s.provinces.y!.victoryPoints = 5; // y 5, x 1, n 1 → 2/7 = 29 %
    run(s, 25); // kapitulation prövas en gång per dag
    expect(s.capitulated).toEqual(["POL"]);
  });

  it("sammanbrott: under 15 % kapitulerar man även med huvudstaden kvar", () => {
    const s = makeState();
    s.nations.POL!.capital = "y";
    s.provinces.x!.victoryPoints = 30;
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    s.provinces.x!.controller = "GER"; // y (3) av 34 = 9 %
    expect(capitulationStatus(s, "POL").capitalLost).toBe(false);
    run(s, 25); // kapitulation prövas en gång per dag
    expect(s.capitulated).toEqual(["POL"]);
  });
});

describe("kapitulation och kolonier", () => {
  function setup(colonyVp: number) {
    const s = makeState();
    s.humanNations = ["GER", "POL", "SWE"];
    s.provinces.k = { ...s.provinces.y!, id: "k", name: "k", owner: "POL", controller: "POL", neighbors: [], colonial: true, victoryPoints: colonyVp };
    s.factions = [{ id: "allies", name: "Allies", leader: "SWE", members: ["SWE", "POL"], color: "#3366aa" }];
    s.wars = [["GER", "POL"], ["GER", "SWE"]];
    s.nations.POL!.capital = "y";
    s.provinces.x!.controller = "GER";
    s.provinces.x!.victoryPoints = 6; // kolonin är under 35 % av landet: kapitulationsläge
    s.provinces.y!.controller = "GER";
    return s;
  }
  it("med ett imperium utom räckhåll blir det vapenstillestånd: fred, ockupanten behåller hemlandet", () => {
    const s = setup(3);
    run(s, 24);
    expect(s.capitulated).not.toContain("POL");
    expect(atWar(s, "GER", "POL")).toBe(false);
    expect(s.provinces.y!.owner).toBe("GER");
    expect(s.provinces.k!.owner).toBe("POL");
    expect(s.nations.POL!.capital).toBe("k");
    expect(s.factions![0]!.members).toEqual(["SWE"]);
    expect(s.eventChoices?.["armistice_government:POL"]).toBe("armistice");
    expect(s.eventChoices?.["armistice_government:POL"]).toBe("armistice");
  });
  it("partition: hemlandet delas vid demarkationslinjen, kolonierna och en liten armé blir kvar, fred", () => {
    const s = setup(1);
    s.provinces.y!.controller = "POL";
    s.provinces.k!.controller = "GER";
    for (let i = 0; i < 4; i++) addUnit(s, `py${i}`, "POL", "y");
    applyEffectsForTest(s, [{ partition: { nation: "POL", by: "GER", keep: ["x"], army: 2 } }]);
    expect(atWar(s, "GER", "POL")).toBe(false);
    expect([s.provinces.x!.owner, s.provinces.x!.controller]).toEqual(["POL", "POL"]);
    expect([s.provinces.y!.owner, s.provinces.y!.controller]).toEqual(["GER", "GER"]);
    expect(s.provinces.k!.controller).toBe("POL");
    expect(s.nations.POL!.capital).toBe("x");
    const left = Object.values(s.units).filter((u) => u.owner === "POL");
    expect(left.length).toBe(2);
    expect(left.every((u) => u.location !== "y")).toBe(true);
    expect(s.factions![0]!.members).toEqual(["SWE"]);
  });
  it("total ockupation: hemlandet besätts, förbanden där försvinner och kriget går vidare från kolonin", () => {
    const s = setup(1);
    s.provinces.x!.controller = "POL";
    s.provinces.y!.controller = "POL";
    addUnit(s, "py", "POL", "y");
    applyEffectsForTest(s, [{ occupy_homeland: { nation: "POL", by: "GER" } }]);
    expect(atWar(s, "GER", "POL")).toBe(true);
    expect(s.provinces.x!.controller).toBe("GER");
    expect(s.provinces.x!.owner).toBe("POL");
    expect(s.units.py).toBeUndefined();
    expect(s.nations.POL!.capital).toBe("k");
  });
  it("utan imperium kapitulerar nationen som förut", () => {
    const s = setup(0);
    run(s, 24);
    expect(s.capitulated).toContain("POL");
    expect(s.provinces.k!.owner).toBe("GER");
  });
});

describe("AI ställer krav", () => {
  it("utan historisk AI kräver AI:n sina anspråk när målet skulle säga ja; med historisk AI aldrig", () => {
    const setup = () => {
      const s = makeState();
      s.humanNations = ["SWE"];
      s.provinces.y!.claims = ["GER"];
      s.neutrality = { GER: 10, POL: 100, SWE: 80 };
      economyOf(s, "GER").ic = 300;
      economyOf(s, "POL").ic = 10;
      s.diploPoints = { GER: 100, POL: 0, SWE: 0 };
      s.tick = 7 * 24 + 9;
      return s;
    };
    // y är hälften av Polens land: Polen skulle säga nej, så AI:n frågar inte.
    const s = setup();
    runAIDiplomacy(s, []);
    expect(s.provinces.y!.owner).toBe("POL");
    expect(s.diploPoints!.GER).toBe(100);
    // y är en liten del av landet: Polen säger klart ja.
    const t = setup();
    t.provinces.x!.victoryPoints = 10;
    runAIDiplomacy(t, []);
    expect(t.provinces.y!.owner).toBe("GER");
    const u = setup();
    u.provinces.x!.victoryPoints = 10;
    u.settings = { historicalAI: true };
    runAIDiplomacy(u, []);
    expect(u.provinces.y!.owner).toBe("POL");
  });
});

describe("AI föreslår fred", () => {
  function losing() {
    const s = makeState();
    s.provinces.n!.owner = "POL";
    s.provinces.x!.victoryPoints = 6; // POL har kvar 3 av 11: nära kapitulation
    s.nations.POL!.capital = "y";
    s.nations.GER!.capital = "a";
    s.humanNations = [];
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    s.provinces.x!.controller = "GER";
    s.provinces.n!.controller = "GER";
    return s;
  }

  it("den som förlorar sluter fred nära kapitulation efter 30 dagar och avträder det fienden håller", () => {
    const s = losing();
    run(s, 25 * 24);
    expect(atWar(s, "GER", "POL")).toBe(true); // för tidigt
    run(s, 20 * 24);
    expect(atWar(s, "GER", "POL")).toBe(false);
    expect(s.provinces.x!.owner).toBe("GER");
    expect(s.provinces.n!.owner).toBe("GER");
    expect(s.provinces.y!.owner).toBe("POL");
    // En regering som flyttat från huvudstaden (i fiendens hand) sluter ingen fred.
    const t = losing();
    t.nations.POL!.homeCapital = "x";
    t.provinces.y!.victoryPoints = 4.5; // över kapitulationsgränsen, som gäller den gamla huvudstaden
    run(t, 45 * 24);
    expect(atWar(t, "GER", "POL")).toBe(true);
  });

  it("segraren kräver efter 60 dagar det den håller; utan historisk AI efter läget", () => {
    // Polen spelas av en människa: förslaget hamnar i kön.
    const s = losing();
    s.humanNations = ["POL"];
    s.settings = { historicalAI: true };
    run(s, 50 * 24);
    expect(s.peaceOffers).toEqual([]);
    run(s, 21 * 24);
    expect(s.peaceOffers[0]?.from).toBe("GER");
    expect(s.peaceOffers[0]?.demands).toEqual(["n", "x"]);
    // Utan historisk AI: bara anspråken, och med huvudstaden i handen blir resten lydstat.
    const t = losing();
    t.humanNations = ["POL"];
    t.provinces.x!.claims = ["GER"];
    run(t, 71 * 24);
    expect(t.peaceOffers[0]?.demands).toEqual(["x"]);
    expect(t.peaceOffers[0]?.puppet).toBeUndefined();
    const u = losing();
    u.humanNations = ["POL"];
    u.provinces.x!.claims = ["GER"];
    u.provinces.y!.controller = "GER";
    u.provinces.z = { ...u.provinces.y!, id: "z", name: "z", controller: "POL", neighbors: [], victoryPoints: 20 }; // Polen står kvar
    u.provinces.x!.victoryPoints = 30; // men Tyskland leder stort
    run(u, 71 * 24);
    expect(u.capitulated).toEqual([]);
    expect(u.peaceOffers[0]?.demands).toEqual(["x"]);
    expect(u.peaceOffers[0]?.puppet).toBe(true);
  });

  it("separatfred med en fraktionsledare gäller hela fraktionen; varje medlem får det den håller", () => {
    const s = losing();
    s.provinces.n!.controller = "SWE"; // Sverige är med Tyskland och håller n
    s.factions = [{ id: "axis", name: "Axis", leader: "GER", members: ["GER", "SWE"], color: "#555555" }];
    applyOrder(s, "SWE", { type: "declareWar", target: "POL" });
    s.provinces.n!.controller = "SWE";
    run(s, 45 * 24);
    expect(atWar(s, "GER", "POL")).toBe(false);
    expect(atWar(s, "SWE", "POL")).toBe(false);
    expect(s.provinces.x!.owner).toBe("GER");
    expect(s.provinces.n!.owner).toBe("SWE");
  });
});

describe("forskning", () => {
  function withTechs(s: GameState) {
    for (const p of Object.values(s.provinces)) if (p.owner === "GER") p.industry = 15; // GER 45 IC
    s.nations.GER!.capital = "a";
    s.technologies = {
      rifles: { id: "rifles", name: "Rifles", area: "infantry", year: 1939, days: 10, requires: [], effects: [{ units: ["infantry"], attack: 50, org: 10 }] },
      mg: { id: "mg", name: "Machine Guns", area: "infantry", year: 1939, days: 10, requires: ["rifles"], effects: [{ units: "all", defense: 20 }] },
      future: { id: "future", name: "Future", area: "industry", year: 1941, days: 10, requires: [], effects: [{ industry: 10 }, { synthetic_oil: 2 }] },
    };
  }

  it("platser kostar IC, tekniken blir klar och gäller enheterna direkt", () => {
    const s = makeState();
    withTechs(s);
    const u = addUnit(s, "g1", "GER", "a");
    run(s, 1);
    const before = power(s, u, "attack");
    expect(applyOrder(s, "GER", { type: "queueResearch", tech: "mg" }).ok).toBe(false); // kräver rifles
    expect(applyOrder(s, "GER", { type: "queueResearch", tech: "rifles" }).ok).toBe(true);
    expect(applyOrder(s, "GER", { type: "queueResearch", tech: "mg" }).ok).toBe(true);
    run(s, 23);
    const r = s.research!.GER!;
    expect(r.active).toEqual(["rifles"]); // mg väntar på rifles
    expect(r.icSpent).toBe(2);
    // Platserna blir dyrare ju fler som används: 2 + 4 + … + 10.
    expect([1, 2, 3, 5].map(researchCost)).toEqual([2, 6, 12, 30]);
    run(s, 9 * 24);
    expect(r.done).toEqual(["rifles"]);
    // Anfall +50 %; max-organisation 70, så den nuvarande organisationen (60) räknas som 6/7.
    expect(power(s, u, "attack")).toBeCloseTo(before * 1.5 * (0.4 + 0.6 * (u.org / 70)), 3);
    expect(r.active).toEqual(["mg"]);
  });

  it("dyrare före sitt år; borttagen teknik behåller sina framsteg; engångseffekter", () => {
    const s = makeState();
    withTechs(s);
    applyOrder(s, "GER", { type: "queueResearch", tech: "future" });
    run(s, 24);
    const r = s.research!.GER!;
    // 1941 mot hösten 1939: drygt 1,3 år i förväg, ungefär 40 % längre tid.
    expect(r.progress.future).toBeGreaterThan(0.06);
    expect(r.progress.future).toBeLessThan(0.08);
    applyOrder(s, "GER", { type: "unqueueResearch", tech: "future" });
    expect(r.active).toEqual([]);
    expect(r.progress.future).toBeGreaterThan(0.06);
    applyOrder(s, "GER", { type: "queueResearch", tech: "future" });
    run(s, 14 * 24);
    expect(r.done).toEqual(["future"]);
    expect(economyOf(s, "GER").syntheticOil).toBe(2);
  });

  it("AI fyller sina platser", () => {
    const s = makeState();
    withTechs(s);
    s.humanNations = [];
    run(s, 24);
    expect(s.research!.GER!.active).toEqual(["rifles"]); // 45 IC: en plats för AI:n (1 + 45 ÷ 40 = 2 men mg kräver rifles, future för tidigt)
  });
});

describe("stridsmodell", () => {
  function withTypes(s: GameState) {
    s.unitTypes.armor = {
      id: "armor", name: "Armored Division", symbol: "armor", speed: 6, softAttack: 8, hardAttack: 8, defense: 4, toughness: 6,
      softness: 0.2, maxOrg: 60, morale: 1, cost: 900, buildDays: 50, requires: "tanks",
    };
    s.unitTypes.infantry!.brigades = ["artillery", "anti_tank"];
    s.brigadeTypes = {
      artillery: { id: "artillery", name: "Artillery Brigade", short: "A", softAttack: 2, cost: 150, buildDays: 20, manpower: 3, supplyUse: 0.1 },
      anti_tank: { id: "anti_tank", name: "Anti-Tank Brigade", short: "AT", hardAttack: 2, cost: 150, buildDays: 20, manpower: 3, supplyUse: 0.1 },
    };
    s.technologies = { tanks: { id: "tanks", name: "Medium Tanks", area: "armor", year: 1938, days: 10, requires: [], effects: [{ units: ["armor"], attack: 1 }] } };
  }
  const battle = (s: GameState, a: string[], d: string[]) => battleReport(s, { province: "x", attackers: a, defenders: d, startedTick: 0 });

  it("hård och mjuk attack: pansar tar lite skada av infanteri; pansarvärn hjälper", () => {
    const s = makeState();
    withTypes(s);
    s.wars = [["GER", "POL"]];
    addUnit(s, "g1", "GER", "b");
    addUnit(s, "t1", "GER", "b").type = "armor";
    addUnit(s, "p1", "POL", "x");
    const inf = battle(s, ["g1"], ["p1"]);
    const tank = battle(s, ["t1"], ["p1"]);
    // Infanteriet skjuter mjukt mot pansaret (mjukhet 20 %) och gör mindre skada.
    expect(tank.attackers.units[0]!.damage).toBeLessThan(inf.attackers.units[0]!.damage / 2);
    // Pansaret gör dubbelt så mycket skada mot infanteri.
    expect(tank.defenders.units[0]!.damage).toBeCloseTo(inf.defenders.units[0]!.damage * 2, 5);
    s.units.p1!.brigade = "anti_tank";
    const at = battle(s, ["t1"], ["p1"]);
    expect(at.attackers.units[0]!.damage).toBeCloseTo(tank.attackers.units[0]!.damage * 2, 5); // hård attack 1 → 3
  });

  it("stapling, kombinerade vapen och erfarenhet", () => {
    const s = makeState();
    withTypes(s);
    s.wars = [["GER", "POL"]];
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) ids.push(addUnit(s, `g${i}`, "GER", "b").id);
    addUnit(s, "p1", "POL", "x");
    const r = battle(s, ids, ["p1"]);
    expect(r.attackers.stacking).toBeCloseTo((8 + 0.75 + 0.75 ** 2) / 10, 5);
    expect(r.attackers.combinedArms).toBe(false);
    s.units.g0!.type = "armor";
    expect(battle(s, ids, ["p1"]).attackers.combinedArms).toBe(true);
    const fresh = battle(s, ["g1"], ["p1"]).attackers.units[0]!.fire;
    s.units.g1!.experience = 100;
    expect(battle(s, ["g1"], ["p1"]).attackers.units[0]!.fire).toBeCloseTo(fresh * (1 + EXPERIENCE_MAX_BONUS), 5);
  });

  it("nedgrävning byggs upp när enheten står still och försvinner när den går", () => {
    const s = makeState();
    const u = addUnit(s, "g1", "GER", "a");
    run(s, 5 * 24);
    expect(u.entrench).toBeCloseTo(0.5, 2);
    applyOrder(s, "GER", { type: "move", unitId: "g1", target: "b" });
    run(s, 1);
    expect(u.entrench).toBe(0);
  });

  it("brigader: med ny division eller till en befintlig; typer kräver teknik", () => {
    const s = makeState();
    withTypes(s);
    for (const p of Object.values(s.provinces)) if (p.owner === "GER") p.industry = 20;
    s.nations.GER!.capital = "a";
    economyOf(s, "GER").manpower = 500;
    expect(applyOrder(s, "GER", { type: "queueProduction", unitType: "armor", count: 1 }).ok).toBe(false);
    expect(applyOrder(s, "GER", { type: "queueProduction", unitType: "infantry", count: 1, brigade: "artillery" }).ok).toBe(true);
    const u = addUnit(s, "g1", "GER", "a");
    expect(applyOrder(s, "GER", { type: "queueBrigade", brigade: "anti_tank", unitId: "g1" }).ok).toBe(true);
    run(s, 40 * 24);
    expect(u.brigade).toBe("anti_tank");
    const built = Object.values(s.units).find((x) => x.id !== "g1")!;
    expect(built.brigade).toBe("artillery");
    expect(statsOf(s, built).softAttack).toBe(6);
  });
});

describe("arméer och generaler", () => {
  function withLeaders() {
    const s = makeState();
    s.leaders = {
      guderian: { id: "guderian", nation: "GER", name: "Heinz Guderian", rank: 1, skill: 4, traits: ["offensive_doctrine"] },
      model: { id: "model", nation: "GER", name: "Walter Model", rank: 2, skill: 2, traits: ["defensive_doctrine"], from: "1941-06-22" },
      rydz: { id: "rydz", nation: "POL", name: "Edward Rydz-Śmigły", rank: 3, skill: 1, traits: [] },
    };
    s.armies = {};
    return s;
  }
  const battle = (s: GameState, a: string[], d: string[]) => battleReport(s, { province: "x", attackers: a, defenders: d, startedTick: 0 });

  it("arméer skapas, byggs om och upplöses; en division hör till en armé", () => {
    const s = withLeaders();
    for (const id of ["g1", "g2", "g3"]) addUnit(s, id, "GER", "b");
    addUnit(s, "p1", "POL", "x");
    expect(applyOrder(s, "GER", { type: "createArmy", name: "  Panzergruppe  1 ", unitIds: ["g1", "g2"] }).ok).toBe(true);
    const id = Object.keys(s.armies!)[0]!;
    expect(s.armies![id]!.name).toBe("Panzergruppe 1");
    expect(applyOrder(s, "GER", { type: "createArmy", name: "X", unitIds: ["p1"] }).ok).toBe(false); // inte vår
    expect(applyOrder(s, "GER", { type: "createArmy", name: "2. Armee", unitIds: ["g2", "g3"] }).ok).toBe(true);
    expect(s.armies![id]!.units).toEqual(["g1"]); // g2 flyttade
    expect(armyOf(s, "g2")?.name).toBe("2. Armee");
    applyOrder(s, "GER", { type: "removeFromArmy", unitIds: ["g1"] });
    expect(armyOf(s, "g1")).toBeUndefined();
    expect(s.armies![id]).toBeUndefined(); // tom armé upphör
    const second = armyOf(s, "g2")!.id;
    expect(applyOrder(s, "GER", { type: "disbandArmy", armyId: second }).ok).toBe(true);
    expect(Object.keys(s.armies!)).toHaveLength(0);
    // Sammanslagning utan namn ger ett automatiskt efter storleken.
    expect(applyOrder(s, "GER", { type: "createArmy", name: "", unitIds: ["g1", "g2", "g3"] }).ok).toBe(true);
    expect(armyOf(s, "g1")?.name).toBe("1st Corps");
    expect(autoArmyName(s, "GER", 3)).toBe("2nd Corps");
    expect(autoArmyName(s, "GER", 8)).toBe("1st Army");
  });

  it("en armé går som en enhet: samma väg, varje steg samtidigt i den långsammastes takt", () => {
    const s = withLeaders();
    s.unitTypes.slow = { ...s.unitTypes.infantry!, speed: (s.unitTypes.infantry!.speed ?? 4) / 2 };
    const fast = addUnit(s, "g1", "GER", "a");
    const slow = addUnit(s, "g2", "GER", "a");
    slow.type = "slow";
    expect(applyOrder(s, "GER", { type: "moveGroup", unitIds: ["g1", "g2"], target: "c" }).ok).toBe(true);
    expect(fast.group).toBeDefined();
    expect(fast.group).toBe(slow.group);
    expect(fast.path).toEqual(slow.path);
    let fastMoved = -1;
    let slowMoved = -1;
    for (let h = 1; h < 400 && slowMoved < 0; h++) {
      run(s, 1);
      if (fastMoved < 0 && fast.location !== "a") fastMoved = h;
      if (slowMoved < 0 && slow.location !== "a") slowMoved = h;
    }
    expect(fastMoved).toBeGreaterThan(0);
    expect(fastMoved).toBe(slowMoved); // första steget samtidigt
    for (let h = 0; h < 2000 && (fast.path.length || slow.path.length); h++) run(s, 1);
    expect(fast.location).toBe("c");
    expect(slow.location).toBe("c");
    expect(fast.group).toBeUndefined(); // framme: gruppen upphör
    // Divisioner från olika provinser kan inte gå som en grupp.
    fast.location = "b";
    expect(applyOrder(s, "GER", { type: "moveGroup", unitIds: ["g1", "g2"], target: "a" }).ok).toBe(false);
  });

  it("en armé står i en provins: bildas bara där, går och stannar hel, och avvikare lämnar den", () => {
    const s = withLeaders();
    for (const id of ["g1", "g2", "g3", "g4"]) addUnit(s, id, "GER", "b");
    addUnit(s, "g5", "GER", "a");
    expect(applyOrder(s, "GER", { type: "createArmy", name: "", unitIds: ["g1", "g5"] }).ok).toBe(false);
    expect(applyOrder(s, "GER", { type: "createArmy", name: "", unitIds: ["g1", "g2", "g3", "g4"] }).ok).toBe(true);
    const a = armyOf(s, "g1")!;
    expect(applyOrder(s, "GER", { type: "addToArmy", armyId: a.id, unitIds: ["g5"] }).ok).toBe(false);
    // En marschorder för en division flyttar hela armén som en grupp; halt stoppar alla.
    expect(applyOrder(s, "GER", { type: "move", unitId: "g1", target: "c" }).ok).toBe(true);
    expect(["g2", "g3", "g4"].every((id) => s.units[id]!.path.length > 0 && s.units[id]!.group === s.units.g1!.group)).toBe(true);
    applyOrder(s, "GER", { type: "halt", unitId: "g2" });
    expect(["g1", "g3", "g4"].every((id) => s.units[id]!.path.length === 0)).toBe(true);
    // Två divisioner hamnar på annan plats (t.ex. reträtt): de bildar en ny armé, generalen följer de flesta.
    s.armies![a.id]!.leader = "rommel";
    s.units.g3!.location = "a";
    s.units.g4!.location = "a";
    keepArmiesTogether(s);
    expect(armyOf(s, "g1")!.units).toEqual(["g1", "g2"]);
    const split = armyOf(s, "g3")!;
    expect(split.id).not.toBe(a.id);
    expect(split.units).toEqual(["g3", "g4"]);
    expect(split.leader).toBeUndefined();
    s.units.g2!.location = "c";
    keepArmiesTogether(s);
    expect(armyOf(s, "g2")).toBeUndefined(); // ensam: fri
  });

  it("generaler: bara egna och tillgängliga, och en general leder en armé åt gången", () => {
    const s = withLeaders();
    addUnit(s, "g1", "GER", "b");
    addUnit(s, "g2", "GER", "b");
    applyOrder(s, "GER", { type: "createArmy", name: "A", unitIds: ["g1"] });
    applyOrder(s, "GER", { type: "createArmy", name: "B", unitIds: ["g2"] });
    const [a, b] = Object.keys(s.armies!);
    expect(applyOrder(s, "GER", { type: "setArmyLeader", armyId: a!, leaderId: "rydz" }).ok).toBe(false);
    expect(applyOrder(s, "GER", { type: "setArmyLeader", armyId: a!, leaderId: "model" }).ok).toBe(false); // först 1941
    expect(applyOrder(s, "GER", { type: "setArmyLeader", armyId: a!, leaderId: "guderian" }).ok).toBe(true);
    expect(applyOrder(s, "GER", { type: "setArmyLeader", armyId: b!, leaderId: "guderian" }).ok).toBe(true);
    expect(s.armies![a!]!.leader).toBeUndefined();
    expect(s.armies![b!]!.leader).toBe("guderian");
  });

  it("skicklighet och egenskaper ger bonus, som späds ut över befälsgränsen", () => {
    const s = withLeaders();
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    for (const id of ["g1", "g2", "g3", "g4"]) addUnit(s, id, "GER", "b");
    addUnit(s, "p1", "POL", "x");
    const before = battle(s, ["g1"], ["p1"]).attackers.units[0]!;
    applyOrder(s, "GER", { type: "createArmy", name: "A", unitIds: ["g1", "g2", "g3", "g4"] });
    const id = Object.keys(s.armies!)[0]!;
    applyOrder(s, "GER", { type: "setArmyLeader", armyId: id, leaderId: "guderian" });
    const led = battle(s, ["g1"], ["p1"]).attackers.units[0]!;
    // Skicklighet 4 (+20 %) och offensiv doktrin (+10 %) när han anfaller; skydd +20 %.
    expect(led.fire / before.fire).toBeCloseTo(1.3);
    expect(led.protection / before.protection).toBeCloseTo(1.2);
    // Åtta divisioner med en kårchef (gräns 4): halva bonusen.
    for (const u of ["g5", "g6", "g7", "g8"]) addUnit(s, u, "GER", "b");
    applyOrder(s, "GER", { type: "addToArmy", armyId: id, unitIds: ["g5", "g6", "g7", "g8"] });
    expect(commandFactor(s, s.armies![id]!)).toBe(0.5);
    expect(battle(s, ["g1"], ["p1"]).attackers.units[0]!.fire / before.fire).toBeCloseTo(1.15);
  });

  it("förstörda divisioner försvinner ur arméerna och AI:n organiserar sina egna", () => {
    const s = withLeaders();
    s.humanNations = ["GER"];
    for (const id of ["p1", "p2"]) addUnit(s, id, "POL", "y");
    addUnit(s, "g1", "GER", "b");
    applyOrder(s, "GER", { type: "createArmy", name: "A", unitIds: ["g1"] });
    delete s.units.g1;
    run(s, 24);
    expect(Object.values(s.armies!).find((a) => a.owner === "GER")!.units).toEqual([]);
    // AI-Polen fick en armé vid start (tick 0 ligger på månadsintervallet) eller får den inom en månad.
    run(s, 30 * 24);
    const pol = Object.values(s.armies!).filter((a) => a.owner === "POL");
    expect(pol).toHaveLength(1);
    expect(pol[0]!.leader).toBe("rydz");
    expect(pol[0]!.units.sort()).toEqual(["p1", "p2"]);
  });
});

describe("befästningar och provinsbyggen", () => {
  function eco() {
    const s = makeState();
    for (const p of Object.values(s.provinces)) p.industry = 10;
    s.nations.GER!.capital = "a";
    for (const t of ["GER", "POL"]) economyOf(s, t).manpower = 1000;
    return s;
  }

  it("byggen läggs i kön bara i egen, hållen provins och inom gränserna", () => {
    const s = eco();
    expect(applyOrder(s, "GER", { type: "queueBuilding", kind: "fort", province: "x" }).ok).toBe(false); // polsk
    s.provinces.b!.fort = 9;
    expect(applyOrder(s, "GER", { type: "queueBuilding", kind: "fort", province: "b" }).ok).toBe(true);
    expect(applyOrder(s, "GER", { type: "queueBuilding", kind: "fort", province: "b" }).ok).toBe(false); // 10 med kön
    s.provinces.c!.infra = 1;
    expect(applyOrder(s, "GER", { type: "queueBuilding", kind: "infra", province: "c" }).ok).toBe(false);
    s.provinces.a!.controller = "POL";
    expect(applyOrder(s, "GER", { type: "queueBuilding", kind: "industry", province: "a" }).ok).toBe(false); // ockuperad
  });

  it("färdiga byggen höjer nivån; förlorad provins tar investeringen", () => {
    const s = eco();
    s.provinces.c!.infra = 0.5;
    applyOrder(s, "GER", { type: "queueBuilding", kind: "fort", province: "b" });
    applyOrder(s, "GER", { type: "queueBuilding", kind: "infra", province: "c" });
    applyOrder(s, "GER", { type: "queueBuilding", kind: "industry", province: "a" });
    const events = run(s, 31 * 24);
    expect(s.provinces.b!.fort).toBe(1);
    expect(s.provinces.c!.infra).toBe(0.6);
    expect(events.some((e) => e.type === "buildingCompleted" && e.kind === "fort" && e.level === 1)).toBe(true);
    expect(s.provinces.a!.industry).toBe(10); // industri tar minst 120 dagar
    s.provinces.a!.controller = "POL";
    run(s, 100 * 24);
    expect(s.provinces.a!.industry).toBe(10);
    expect(economyOf(s, "GER").queue).toHaveLength(0);
  });

  it("befästningar skyddar försvararna och kostar anfallarna", () => {
    const s = makeState();
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    addUnit(s, "g1", "GER", "b");
    addUnit(s, "p1", "POL", "x");
    const report = () => battleReport(s, { province: "x", attackers: ["g1"], defenders: ["p1"], startedTick: 0 });
    const open = report();
    s.provinces.x!.fort = 5;
    const fortified = report();
    expect(fortified.fortFactor).toBeCloseTo(1.6);
    expect(fortified.defenders.units[0]!.protection / open.defenders.units[0]!.protection).toBeCloseTo(1.6);
    expect(fortified.defenders.units[0]!.damage).toBeLessThan(open.defenders.units[0]!.damage);
    expect(fortified.attackers.units[0]!.damage / open.attackers.units[0]!.damage).toBeCloseTo(1.15);
  });
});

describe("underrättelser", () => {
  it("egna och allierade rörelser syns alltid, främmande bara intill egna divisioner", () => {
    const s = makeState();
    addUnit(s, "g1", "GER", "a");
    addUnit(s, "p1", "POL", "x");
    const seen = intelProvinces(s, "GER");
    expect(seen.has("a")).toBe(true);
    expect(movementVisible(s, "GER", s.units.g1!, seen)).toBe(true);
    const nearA = s.provinces.a!.neighbors;
    expect(movementVisible(s, "GER", s.units.p1!, seen)).toBe(nearA.includes("x"));
    s.units.p1!.location = nearA[0]!;
    expect(movementVisible(s, "GER", s.units.p1!)).toBe(true);
  });
});

describe("flottan: grund", () => {
  /** Testkarta: kusten b (tysk, bas) – zon S1 – zon S2 – kusten x (polsk, bas) och y (polsk, ingen bas). */
  function navalState() {
    const s = makeState();
    s.shipTypes = {
      destroyer: { id: "destroyer", name: "Destroyer Flotilla", short: "DD", role: "screen", seaAttack: 3, subAttack: 6, convoyAttack: 2, shoreBombard: 1, airAttack: 3, seaDefense: 4, airDefense: 4, detection: 7, visibility: 10, speed: 60, range: 4000, maxOrg: 30, cost: 600, buildDays: 180, manpower: 0.5, oilUse: 1 },
      battleship: { id: "battleship", name: "Battleship", short: "BB", role: "capital", seaAttack: 18, subAttack: 0, convoyAttack: 2, shoreBombard: 6, airAttack: 4, seaDefense: 20, airDefense: 8, detection: 4, visibility: 30, speed: 30, range: 300, maxOrg: 40, cost: 4500, buildDays: 720, manpower: 2, oilUse: 4 },
    };
    const b = s.provinces.b!, x = s.provinces.x!, y = s.provinces.y!;
    s.seaZones = {
      S1: { id: "S1", name: "Sea One", neighbors: ["S2"], coasts: ["b"], x: b.x, y: b.y + 50 },
      S2: { id: "S2", name: "Sea Two", neighbors: ["S1"], coasts: ["x", "y"], x: x.x, y: x.y + 50 },
    };
    b.navalBase = 6;
    b.seaZones = ["S1"];
    x.navalBase = 4;
    x.seaZones = ["S2"];
    y.seaZones = ["S2"];
    s.fleets = {};
    newFleet(s, "GER", "Flotte", "b", "b", [
      { id: "s1", type: "destroyer", name: "1. Zerstörerflottille", strength: 100, org: 30 },
      { id: "s2", type: "battleship", name: "Schlachtschiff", strength: 100, org: 40 },
    ]);
    return s;
  }

  it("amiraler: order, eldbonus, gräns för flottans storlek, grader och AI", () => {
    const s = navalState();
    const f = Object.values(s.fleets!)[0]!;
    s.leaders = {
      rae: { id: "rae", nation: "GER", name: "Erich Raeder", rank: 3, skill: 4, traits: ["organiser"], service: "navy" },
      lut: { id: "lut", nation: "GER", name: "Günther Lütjens", rank: 1, skill: 2, traits: ["gunnery"], service: "navy", periods: [{ until: "1939-09-03", reason: "fell" }] },
      gud: { id: "gud", nation: "GER", name: "Heinz Guderian", rank: 2, skill: 5, traits: [] },
    };
    expect(applyOrder(s, "GER", { type: "setFleetAdmiral", fleetId: f.id, leaderId: "gud" }).ok).toBe(false); // general
    expect(applyOrder(s, "POL", { type: "setFleetAdmiral", fleetId: f.id, leaderId: "rae" }).ok).toBe(false);
    expect(applyOrder(s, "GER", { type: "setFleetAdmiral", fleetId: f.id, leaderId: "lut" }).ok).toBe(true);
    expect(admiralFire(s, f, "capital", false)).toBeCloseTo(1 + 0.1 + 0.1, 5); // skicklighet 2 + artilleri
    expect(admiralFire(s, f, "screen", false)).toBeCloseTo(1.1, 5);
    // Över gränsen (6 fartyg för eskaderchefen) späds bonusen ut.
    for (let i = 0; i < 10; i++) f.ships.push({ id: `x${i}`, type: "destroyer", name: `Z${i}`, strength: 100, org: 30 });
    expect(fleetCommandFactor(s, f)).toBeCloseTo(0.5, 5);
    expect(admiralProtection(s, f)).toBeCloseTo(1.05, 5);
    expect(rankTitle(s, s.leaders.rae!)).toBe("Grand Admiral");
    expect(availableAdmirals(s, "GER").map((l) => l.id)).toEqual(["rae", "lut"]);
    // Lütjens stupar: flottan blir utan amiral.
    s.humanNations = ["POL"];
    s.settings = { historicalAI: true };
    s.wars = [["GER", "POL"]]; // stupad gäller bara i krig
    const rae = s.leaders.rae!;
    delete s.leaders.rae; // annars byter AI:n redan första timmen
    const events = run(s, 3 * 24);
    expect(f.admiral).not.toBe("lut");
    expect(events.some((e) => e.type === "leaderLost" && e.leader === "lut")).toBe(true);
    // AI:n sätter sin bästa amiral på flottan.
    s.leaders.rae = rae;
    s.tick = 30 * 24;
    run(s, 2);
    expect(f.admiral).toBe("rae");
  });

  it("patrull i hamn går ut mot en fiende som upptäcks i zonen utanför", () => {
    const s = navalState();
    const f = Object.values(s.fleets!)[0]!;
    f.mission = "patrol";
    s.wars = [["GER", "POL"]];
    s.humanNations = ["GER", "POL"];
    newFleet(s, "POL", "Polish", "S1", "x", [{ id: "p1", type: "destroyer", name: "ORP Burza", strength: 100, org: 30 }]);
    const events = run(s, 48);
    expect(events.some((e) => e.type === "seaBattleStarted")).toBe(true);
  });

  it("flottan går över havet till en zon inom räckvidd, inte in i fientliga eller baslösa hamnar", () => {
    const s = navalState();
    const f = Object.values(s.fleets!)[0]!;
    expect(fleetSpeed(s, f)).toBe(30);
    expect(applyOrder(s, "GER", { type: "moveFleet", fleetId: f.id, to: "S1" }).ok).toBe(true);
    expect(f.path).toEqual(["S1"]);
    expect(applyOrder(s, "GER", { type: "moveFleet", fleetId: f.id, to: "x" }).ok).toBe(false); // polsk bas
    expect(applyOrder(s, "GER", { type: "moveFleet", fleetId: f.id, to: "y" }).ok).toBe(false); // ingen bas
    run(s, 200);
    expect(f.location).toBe("S1");
  });

  it("räckvidden räknas från basen; i en ny bas byts basen", () => {
    const s = navalState();
    const f = Object.values(s.fleets!)[0]!;
    const d = baseDistances(s, "b").get("S2")!;
    expect(d).toBeGreaterThan(0);
    s.shipTypes!.battleship!.range = d - 1;
    expect(applyOrder(s, "GER", { type: "moveFleet", fleetId: f.id, to: "S2" }).ok).toBe(false);
    s.shipTypes!.battleship!.range = d + 1;
    expect(applyOrder(s, "GER", { type: "moveFleet", fleetId: f.id, to: "S2" }).ok).toBe(true);
    // Med polsk passage får flottan gå in i Polens bas, som blir ny bas.
    s.access = [["GER", "POL"]];
    expect(applyOrder(s, "GER", { type: "moveFleet", fleetId: f.id, to: "x" }).ok).toBe(true);
    run(s, 24 * 20);
    expect(f.location).toBe("x");
    expect(f.base).toBe("x");
  });

  it("flottor delas och slås ihop; olja dras bara till sjöss", () => {
    const s = navalState();
    const f = Object.values(s.fleets!)[0]!;
    expect(fleetOilUse(s, f)).toBe(0);
    expect(applyOrder(s, "GER", { type: "splitFleet", fleetId: f.id, shipIds: ["s1"], name: "Zerstörer" }).ok).toBe(true);
    const dd = Object.values(s.fleets!).find((x) => x.name === "Zerstörer")!;
    expect(dd.ships.map((x) => x.id)).toEqual(["s1"]);
    s.fleets![dd.id]!.location = "S1";
    expect(fleetOilUse(s, dd)).toBe(0.5);
    expect(applyOrder(s, "GER", { type: "mergeFleets", fleetId: dd.id, intoId: f.id }).ok).toBe(false); // olika platser
    s.fleets![dd.id]!.location = "b";
    expect(applyOrder(s, "GER", { type: "mergeFleets", fleetId: dd.id, intoId: f.id }).ok).toBe(true);
    expect(f.ships).toHaveLength(2);
  });

  it("fartyg byggs och sjösätts i största basen; en hamn som faller tömmer flottan ut till sjöss", () => {
    const s = navalState();
    for (const p of Object.values(s.provinces)) p.industry = 10;
    economyOf(s, "GER").manpower = 100;
    expect(applyOrder(s, "GER", { type: "queueProduction", unitType: "destroyer", count: 1 }).ok).toBe(true);
    const events = run(s, 24 * 200);
    expect(events.some((e) => e.type === "shipLaunched")).toBe(true);
    expect(Object.values(s.fleets!).filter((f) => f.owner === "GER")).toHaveLength(2);
    s.provinces.b!.controller = "POL";
    run(s, 24);
    for (const f of Object.values(s.fleets!)) expect(f.location).toBe("S1");
  });

  describe("marin AI", () => {
    const sub = { id: "submarine", name: "Submarine Flotilla", short: "SS", role: "submarine" as const, seaAttack: 4, subAttack: 0, convoyAttack: 8, shoreBombard: 0, airAttack: 0, seaDefense: 2, airDefense: 1, detection: 3, visibility: 3, speed: 30, range: 6000, maxOrg: 30, cost: 500, buildDays: 180, manpower: 0.5, oilUse: 0.5 };
    function aiState() {
      const s = navalState();
      s.shipTypes!.submarine = sub;
      s.humanNations = [];
      s.wars = [["GER", "POL"]];
      s.tick = 5; // AI:ns timme, första dagen i veckan
      return { s, ger: Object.values(s.fleets!)[0]! };
    }

    it("ubåtar rädar zonen med fiendens last; i fred går allt hem", () => {
      const { s, ger } = aiState();
      // Svensk malm till Polen över S1 → S2.
      s.provinces.n!.coastal = true;
      s.provinces.n!.seaZones = ["S1"];
      s.seaZones!.S1!.coasts.push("n");
      s.trades = [{ id: "t1", exporter: "SWE", importer: "POL", resource: "ore", amount: 10, price: 1, route: "sea" } as never];
      const u = newFleet(s, "GER", "U-Boote", "b", "b", [{ id: "u1", type: "submarine", name: "U-Flottille", strength: 100, org: 30 }]);
      // Ytflottan i hamn utan att binda havet, annars vore Polen redan blockerat.
      ger.mission = "port";
      computeSeaControl(s);
      expect(seaRoute(s, "SWE", "POL")).toEqual(["S1", "S2"]);
      runNavalAI(s);
      expect(u.mission).toBe("raid");
      expect(["S1", "S2"]).toContain(u.path[u.path.length - 1]);
      s.wars = [];
      u.location = "S1";
      u.path = [];
      ger.location = "S1";
      runNavalAI(s);
      expect(u.path[u.path.length - 1]).toBe("b");
      expect(ger.path[ger.path.length - 1]).toBe("b");
    });

    it("ytflottan går ut mot en klart svagare fiende inom räckhåll, men inte mot en starkare", () => {
      const { s, ger } = aiState();
      const pol = newFleet(s, "POL", "Flota", "S2", "x", [{ id: "p1", type: "destroyer", name: "Dywizjon", strength: 100, org: 30 }]);
      s.humanNations = ["POL"];
      computeSeaControl(s);
      runNavalAI(s);
      expect(ger.path[ger.path.length - 1]).toBe("S2");
      expect(ger.mission).toBe("patrol");
      // Starkare fiende: stannar hemma.
      ger.path = [];
      pol.ships.push({ id: "p2", type: "battleship", name: "Pancernik", strength: 100, org: 40 }, { id: "p3", type: "battleship", name: "Pancernik 2", strength: 100, org: 40 });
      runNavalAI(s);
      expect(ger.path).toEqual([]);
      expect(ger.location).toBe("b");
    });

    it("skadade flottor går hem för reparation; AI:n väljer jagare i krig", () => {
      const { s, ger } = aiState();
      ger.location = "S1";
      for (const x of ger.ships) x.strength = 40;
      economyOf(s, "GER").ic = 100;
      economyOf(s, "GER").manpower = 100;
      runNavalAI(s);
      expect(ger.path[ger.path.length - 1]).toBe("b");
      expect(ger.mission).toBe("port");
      // Nybygget väljs i aiproduction.ts: Tyskland är ingen sjömakt och bygger jagare.
      expect(aiShipType(s, "GER", true)).toBe("destroyer");
    });
  });

  describe("AI:ns produktion efter läge", () => {
    const fighter = { id: "fighter", name: "Fighter Wing", short: "FTR", role: "fighter" as const, airAttack: 8, softAttack: 1, hardAttack: 0.5, navalAttack: 0.5, strategicAttack: 0, airDefense: 6, surfaceDefense: 4, speed: 400, range: 300, maxOrg: 40, cost: 900, buildDays: 120, manpower: 1, oilUse: 1 };
    function prodState() {
      const s = navalState();
      s.airTypes = { fighter };
      s.provinces.a!.airBase = 2;
      s.humanNations = ["POL", "SWE"];
      s.wars = [["GER", "POL"]];
      const econ = economyOf(s, "GER");
      econ.ic = 60;
      econ.manpower = 1000;
      return { s, econ };
    }
    const daily = (s: GameState, econ: ReturnType<typeof economyOf>, kind: "ship" | "air" | "land") =>
      econ.queue
        .filter((q) => (kind === "ship" ? s.shipTypes![q.type] : kind === "air" ? s.airTypes![q.type] : !s.shipTypes![q.type] && !s.airTypes![q.type]))
        .reduce((n, q) => n + itemCost(s, q, "GER").cost / itemCost(s, q, "GER").days, 0);

    it("andelar: sjömakt utan landfront bygger flotta, med landfront mest armé; flyg från 30 IC", () => {
      const { s } = prodState();
      expect(productionShares(s, "GER")).toEqual({ land: 0.7, air: 0.25, navy: 0.05 }); // kustfiende
      s.navalPowers = ["GER"];
      expect(productionShares(s, "GER").navy).toBe(0.1); // Polen vid gränsen
      s.provinces.b!.neighbors = ["a", "c"];
      s.provinces.x!.neighbors = ["y", "n"];
      expect(productionShares(s, "GER").navy).toBe(0.35);
      s.wars = [];
      s.settings = { historicalAI: true };
      expect(productionShares(s, "GER")).toEqual({ land: 0.55, air: 0.25, navy: 0.2 }); // i fred
      s.settings = { historicalAI: false };
      economyOf(s, "GER").ic = 20;
      expect(productionShares(s, "GER")).toEqual({ land: 1, air: 0, navy: 0 });
    });

    it("i krig: armén till målet, resten till flyg och flotta så att ingen IC blir över", () => {
      const { s, econ } = prodState();
      // Polen har inga divisioner: målet är två divisioner.
      planAIProduction(s, "GER", 60);
      expect(econ.queue.filter((q) => q.type === "infantry").length).toBe(2);
      expect(daily(s, econ, "land") + daily(s, econ, "air") + daily(s, econ, "ship")).toBeGreaterThanOrEqual(60);
      expect(daily(s, econ, "air")).toBeGreaterThan(30);
      expect(econ.queue.some((q) => s.shipTypes![q.type])).toBe(true);
      // I fred utan upprustning bygger en icke-sjömakt inget.
      const t = prodState();
      t.s.wars = [];
      planAIProduction(t.s, "GER", 60);
      expect(t.econ.queue).toEqual([]);
    });

    it("nödläge: fienden i hemlandet och armén långt under målet – allt till milis och infanteri", () => {
      const { s, econ } = prodState();
      s.navalPowers = ["GER"];
      for (let i = 0; i < 10; i++) addUnit(s, `p${i}`, "POL", "x");
      s.unitTypes.militia = { ...s.unitTypes.infantry!, id: "militia", cost: 140, buildDays: 20 };
      // Ett ej påbörjat fartyg stryks ur kön.
      econ.queue.push({ id: "GER-q1", type: "destroyer", progress: 0, daily: 0 });
      planAIProduction(s, "GER", 60);
      expect(econ.aiEmergency).toBe(true);
      expect(econ.queue.some((q) => s.shipTypes![q.type])).toBe(false);
      expect(econ.queue.filter((q) => q.type === "militia").length).toBeGreaterThan(0);
      expect(econ.queue.every((q) => ["militia", "infantry", "fighter"].includes(q.type))).toBe(true);
      // Utan fiendens övertag inget nödläge.
      const t = prodState();
      planAIProduction(t.s, "GER", 60);
      expect(t.econ.aiEmergency).toBeUndefined();
    });

    it("AI:n skärper värnplikten när männen tar slut i krig, total bara med fienden vid gränsen", () => {
      const { s, econ } = prodState();
      econ.mobilization = "limited";
      econ.manpowerGrowth = 1;
      econ.manpower = 10;
      s.tick = 0;
      aiMobilize(s, "GER", false);
      expect(econ.mobilization).toBe("limited");
      aiMobilize(s, "GER", true);
      expect(econ.mobilization).toBe("extensive");
      aiMobilize(s, "GER", true);
      expect(econ.mobilization).toBe("total");
      econ.mobilization = "limited";
      econ.manpower = 500;
      aiMobilize(s, "GER", true);
      expect(econ.mobilization).toBe("limited");
    });

    it("arméns val: pansar när det finns råd, infanteri när oljan är slut, dyr arbetskraft gynnar pansar", () => {
      const { s, econ } = prodState();
      const inf = (s.unitTypes.infantry = { ...s.unitTypes.infantry!, cost: 300, manpower: 12 });
      s.unitTypes.armor = { ...inf, id: "armor", softAttack: 8, hardAttack: 8, defense: 4, toughness: 6, softness: 0.2, speed: 6, cost: 600, buildDays: 50, manpower: 10, oilUse: 1 };
      const share = () => {
        econ.queue = [];
        const next = landChooser(s, "GER", { war: true, ic: 60, enemyHard: 0.1, emergency: false })!;
        const picks = Array.from({ length: 60 }, next);
        return picks.filter((t) => t === "armor").length / 60;
      };
      const stock = { oil: 1000 } as NonNullable<typeof econ.stock>;
      econ.stock = stock;
      econ.oilNeed = 1;
      econ.manpowerGrowth = 1;
      const rich = share();
      expect(rich).toBeGreaterThan(0.05);
      expect(rich).toBeLessThan(0.4);
      stock.oil = 0;
      expect(share()).toBeLessThan(rich / 2);
      stock.oil = 1000;
      econ.manpower = 0;
      expect(share()).toBeGreaterThan(rich);
    });

    it("sjömakten bygger mot sammansättningen: det som fattas mest", () => {
      const { s } = prodState();
      s.navalPowers = ["GER"];
      s.shipTypes!.submarine = { ...s.shipTypes!.destroyer!, id: "submarine", role: "submarine" };
      // Flottan: en jagare och ett slagskepp (fred: 15 % slagskepp, 35 % jagare, 15 % ubåtar;
      // kryssare kan inte byggas här). Störst brist: ubåtar.
      expect(aiShipType(s, "GER", false)).toBe("submarine");
      const f = Object.values(s.fleets!)[0]!;
      for (let i = 0; i < 3; i++) f.ships.push({ id: `u${i}`, type: "submarine", name: `U${i}`, strength: 100, org: 30 });
      expect(aiShipType(s, "GER", false)).toBe("destroyer");
      for (let i = 0; i < 8; i++) f.ships.push({ id: `d${i}`, type: "destroyer", name: `Z${i}`, strength: 100, org: 30 });
      expect(aiShipType(s, "GER", false)).toBe("battleship");
    });
  });

  describe("transporter och landstigning", () => {
    const transport = { id: "transport", name: "Transport Flotilla", short: "TP", role: "transport" as const, seaAttack: 0, subAttack: 0, convoyAttack: 0, shoreBombard: 0, airAttack: 1, seaDefense: 2, airDefense: 1, detection: 1, visibility: 20, speed: 30, range: 4000, maxOrg: 20, cost: 300, buildDays: 90, manpower: 0.2, oilUse: 0.5, capacity: 1 };
    function landState() {
      const s = navalState();
      s.shipTypes!.transport = transport;
      s.humanNations = ["GER", "POL"];
      s.wars = [["GER", "POL"]];
      const f = Object.values(s.fleets!)[0]!;
      f.ships.push({ id: "t1", type: "transport", name: "Transporter 1", strength: 100, org: 20 }, { id: "t2", type: "transport", name: "Transporter 2", strength: 100, org: 20 });
      addUnit(s, "g1", "GER", "b");
      addUnit(s, "g2", "GER", "b");
      addUnit(s, "g3", "GER", "b");
      return { s, f };
    }

    it("AI-diplomati: strandade divisioner lånas till en partner som kan skeppa dem; ritningar till partnern", () => {
      const { s } = landState();
      s.provinces.i = { ...s.provinces.n!, id: "i", name: "i", owner: "SWE", controller: "SWE", neighbors: [], navalBase: 2, seaZones: ["S1"] };
      s.factions = [{ id: "axis", name: "Axis", leader: "GER", members: ["GER", "SWE"], color: "#555555" }];
      s.wars.push(["POL", "SWE"]);
      s.humanNations = ["POL"];
      for (let i = 0; i < 4; i++) addUnit(s, `sw${i}`, "SWE", "i");
      s.technologies = {
        rifles: { id: "rifles", name: "Infantry 1939", area: "infantry", year: 1939, days: 10, requires: [], model: true, effects: [{ units: ["infantry"], attack: 50 }] },
        radar: { id: "radar", name: "Radar", area: "electronics", year: 1938, days: 10, requires: [], effects: [{ units: "all", defense: 5 }] },
      };
      researchOf(s, "GER").done.push("rifles", "radar");
      economyOf(s, "GER").ic = 60;
      s.diploPoints = { GER: 100, SWE: 0, POL: 0 };
      s.tick = 7 * 24 * 3 + 9; // AI:ns timme i veckan
      runAIDiplomacy(s, []);
      // Sverige behåller en fjärdedel hemma och lånar ut resten till Tyskland, som har transporter.
      const lent = Object.values(s.units).filter((u) => u.lentFrom === "SWE");
      expect(lent.length).toBe(3);
      expect(lent.every((u) => u.owner === "GER" && u.location === "i")).toBe(true);
      // Utan hamn på ön når ingen transport dem: då lånas inget ut.
      const t = landState().s;
      t.provinces.i = { ...t.provinces.n!, id: "i", name: "i", owner: "SWE", controller: "SWE", neighbors: [] };
      t.factions = s.factions;
      t.wars.push(["POL", "SWE"]);
      t.humanNations = ["POL"];
      for (let i = 0; i < 4; i++) addUnit(t, `sw${i}`, "SWE", "i");
      t.tick = s.tick;
      runAIDiplomacy(t, []);
      expect(Object.values(t.units).some((u) => u.lentFrom)).toBe(false);
      // Tyskland ger Sverige en ritning (en i veckan): en ny modell av något Sverige har, inte radar.
      expect(researchOf(s, "SWE").done).toEqual(["rifles"]);
      expect(s.diploPoints!.GER).toBeLessThan(100);
    });

    it("lastning efter kapacitet; ombord finns divisionerna inte på kartan", () => {
      const { s, f } = landState();
      expect(fleetCapacity(s, f)).toBe(2);
      expect(applyOrder(s, "GER", { type: "embark", fleetId: f.id, unitIds: ["g1", "g2", "g3"] }).ok).toBe(false);
      expect(applyOrder(s, "GER", { type: "embark", fleetId: f.id, unitIds: ["g1", "g2"] }).ok).toBe(true);
      expect(s.units.g1).toBeUndefined();
      expect(f.cargo!.map((u) => u.id)).toEqual(["g1", "g2"]);
      // Transporterna kan inte delas av med trupper ombord.
      expect(applyOrder(s, "GER", { type: "splitFleet", fleetId: f.id, shipIds: ["t1"] }).ok).toBe(false);
    });

    it("landstigning på tom fientlig kust tar provinsen", () => {
      const { s, f } = landState();
      applyOrder(s, "GER", { type: "embark", fleetId: f.id, unitIds: ["g1"] });
      f.location = "S2";
      expect(applyOrder(s, "GER", { type: "disembark", fleetId: f.id, province: "b" }).ok).toBe(false); // inte vid den kusten
      expect(applyOrder(s, "GER", { type: "disembark", fleetId: f.id, province: "y" }).ok).toBe(true);
      expect(s.units.g1!.location).toBe("y");
      expect(s.units.g1!.org).toBeCloseTo(30, 5); // halva organisationen
      expect(s.provinces.y!.controller).toBe("GER");
    });

    it("landstigningsfarkoster: utan hamn går bara några divisioner i veckan iland, resten väntar ombord", () => {
      const { s, f } = landState();
      applyOrder(s, "GER", { type: "embark", fleetId: f.id, unitIds: ["g1", "g2"] });
      f.location = "S2";
      // Alla farkoster utom en är upptagna.
      economyOf(s, "GER").landingUse = Array.from({ length: BASE_LANDING_CRAFT - 1 }, () => s.tick + 48);
      expect(landingCraft(s, "GER").free).toBe(1);
      expect(applyOrder(s, "GER", { type: "disembark", fleetId: f.id, province: "y" }).ok).toBe(true);
      expect(f.cargo?.length).toBe(1);
      expect(applyOrder(s, "GER", { type: "disembark", fleetId: f.id, province: "y" })).toMatchObject({ ok: false, reason: expect.stringMatching(/landing craft are in use/) });
      s.tick += 49;
      expect(applyOrder(s, "GER", { type: "disembark", fleetId: f.id, province: "y" }).ok).toBe(true);
      expect(f.cargo).toBeUndefined();
    });

    it("sprängda hamnar: en erövrad marinbas är obrukbar i sex veckor, men inte i krigets början", () => {
      const { s } = landState();
      s.provinces.y!.navalBase = 5;
      s.warStart = { "GER-POL": 0 };
      s.tick = 24 * 100;
      captureIfHostile(s, "GER", s.provinces.y!, []);
      expect(canDock(s, "GER", "y")).toBe(false);
      s.tick += PORT_WRECK_DAYS * 24;
      expect(canDock(s, "GER", "y")).toBe(true);
      s.provinces.y!.controller = "POL";
      s.provinces.y!.portWrecked = undefined;
      s.warStart = { "GER-POL": s.tick - 24 * 10 };
      captureIfHostile(s, "GER", s.provinces.y!, []);
      expect(canDock(s, "GER", "y")).toBe(true);
    });

    it("landstigning mot försvarare: strid från havet med straff och kustbombardemang; vinnaren går iland", () => {
      const { s, f } = landState();
      applyOrder(s, "GER", { type: "embark", fleetId: f.id, unitIds: ["g1", "g2"] });
      f.location = "S2";
      const pol = addUnit(s, "p1", "POL", "y");
      pol.strength = 20;
      pol.org = 5;
      expect(applyOrder(s, "GER", { type: "disembark", fleetId: f.id, province: "y" }).ok).toBe(true);
      expect(s.units.g1!.location).toBe("S2");
      expect(s.units.g1!.landing).toEqual({ fleet: f.id });
      expect(f.cargo).toBeUndefined();
      // Flottan kan inte segla iväg medan trupperna landstiger.
      expect(applyOrder(s, "GER", { type: "moveFleet", fleetId: f.id, to: "S1" }).ok).toBe(false);
      step(s);
      const b = s.battles.y!;
      expect(b.attackers).toEqual(["g1", "g2"]);
      const r = battleReport(s, b);
      expect(r.attackers.units[0]!.fire).toBeLessThan(fireAt(s, s.units.g1!, 1) * 0.6);
      expect(r.attackers.bombard).toBeCloseTo((6 + 1) * SHORE_BOMBARD_FACTOR, 5); // slagskeppet och jagarna i zonen
      run(s, 48);
      expect(s.units.p1?.location === "y").toBe(false);
      expect(s.units.g1!.location).toBe("y");
      expect(s.units.g1!.landing).toBeUndefined();
      expect(s.provinces.y!.controller).toBe("GER");
    });

    it("ett anfall som stannar går ombord igen; en sänkt transportflotta tar lasten med sig", () => {
      const { s, f } = landState();
      applyOrder(s, "GER", { type: "embark", fleetId: f.id, unitIds: ["g1"] });
      f.location = "S2";
      const pol = addUnit(s, "p1", "POL", "y");
      pol.strength = 100;
      applyOrder(s, "GER", { type: "disembark", fleetId: f.id, province: "y" });
      s.units.g1!.org = 0.1;
      run(s, 3);
      expect(s.units.g1).toBeUndefined();
      expect(f.cargo?.map((u) => u.id)).toEqual(["g1"]);
      const events: SimEvent[] = [];
      f.ships = f.ships.filter((x) => x.type !== "transport");
      loseExcessCargo(s, f, events);
      expect(f.cargo).toBeUndefined();
      expect(events.some((e) => e.type === "unitDestroyed")).toBe(true);
    });
  });

  describe("sjöslag", () => {
    const sub = { id: "submarine", name: "Submarine Flotilla", short: "SS", role: "submarine" as const, seaAttack: 4, subAttack: 0, convoyAttack: 8, shoreBombard: 0, airAttack: 0, seaDefense: 2, airDefense: 1, detection: 3, visibility: 3, speed: 30, range: 6000, maxOrg: 30, cost: 500, buildDays: 180, manpower: 0.5, oilUse: 0.5 };
    function warState() {
      const s = navalState();
      s.shipTypes!.submarine = sub;
      s.wars = [["GER", "POL"]];
      const ger = Object.values(s.fleets!)[0]!;
      ger.location = "S1";
      const pol = newFleet(s, "POL", "Flota", "S1", "x", [
        { id: "p1", type: "destroyer", name: "Dywizjon 1", strength: 100, org: 30 },
        { id: "p2", type: "destroyer", name: "Dywizjon 2", strength: 100, org: 30 },
      ]);
      return { s, ger, pol };
    }

    it("ubåtar är svåra att upptäcka, slagskepp lätta", () => {
      const { s, ger, pol } = warState();
      const subs = newFleet(s, "POL", "Okręty podwodne", "S1", "x", [{ id: "p3", type: "submarine", name: "Orzeł", strength: 100, org: 30 }]);
      expect(detectChance(s, pol, ger)).toBeGreaterThan(0.3);
      expect(detectChance(s, ger, subs)).toBeLessThan(0.06);
    });

    it("fiender i samma zon upptäcker varandra och slåss; den svagare drar sig tillbaka eller sjunker", () => {
      const { s, ger, pol } = warState();
      const events = run(s, 48);
      expect(events.some((e) => e.type === "seaBattleStarted")).toBe(true);
      expect(events.some((e) => e.type === "seaBattleEnded")).toBe(true);
      const polLeft = s.fleets![pol.id];
      // De polska jagarna sjönk eller drog sig hem mot basen; slagskeppet är bara lätt skadat.
      if (polLeft) expect(polLeft.location === "S1").toBe(false);
      const bb = ger.ships.find((x) => x.id === "s2")!;
      expect(bb.strength).toBeGreaterThan(80);
      expect(bb.experience ?? 0).toBeGreaterThan(0);
    });

    it("en flotta i strid står still; uppdraget i hamn och räder mot starkare tar inte strid", () => {
      const { s, ger, pol } = warState();
      pol.mission = "port";
      ger.mission = "raid"; // de två jagarna är inte hälften så starka … men raid anfaller bara svagare
      s.shipTypes!.destroyer!.seaAttack = 30; // nu är polackerna starkare
      const events = run(s, 72);
      expect(events.some((e) => e.type === "seaBattleStarted")).toBe(false);
      s.shipTypes!.destroyer!.seaAttack = 3;
      ger.mission = "patrol";
      for (let i = 0; i < 200 && !s.seaBattles?.S1; i++) step(s);
      expect(s.seaBattles?.S1).toBeDefined();
      expect(inSeaBattle(s, ger)).toBe(true);
      expect(applyOrder(s, "GER", { type: "moveFleet", fleetId: ger.id, to: "S2" }).ok).toBe(true);
      for (let i = 0; i < 60 && s.seaBattles?.S1; i++) {
        step(s);
        if (s.seaBattles?.S1) expect(ger.location).toBe("S1");
      }
    });

    it("skadade fartyg repareras och återhämtar organisationen i vänlig marinbas", () => {
      const { s, ger } = warState();
      s.wars = [];
      ger.location = "b";
      for (const x of ger.ships) {
        x.strength = 50;
        x.org = 0;
      }
      run(s, 24 * 2);
      for (const x of ger.ships) {
        expect(x.strength).toBeGreaterThan(55);
        expect(x.org).toBeGreaterThan(20);
      }
    });
  });
});

describe("flyget: grund", () => {
  const fighter = { id: "fighter", name: "Fighter Wing", short: "FTR", role: "fighter" as const, airAttack: 8, softAttack: 1, hardAttack: 0.5, navalAttack: 0.5, strategicAttack: 0, airDefense: 6, surfaceDefense: 4, speed: 40, range: 150, maxOrg: 40, cost: 900, buildDays: 2, manpower: 1, oilUse: 1 };
  function airState() {
    const s = makeState();
    s.airTypes = { fighter };
    s.provinces.a!.airBase = 2; // (0, 0)
    s.provinces.b!.airBase = 1; // (80, 0)
    s.provinces.c!.airBase = 4; // (160, 0): 160 km från a
    s.provinces.x!.airBase = 3;
    const w = newWing(s, "GER", "JG 1", "fighter", "a");
    return { s, w };
  }

  it("flygkommandon: order, befälhavare, bonus, befälsgräns, gradnamn och AI", () => {
    const { s, w } = airState();
    const w2 = newWing(s, "GER", "JG 2", "fighter", "a");
    s.leaders = {
      kes: { id: "kes", nation: "GER", name: "Albert Kesselring", rank: 3, skill: 5, traits: ["organiser"], service: "air" },
      gal: { id: "gal", nation: "GER", name: "Adolf Galland", rank: 1, skill: 2, traits: ["fighter_tactics"], service: "air" },
      gud: { id: "gud", nation: "GER", name: "Heinz Guderian", rank: 2, skill: 5, traits: [] },
    };
    expect(applyOrder(s, "POL", { type: "createAirCommand", wingIds: [w.id] }).ok).toBe(false);
    expect(applyOrder(s, "GER", { type: "createAirCommand", wingIds: [w.id, w2.id] }).ok).toBe(true);
    const c = Object.values(s.airCommands!)[0]!;
    expect(c.name).toBe("Luftflotte 1");
    expect(w.command).toBe(c.id);
    expect(applyOrder(s, "GER", { type: "setAirCommander", commandId: c.id, leaderId: "gud" }).ok).toBe(false); // general
    expect(applyOrder(s, "GER", { type: "setAirCommander", commandId: c.id, leaderId: "gal" }).ok).toBe(true);
    w.mission = { type: "air_superiority", target: "b", endTick: 100 };
    expect(airCommandFire(s, w)).toBeCloseTo(1 + 0.1 + 0.1, 5); // skicklighet 2 + jakttaktik
    expect(airCommandFire(s, w2)).toBeCloseTo(1.1, 5); // utan uppdrag: bara skickligheten
    expect(airCommandStrike(s, w2, "ground_support")).toBeCloseTo(1.1, 5);
    // Över gränsen (4 för en flyggruppchef) späds bonusen ut.
    const more = [1, 2, 3, 4, 5, 6].map((i) => newWing(s, "GER", `JG ${i + 2}`, "fighter", "a"));
    expect(applyOrder(s, "GER", { type: "setWingCommand", wingIds: more.map((x) => x.id), commandId: c.id }).ok).toBe(true);
    expect(airCommandFactor(s, c)).toBeCloseTo(0.5, 5);
    expect(airCommandProtection(s, w)).toBeCloseTo(1.05, 5);
    expect(rankTitle(s, s.leaders.kes!)).toBe("Field Marshal");
    s.leaders.dow = { id: "dow", nation: "ENG", name: "Hugh Dowding", rank: 3, skill: 5, traits: [], service: "air" };
    expect(rankTitle(s, s.leaders.dow)).toBe("Marshal of the RAF");
    expect(applyOrder(s, "GER", { type: "setWingCommand", wingIds: [w.id], commandId: null }).ok).toBe(true);
    expect(w.command).toBeUndefined();
    expect(applyOrder(s, "GER", { type: "disbandAirCommand", commandId: c.id }).ok).toBe(true);
    expect(w2.command).toBeUndefined();
    // AI:n grupperar flottiljerna under sina skickligaste befälhavare.
    s.humanNations = ["POL"];
    s.tick = 30 * 24;
    run(s, 2);
    const cmds = Object.values(s.airCommands ?? {}).filter((x) => x.owner === "GER");
    expect(cmds.length).toBe(1); // Kesselring tar alla åtta (gräns 36)
    expect(cmds[0]!.leader).toBe("kes");
    expect(Object.values(s.wings!).every((x) => x.command === cmds[0]!.id)).toBe(true);
  });

  it("ombasering inom räckvidd tar flygtid; inte utom räckhåll, utan bas eller till fientlig bas", () => {
    const { s, w } = airState();
    expect(applyOrder(s, "GER", { type: "rebaseWing", wingId: w.id, to: "x" }).ok).toBe(false); // polsk bas
    expect(applyOrder(s, "GER", { type: "rebaseWing", wingId: w.id, to: "c" }).ok).toBe(false); // 160 km > 150
    expect(applyOrder(s, "GER", { type: "rebaseWing", wingId: w.id, to: "y" }).ok).toBe(false); // ingen bas
    expect(applyOrder(s, "GER", { type: "rebaseWing", wingId: w.id, to: "b" }).ok).toBe(true);
    expect(w.rebase).toEqual({ to: "b", arriveTick: 3 }); // 80 km / 40 km/h + 1 h
    run(s, 2);
    expect(w.base).toBe("a");
    run(s, 1);
    expect(w.base).toBe("b");
    expect(w.rebase).toBeUndefined();
    // Från b når den c.
    expect(applyOrder(s, "GER", { type: "rebaseWing", wingId: w.id, to: "c" }).ok).toBe(true);
  });

  it("organisationen återhämtar sig långsammare på en överfull bas; styrkan lagas dagligen", () => {
    const { s, w } = airState();
    const w2 = newWing(s, "GER", "JG 2", "fighter", "a");
    const w3 = newWing(s, "GER", "JG 3", "fighter", "a");
    expect(baseCapacityFactor(s, "a")).toBeCloseTo(2 / 3, 5);
    for (const x of [w, w2, w3]) {
      x.org = 0;
      x.strength = 50;
    }
    run(s, 1);
    expect(w.org).toBeCloseTo(2 * (2 / 3), 5);
    run(s, 23);
    expect(w.strength).toBeCloseTo(52, 5);
  });

  it("faller basen flyger flottiljen till närmaste vänliga bas", () => {
    const { s, w } = airState();
    s.provinces.a!.controller = "POL";
    const events = run(s, 24);
    expect(w.rebase?.to ?? w.base).toBe("b");
    expect(events.some((e) => e.type === "wingLost")).toBe(false);
  });

  it("flygbaser byggs i produktionen; nya flottiljer ställs på den största basen", () => {
    const { s } = airState();
    s.humanNations = ["GER"];
    economyOf(s, "GER").manpower = 100;
    s.provinces.a!.industry = 20;
    expect(applyOrder(s, "GER", { type: "queueBuilding", kind: "airbase", province: "a" }).ok).toBe(true);
    expect(applyOrder(s, "GER", { type: "queueProduction", unitType: "fighter", count: 1 }).ok).toBe(true);
    const events = run(s, 24 * 120);
    expect(s.provinces.a!.airBase).toBe(3);
    const deployed = events.find((e) => e.type === "wingDeployed");
    expect(deployed && "province" in deployed && deployed.province).toBe("c");
  });
});

describe("flyget: uppdrag och luftstrid", () => {
  const fighter = { id: "fighter", name: "Fighter Wing", short: "FTR", role: "fighter" as const, airAttack: 8, softAttack: 1, hardAttack: 0.5, navalAttack: 0.5, strategicAttack: 0, airDefense: 6, surfaceDefense: 4, speed: 400, range: 300, maxOrg: 40, cost: 900, buildDays: 120, manpower: 1, oilUse: 1 };
  const bomber = { id: "tactical", name: "Bomber Wing", short: "TAC", role: "tactical" as const, airAttack: 1.5, softAttack: 6, hardAttack: 3, navalAttack: 2, strategicAttack: 3, airDefense: 4, surfaceDefense: 8, speed: 380, range: 600, maxOrg: 35, cost: 1300, buildDays: 150, manpower: 1.5, oilUse: 1.5 };
  function warAir() {
    const s = makeState();
    s.airTypes = { fighter, tactical: bomber };
    s.wars = [["GER", "POL"]];
    s.provinces.a!.airBase = 4;
    s.provinces.y!.airBase = 4;
    const bomb = newWing(s, "GER", "KG 1", "tactical", "a");
    const esc = newWing(s, "GER", "JG 1", "fighter", "a");
    const pol = newWing(s, "POL", "Brygada", "fighter", "y");
    return { s, bomb, esc, pol };
  }

  it("uppdrag kräver rätt typ, räckvidd och ett fientligt mål för bombning", () => {
    const { s, bomb, esc } = warAir();
    expect(applyOrder(s, "GER", { type: "airMission", wingId: esc.id, mission: "strategic_bombing", target: "x", days: 5 }).ok).toBe(false); // jakt bombar inte
    expect(applyOrder(s, "GER", { type: "airMission", wingId: bomb.id, mission: "strategic_bombing", target: "b", days: 5 }).ok).toBe(false); // egen provins
    expect(applyOrder(s, "GER", { type: "airMission", wingId: bomb.id, mission: "strategic_bombing", target: "x", days: 50 }).ok).toBe(false); // för länge
    expect(applyOrder(s, "GER", { type: "airMission", wingId: esc.id, mission: "air_superiority", target: "y", days: 5 }).ok).toBe(true);
    expect(esc.mission).toEqual({ type: "air_superiority", target: "y", endTick: 120 });
    esc.base = "c";
    s.provinces.c!.airBase = 1;
    s.provinces.y!.x = 1000; // långt bort
    expect(missionBlocker(s, esc, "air_superiority", "y", 5)).toMatch(/range/);
  });

  it("fientliga flottiljer över samma plats strider; uppdraget slutar efter tiden", () => {
    const { s, bomb, esc, pol } = warAir();
    applyOrder(s, "GER", { type: "airMission", wingId: bomb.id, mission: "ground_support", target: "x", days: 2 });
    applyOrder(s, "GER", { type: "airMission", wingId: esc.id, mission: "escort", target: "x", days: 2 });
    applyOrder(s, "POL", { type: "airMission", wingId: pol.id, mission: "intercept", target: "x", days: 2 });
    const events = run(s, 48);
    expect((s.airLog ?? []).some((r) => r.place === "x" && r.sides.length === 2)).toBe(true);
    const losses = (s.airLog ?? []).flatMap((r) => r.sides.flatMap((x) => x.wings)).reduce((n, w) => n + w.loss, 0);
    expect(losses).toBeGreaterThan(0);
    expect(events.some((e) => e.type === "airMissionEnded")).toBe(true);
    for (const w of Object.values(s.wings!)) expect(w.mission).toBeUndefined();
  });

  it("luftvärn skadar plan över fientlig provins; organisationen sjunker med varje pass", () => {
    const { s, bomb } = warAir();
    s.provinces.x!.aa = 10;
    applyOrder(s, "GER", { type: "airMission", wingId: bomb.id, mission: "ground_support", target: "x", days: 3 });
    const org = bomb.org;
    run(s, 12);
    expect(bomb.strength).toBeLessThan(100);
    expect(bomb.org).toBeLessThan(org);
    expect(s.airLog!.some((r) => (r.aa ?? 0) > 0)).toBe(true);
  });

  it("markstöd utan strid anfaller fiendens divisioner men förintar dem inte", () => {
    const { s, bomb } = warAir();
    const u = addUnit(s, "p1", "POL", "x");
    applyOrder(s, "GER", { type: "airMission", wingId: bomb.id, mission: "ground_support", target: "x", days: 3 });
    run(s, 24 * 3);
    expect(u.strength).toBeLessThan(100);
    expect(u.strength).toBeGreaterThanOrEqual(1);
    expect(s.airLog!.some((r) => r.strikes?.some((x) => x.mission === "ground_support"))).toBe(true);
  });

  it("förbindelser sänker fiendens försörjning; strategisk bombning sänker IC och repareras", () => {
    const { s, bomb } = warAir();
    const u = addUnit(s, "p1", "POL", "x");
    s.supply = { POL: { x: 1, y: 1 } };
    applyOrder(s, "GER", { type: "airMission", wingId: bomb.id, mission: "interdiction", target: "x", days: 1 });
    run(s, 4);
    expect(airSupplyCut(s, u)).toBeGreaterThan(0);
    expect(supplyAt(s, u)).toBeLessThan(1);
    const ic0 = industryAll(s).get("POL")!;
    bomb.mission = undefined;
    bomb.org = 35;
    applyOrder(s, "GER", { type: "airMission", wingId: bomb.id, mission: "strategic_bombing", target: "x", days: 2 });
    run(s, 48);
    const hit = s.provinces.x!.bombed ?? 0;
    expect(hit).toBeGreaterThan(0);
    expect(industryAll(s).get("POL")!).toBeLessThan(ic0);
    run(s, 24 * 10);
    expect(s.provinces.x!.bombed ?? 0).toBeLessThan(hit);
  });

  it("sjöanfall träffar fartyg i hamn; hangarfartygens plan slår först i sjöslag", () => {
    const { s, bomb } = warAir();
    s.shipTypes = {
      battleship: { id: "battleship", name: "Battleship", short: "BB", role: "capital", seaAttack: 18, subAttack: 0, convoyAttack: 2, shoreBombard: 6, airAttack: 4, seaDefense: 20, airDefense: 8, detection: 4, visibility: 30, speed: 30, range: 3000, maxOrg: 40, cost: 4500, buildDays: 720, manpower: 2, oilUse: 4 },
    };
    s.fleets = {};
    const f = newFleet(s, "POL", "Flota", "x", "x", [{ id: "s1", type: "battleship", name: "Pancernik", strength: 100, org: 40 }]);
    applyOrder(s, "GER", { type: "airMission", wingId: bomb.id, mission: "naval_strike", target: "x", days: 2 });
    run(s, 24);
    expect(f.ships[0]!.strength).toBeLessThan(100);
    expect(s.airLog!.some((r) => r.strikes?.some((x) => x.mission === "naval_strike"))).toBe(true);
    expect(CARRIER_STRIKE).toBeGreaterThan(0);
  });

  it("luftvärn och radar byggs i produktionen", () => {
    const s = makeState();
    s.provinces.a!.industry = 20;
    expect(applyOrder(s, "GER", { type: "queueBuilding", kind: "aa", province: "a" }).ok).toBe(true);
    expect(applyOrder(s, "GER", { type: "queueBuilding", kind: "radar", province: "a" }).ok).toBe(true);
    run(s, 24 * 60);
    expect(s.provinces.a!.aa).toBe(1);
    expect(s.provinces.a!.radar).toBe(1);
  });
});

describe("flyget: AI", () => {
  const fighter = { id: "fighter", name: "Fighter Wing", short: "FTR", role: "fighter" as const, airAttack: 8, softAttack: 1, hardAttack: 0.5, navalAttack: 0.5, strategicAttack: 0, airDefense: 6, surfaceDefense: 4, speed: 400, range: 300, maxOrg: 40, cost: 900, buildDays: 120, manpower: 1, oilUse: 1 };
  const cas = { id: "cas", name: "Dive Bomber Wing", short: "CAS", role: "cas" as const, airAttack: 1, softAttack: 8, hardAttack: 6, navalAttack: 3, strategicAttack: 0, airDefense: 2, surfaceDefense: 6, speed: 330, range: 300, maxOrg: 35, cost: 900, buildDays: 120, manpower: 1, oilUse: 1 };
  function aiAir() {
    const s = makeState();
    s.humanNations = ["SWE"];
    s.airTypes = { fighter, cas };
    s.wars = [["GER", "POL"]];
    s.provinces.a!.airBase = 4;
    s.provinces.y!.airBase = 4;
    const stuka = newWing(s, "GER", "StG 1", "cas", "a");
    const jg = newWing(s, "GER", "JG 1", "fighter", "a");
    const pol = newWing(s, "POL", "Brygada", "fighter", "y");
    s.tick = 7;
    return { s, stuka, jg, pol };
  }

  it("störtbombare ger markstöd i striden, jakten tar luftöverlägsenhet där", () => {
    const { s, stuka, jg } = aiAir();
    addUnit(s, "g1", "GER", "b");
    addUnit(s, "p1", "POL", "x");
    s.battles = { x: { province: "x", attackers: ["g1"], defenders: ["p1"], startedTick: 0 } };
    runAirAI(s);
    expect(stuka.mission?.type).toBe("ground_support");
    expect(stuka.mission?.target).toBe("x");
    expect(jg.mission?.type).toBe("air_superiority");
  });

  it("jakten avvärjer fiendens bombare över eget land; i fred inga uppdrag", () => {
    const { s, jg, pol } = aiAir();
    const polCas = newWing(s, "POL", "Karaś", "cas", "y");
    polCas.mission = { type: "ground_support", target: "b", endTick: 100 };
    runAirAI(s);
    expect(jg.mission?.type).toBe("intercept");
    expect(jg.mission?.target).toBe("b");
    const cover = airCover(s, "GER", ["b"]).get("b")!;
    expect(cover.own).toBeGreaterThan(0);
    expect(cover.enemy).toBeGreaterThan(0); // polsk jakt når b
    s.wars = [];
    s.tick += 24;
    runAirAI(s);
    expect(jg.mission).toBeUndefined();
    expect(pol.mission).toBeUndefined();
  });
});

describe("fallskärmsjägare", () => {
  const transport = { id: "transport_plane", name: "Air Transport Wing", short: "TRA", role: "transport" as const, airAttack: 0, softAttack: 0, hardAttack: 0, navalAttack: 0, strategicAttack: 0, airDefense: 2, surfaceDefense: 3, speed: 280, range: 1500, maxOrg: 30, cost: 700, buildDays: 90, manpower: 0.5, oilUse: 1, capacity: 1 };
  function paraState() {
    const s = makeState();
    s.unitTypes.paratrooper = { ...s.unitTypes.infantry!, id: "paratrooper", name: "Paratrooper Division", symbol: "paratrooper", airborne: true };
    s.airTypes = { transport_plane: transport };
    s.wars = [["GER", "POL"]];
    s.provinces.a!.airBase = 2;
    const w = newWing(s, "GER", "KGzbV 1", "transport_plane", "a");
    const u = addUnit(s, "fj", "GER", "a");
    u.type = "paratrooper";
    return { s, w, u };
  }

  it("hoppar över en tom fientlig provins och tar den", () => {
    const { s, u, w } = paraState();
    expect(paradropBlocker(s, u, "y")).toBeNull();
    const org = w.org;
    expect(applyOrder(s, "GER", { type: "paradrop", unitId: "fj", target: "y" }).ok).toBe(true);
    expect(applyOrder(s, "GER", { type: "move", unitId: "fj", target: "b" }).ok).toBe(false); // ombord
    const events = run(s, 6);
    expect(u.location).toBe("y");
    expect(s.provinces.y!.controller).toBe("GER");
    expect(u.org).toBeLessThan(45); // landar med halv organisation
    expect(supplyAt(s, u)).toBeGreaterThanOrEqual(0.5); // luftburen försörjning
    expect(w.org).toBeLessThan(org);
    expect(events.some((e) => e.type === "airdropLanded")).toBe(true);
  });

  it("inte där fienden står, inte utan transportplan, inte för vanligt infanteri; halt avbryter", () => {
    const { s, u, w } = paraState();
    addUnit(s, "p1", "POL", "x");
    expect(paradropBlocker(s, u, "x")).toMatch(/enemy troops/);
    const inf = addUnit(s, "inf", "GER", "a");
    expect(paradropBlocker(s, inf, "y")).toMatch(/paratrooper/);
    applyOrder(s, "GER", { type: "paradrop", unitId: "fj", target: "y" });
    expect(u.airdrop).toBeDefined();
    applyOrder(s, "GER", { type: "halt", unitId: "fj" });
    expect(u.airdrop).toBeUndefined();
    w.base = "b";
    expect(paradropBlocker(s, u, "y")).toMatch(/transport/);
  });

  it("AI:n släpper fallskärmsjägare bakom fronten", () => {
    const { s, u } = paraState();
    s.humanNations = ["SWE"];
    addUnit(s, "g1", "GER", "b");
    s.tick = 8;
    runParadropAI(s);
    expect(u.airdrop?.target).toBe("x");
  });
});

describe("samordnad ankomst", () => {
  it("närmare divisioner väntar så att alla når målet samtidigt; halt nollställer", () => {
    const s = makeState();
    const far = addUnit(s, "far", "GER", "a");
    const near = addUnit(s, "near", "GER", "b");
    const pf = findPath(s, far, "c")!, pn = findPath(s, near, "c")!;
    const arrive = Math.ceil(Math.max(pathHours(s, far, pf), pathHours(s, near, pn)));
    applyOrder(s, "GER", { type: "move", unitId: "far", target: "c", arriveTick: arrive });
    applyOrder(s, "GER", { type: "move", unitId: "near", target: "c", arriveTick: arrive });
    expect(near.waitUntil).toBeGreaterThan(0);
    const at: Record<string, number> = {};
    for (let h = 0; h < 200 && Object.keys(at).length < 2; h++) {
      run(s, 1);
      for (const u of [far, near]) if (u.location === "c" && at[u.id] === undefined) at[u.id] = s.tick;
    }
    expect(Math.abs(at.far! - at.near!)).toBeLessThanOrEqual(1);
    applyOrder(s, "GER", { type: "move", unitId: "near", target: "a", arriveTick: s.tick + 500 });
    expect(near.waitUntil).toBeDefined();
    applyOrder(s, "GER", { type: "halt", unitId: "near" });
    expect(near.waitUntil).toBeUndefined();
  });
});

describe("forskning 2.0: generationer och doktrinval", () => {
  function gen(s: GameState) {
    for (const p of Object.values(s.provinces)) if (p.owner === "GER") p.industry = 15; // GER 45 IC
    s.nations.GER!.capital = "a";
    s.technologies = {
      inf36: { id: "inf36", name: "Infantry 1936", area: "infantry", year: 1936, days: 5, requires: [], model: true, effects: [{ units: ["infantry"], soft_attack: 50 }] },
      inf39: { id: "inf39", name: "Infantry 1939", area: "infantry", year: 1939, days: 5, requires: ["inf36"], model: true, effects: [{ units: ["infantry"], soft_attack: 50 }] },
      mob: { id: "mob", name: "Mobile Warfare", area: "land_doctrine", year: 1936, days: 5, requires: [], line: "Mobile", exclusive: "school", effects: [{ units: "all", org: 5 }] },
      mob2: { id: "mob2", name: "Blitzkrieg", area: "land_doctrine", year: 1937, days: 5, requires: ["mob"], line: "Mobile", effects: [{ units: "all", org: 5 }] },
      mass: { id: "mass", name: "Mass Assault", area: "land_doctrine", year: 1936, days: 5, requires: [], line: "Mass", exclusive: "school", effects: [{ manpower: 5 }] },
      mass2: { id: "mass2", name: "Deep Battle", area: "land_doctrine", year: 1937, days: 5, requires: ["mass"], line: "Mass", effects: [{ manpower: 5 }] },
    };
    s.research = { GER: { done: ["inf36"], active: [], queue: [], progress: {} } };
  }

  it("ny generation: gamla divisioner behåller modellen och uppgraderas mot IC, nya får den direkt", () => {
    const s = makeState();
    gen(s);
    const old = addUnit(s, "g1", "GER", "a");
    s.supply = { GER: { a: 1, b: 1, c: 1 } };
    expect(modelOf(s, old)).toBe(1);
    const sa1 = statsOf(s, old).softAttack;
    applyOrder(s, "GER", { type: "queueResearch", tech: "inf39" });
    run(s, 24 * 10);
    expect(s.research!.GER!.done).toContain("inf39");
    expect(nationModel(s, "GER", "infantry")).toBe(2);
    // Den gamla divisionen fick behålla nivå 1 när tekniken blev klar …
    const fresh = addUnit(s, "g2", "GER", "a");
    expect(modelOf(s, fresh)).toBe(2);
    expect(statsOf(s, fresh).softAttack).toBeGreaterThan(sa1);
    // … och uppgraderas sedan mot IC (minst 15 dagar).
    s.supply = { GER: { a: 1, b: 1, c: 1 } };
    let rest = 0;
    for (let d = 0; d < 20; d++) rest = runUpgrades(s, "GER", 45, 45);
    expect(rest).toBe(45); // inget kvar att uppgradera
    expect(old.model).toBeUndefined();
    expect(modelOf(s, old)).toBe(2);
  });

  it("doktrinskolor utesluter varandra när en har påbörjats", () => {
    const s = makeState();
    gen(s);
    expect(applyOrder(s, "GER", { type: "queueResearch", tech: "mob" }).ok).toBe(true);
    expect(researchBlocker(s, "GER", "mass")).toMatch(/Ruled out/);
    expect(exclusiveChoice(s, "GER", s.technologies!.mass2!)).toBe("mob");
    run(s, 24 * 10);
    expect(s.research!.GER!.done).toContain("mob");
    expect(applyOrder(s, "GER", { type: "queueResearch", tech: "mass" }).ok).toBe(false);
    expect(applyOrder(s, "GER", { type: "queueResearch", tech: "mob2" }).ok).toBe(true);
  });
});

describe("väder", () => {
  it("klimatzoner efter läge och terräng", () => {
    expect(climateAt(55.7, 37.6, 0)).toBe("continental"); // Moskva
    expect(climateAt(48.9, 2.3, 0)).toBe("temperate"); // Paris
    expect(climateAt(41.9, 12.5, 0)).toBe("mediterranean"); // Rom
    expect(climateAt(30, 31, 0.8)).toBe("desert");
    expect(climateAt(22.5, 88.3, 0)).toBe("monsoon"); // Calcutta
    expect(climateAt(69, 33, 0)).toBe("polar"); // Murmansk
  });

  it("lera och snöstorm gör marschen långsammare och anfallet svagare; storm håller flyget på marken", () => {
    const s = makeState();
    for (const p of Object.values(s.provinces)) Object.assign(p, { lat: 52, lon: 20 });
    const region = regionOf(s.provinces.a)!;
    s.weather = { [region]: { climate: "continental", weather: "clear", wet: 0, snow: 0 } };
    expect(weatherMoveFactor(s, s.provinces.b!)).toBe(1);
    expect(weatherAttackFactor(s, "b")).toBe(1);
    s.weather[region] = { climate: "continental", weather: "rain", wet: 8, snow: 0 };
    expect(groundOf(s.weather[region]!)).toBe("mud");
    expect(weatherMoveFactor(s, s.provinces.b!)).toBeCloseTo(1.2 * 1.6);
    expect(weatherAttackFactor(s, "b")).toBeCloseTo(0.9 * 0.8);
    expect(weatherAirFactor(s, "b")).toBe(0.5);
    s.weather[region] = { climate: "continental", weather: "blizzard", wet: 0, snow: 6, cold: true };
    expect(weatherAirFactor(s, "b")).toBe(0);
    expect(harshWinter(s, "b")).toBe(true);
  });

  it("dagligt väder är deterministiskt och följer årstiden", () => {
    const run = () => {
      const s = makeState();
      for (const p of Object.values(s.provinces)) Object.assign(p, { lat: 55, lon: 37 });
      s.startDate = "1940-01-01";
      updateWeather(s);
      return JSON.stringify(s.weather);
    };
    expect(run()).toBe(run());
    const w = JSON.parse(run()) as Record<string, { cold?: boolean; snow: number }>;
    expect(Object.values(w)[0]!.cold).toBe(true);
  });
});

describe("underrättelser (krigsdimma)", () => {
  function setup() {
    const s = makeState();
    addUnit(s, "g1", "GER", "b");
    addUnit(s, "p1", "POL", "x"); // granne till tyskt land: kontakt
    addUnit(s, "p2", "POL", "y"); // ett steg bakom kontakten
    return s;
  }

  it("utan kodknäckningsövertag: kontakt ger typ men inte namn eller styrka, bakom fronten syns inget", () => {
    const s = setup();
    const v = visionOf(s, "GER");
    expect(landLevel(s, v, "POL", "x")).toBe(2);
    expect(landLevel(s, v, "POL", "y")).toBe(0);
    const view = fogView(s, "GER", v);
    expect(view.units.g1).toBe(s.units.g1); // egna helt
    expect(view.units.p1!.name).toBe("");
    expect(view.units.p1!.seen).toBe(2);
    expect(view.units.p1!.type).toBe("infantry");
    expect(view.units.p2).toBeUndefined();
    expect(view.sightings).toEqual([]);
  });

  it("kodknäckning ger detaljer vid fronten, observationer bakom den och överraskning i strid", () => {
    const s = setup();
    s.technologies = { code: { id: "code", name: "Code", area: "electronics", year: 1939, days: 10, requires: [], effects: [{ decryption: 2 }] } };
    s.research = { GER: { done: ["code"], active: [], queue: [], progress: {} } } as unknown as GameState["research"];
    expect(cryptoAdvantage(s, "GER", "POL")).toBe(2);
    const view = fogView(s, "GER");
    expect(view.units.p1!.seen).toBe(3);
    expect(view.units.p1!.name).toBe("p1");
    expect(view.units.p2).toBeUndefined();
    expect(view.sightings).toEqual([{ place: "y", owner: "POL", kind: "land", size: "few" }]);
    expect(surpriseFactor(s, "GER", "POL")).toBeCloseTo(1.06);
    expect(surpriseFactor(s, "POL", "GER")).toBe(1);
  });
});

describe("diplomati 2.0: relationer, aggressivitet och poäng", () => {
  function setup() {
    const s = makeState();
    s.factions = [{ id: "axis", name: "Axis", leader: "GER", members: ["GER"], color: "#555555" }];
    s.neutrality = { GER: 10, POL: 50, SWE: 50 };
    s.lean = { POL: "axis" };
    s.humanNations = ["GER"];
    initRelations(s);
    return s;
  }

  it("utgångsläge ur lutning; inbjudan kräver mer än samma lutning", () => {
    const s = setup();
    expect(relationOf(s, "GER", "POL")).toBe(60);
    expect(relationOf(s, "GER", "SWE")).toBe(0);
    const e = evaluate(s, { id: "x", kind: "invite", from: "GER", to: "POL", faction: "axis", createdTick: 0, expiresTick: 1 });
    expect(e.accept).toBe(false); // −50 + 30 + 40 − 20 = 0
    expect(e.reasons.map((r) => r.text)).toContain("Relation +60");
  });

  it("påverkan höjer relationen och kostar poäng; sedan går inbjudan igenom", () => {
    const s = setup();
    s.diploPoints = { GER: 100, POL: 0, SWE: 0 };
    expect(applyOrder(s, "GER", { type: "influence", target: "POL" }).ok).toBe(true);
    expect(relationOf(s, "GER", "POL")).toBe(85);
    expect(diploPointsOf(s, "GER")).toBe(85);
    // Väntan en vecka innan man kontaktar samma land igen.
    expect(applyOrder(s, "GER", { type: "influence", target: "POL" }).ok).toBe(false);
    expect(applyOrder(s, "GER", { type: "inviteFaction", target: "POL" }).ok).toBe(false);
    s.tick += 7 * 24;
    expect(applyOrder(s, "GER", { type: "inviteFaction", target: "POL" }).ok).toBe(true);
    expect(s.factions![0]!.members).toEqual(["GER", "POL"]);
    expect(relationOf(s, "GER", "POL")).toBe(95); // +10 för ett accepterat förslag
  });

  it("krigsförklaring utan krigsorsak: aggressivitet och sämre relationer", () => {
    const s = setup();
    applyOrder(s, "GER", { type: "declareWar", target: "SWE" });
    expect(belligerenceOf(s, "GER")).toBe(20);
    expect(relationOf(s, "GER", "SWE")).toBe(-150);
    expect(relationOf(s, "GER", "POL")).toBeLessThan(60);
  });

  it("ny allians mellan två länder utan fraktion", () => {
    const s = setup();
    s.factions = [];
    s.diploPoints = { GER: 100, POL: 0, SWE: 0 };
    s.lean = {};
    for (const t of ["SWE"]) s.relations![["GER", t].sort().join("|")] = 200;
    expect(applyOrder(s, "GER", { type: "offerAlliance", target: "SWE" }).ok).toBe(true);
    expect(s.factions![0]!.members).toEqual(["GER", "SWE"]);
    expect(s.factions![0]!.leader).toBe("GER");
  });
});

describe("diplomati 2.0: anspråk, krav och lydstater", () => {
  function setup() {
    const s = makeState();
    s.factions = [{ id: "axis", name: "Axis", leader: "GER", members: ["GER"], color: "#555555" }];
    s.neutrality = { GER: 10, POL: 50, SWE: 50 };
    s.humanNations = ["GER"];
    for (const p of Object.values(s.provinces)) p.core = p.owner;
    s.provinces.x!.claims = ["GER"];
    s.economy = { GER: { ic: 100 }, POL: { ic: 20 }, SWE: { ic: 20 } } as unknown as GameState["economy"];
    initRelations(s);
    s.diploPoints = { GER: 100, POL: 0, SWE: 0 };
    return s;
  }

  it("ett krav på anspråk: ja ger land och aggressivitet", () => {
    const s = setup();
    expect(claimableProvinces(s, "GER", "POL")).toEqual(["x"]);
    expect(claimableProvinces(s, "GER", "SWE")).toEqual([]);
    // Ett fredligt land som förlorar en liten del ger efter för en mycket starkare granne.
    s.neutrality!.POL = 90;
    s.provinces.y!.victoryPoints = 3;
    expect(applyOrder(s, "GER", { type: "demandTerritory", target: "SWE" }).ok).toBe(false);
    const r = applyOrder(s, "GER", { type: "demandTerritory", target: "POL" });
    expect(r.ok).toBe(true);
    const ans = r.ok ? r.events?.find((e) => e.type === "diploAnswered") : undefined;
    expect(ans && ans.type === "diploAnswered" && ans.accepted).toBe(true); // stark granne, ingen beskyddare
    expect(s.provinces.x!.owner).toBe("GER");
    expect(belligerenceOf(s, "GER")).toBe(10);
  });

  it("ett avvisat krav ger casus belli", () => {
    const s = setup();
    s.guarantees = [["SWE", "POL"]];
    s.economy!.SWE!.ic = 100;
    applyOrder(s, "GER", { type: "demandTerritory", target: "POL" });
    expect(s.provinces.x!.owner).toBe("POL");
    expect(s.casusBelli).toEqual([["GER", "POL"]]);
  });

  it("lydstat genom fred: följer herren i krig, ger passage och tribut, kan släppas fri", () => {
    const s = setup();
    s.humanNations = ["GER", "POL", "SWE"];
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    s.provinces.x!.controller = "GER";
    signPeace(s, { from: "GER", to: "POL", demands: ["x"], concessions: [], puppet: true }, []);
    expect(s.puppets).toEqual({ POL: "GER" });
    expect(s.factions![0]!.members).toEqual(["GER", "POL"]);
    expect(hasAccess(s, "GER", "POL") && hasAccess(s, "POL", "GER")).toBe(true);
    expect(applyOrder(s, "POL", { type: "declareWar", target: "SWE" }).ok).toBe(false);
    // Anfaller någon herren hamnar lydstaten också i krig.
    s.neutrality!.SWE = 0;
    applyOrder(s, "SWE", { type: "declareWar", target: "GER" });
    expect(atWar(s, "POL", "SWE")).toBe(true);
    // Fred med herren gäller lydstaten.
    signPeace(s, { from: "SWE", to: "GER", demands: [], concessions: [] }, []);
    expect(atWar(s, "POL", "SWE")).toBe(false);
    // Tribut.
    const prod = new Map([["POL", { coal: 10, ore: 0, oil: 0, rare: 0 }]]);
    applyTribute(s, prod as never);
    expect(prod.get("POL")!.coal).toBe(8);
    expect(prod.get("GER")!.coal).toBe(2);
    expect(applyOrder(s, "GER", { type: "releasePuppet", target: "POL" }).ok).toBe(true);
    expect(s.puppets).toEqual({});
    expect(s.factions![0]!.members).toEqual(["GER"]);
  });

  it("befrielse återskapar en utplånad nation som lydstat", () => {
    const s = setup();
    for (const id of ["x", "y"]) s.provinces[id]!.owner = s.provinces[id]!.controller = "GER";
    s.capitulated = ["POL"];
    expect(liberatable(s, "GER")).toEqual(["POL"]);
    expect(applyOrder(s, "GER", { type: "liberate", target: "POL" }).ok).toBe(true);
    expect(s.capitulated).toEqual([]);
    expect(s.provinces.y!.owner).toBe("POL");
    expect(s.puppets).toEqual({ POL: "GER" });
  });
});

describe("underrättelser om byggen: senast känt läge", () => {
  it("offentligt vid start, verkligt vid kontakt, minne efteråt; radar aldrig offentlig", () => {
    const s = makeState();
    s.provinces.y!.fort = 2;
    s.provinces.y!.radar = 1;
    initPublicBuildings(s);
    expect(s.publicBuildings).toEqual({ y: { fort: 2 } });
    // Tyskland ser inte y (bara x, som gränsar till b).
    let v = visionOf(s, "GER");
    expect(v.dist.get("y")).not.toBe(0);
    expect(knownBuildingsAt(s, v, s.provinces.y!)).toEqual({ fort: 2, tick: 0 });
    // Polen bygger ut i hemlighet.
    s.provinces.y!.fort = 5;
    expect(knownBuildingsAt(s, v, s.provinces.y!).fort).toBe(2);
    // Kontakt (en tysk division i x ser grannen y): verkligt läge, som minns.
    addUnit(s, "g1", "GER", "x");
    s.wars = [["GER", "POL"]];
    s.tick = 100;
    v = visionOf(s, "GER");
    expect(knownBuildingsAt(s, v, s.provinces.y!)).toEqual({ fort: 5, radar: 1 });
    rememberBuildings(s, v);
    delete s.units.g1;
    s.tick = 200;
    s.provinces.y!.fort = 7;
    v = visionOf(s, "GER");
    expect(knownBuildingsAt(s, v, s.provinces.y!)).toEqual({ fort: 5, radar: 1, tick: 100 });
    // Egna provinser syns alltid som de är.
    expect(knownBuildingsAt(s, v, s.provinces.a!).tick).toBeUndefined();
  });
});

describe("diplomati 2.0: expeditionsstyrkor, militär kontroll och ritningar", () => {
  function setup() {
    const s = makeState();
    s.nations.ITA = { tag: "ITA", name: "Italy", color: "#3a7a3a", capital: "y" } as GameState["nations"][string];
    s.factions = [{ id: "axis", name: "Axis", leader: "GER", members: ["GER", "ITA"], color: "#555555" }];
    s.neutrality = { GER: 10, POL: 50, ITA: 20 };
    s.humanNations = ["GER"];
    initRelations(s);
    s.diploPoints = { GER: 100, ITA: 100, POL: 0 };
    return s;
  }

  it("lånar ut och kallar hem divisioner; lånet upphör när alliansen gör det", () => {
    const s = setup();
    addUnit(s, "g1", "GER", "a");
    expect(applyOrder(s, "GER", { type: "lendUnits", unitIds: ["g1"], to: "POL" }).ok).toBe(false);
    expect(applyOrder(s, "GER", { type: "lendUnits", unitIds: ["g1"], to: "ITA" }).ok).toBe(true);
    expect(s.units.g1!.owner).toBe("ITA");
    expect(s.units.g1!.lentFrom).toBe("GER");
    expect(applyOrder(s, "ITA", { type: "lendUnits", unitIds: ["g1"], to: "GER" }).ok).toBe(false);
    expect(applyOrder(s, "GER", { type: "recallUnits", unitIds: ["g1"] }).ok).toBe(true);
    expect(s.units.g1!.owner).toBe("GER");
    applyOrder(s, "GER", { type: "lendUnits", unitIds: ["g1"], to: "ITA" });
    s.factions![0]!.members = ["GER"];
    dailyCooperation(s, []);
    expect(s.units.g1!.owner).toBe("GER");
    expect(s.units.g1!.lentFrom).toBeUndefined();
  });

  it("militär kontroll: ledaren styr en AI-medlems divisioner, AI:n släpper dem", () => {
    const s = setup();
    addUnit(s, "i1", "ITA", "b");
    expect(applyOrder(s, "GER", { type: "move", unitId: "i1", target: "a" }).ok).toBe(false);
    expect(applyOrder(s, "GER", { type: "takeControl", target: "ITA" }).ok).toBe(true);
    expect(militaryAI(s, "ITA")).toBe(false);
    expect(applyOrder(s, "GER", { type: "move", unitId: "i1", target: "a" }).ok).toBe(true);
    // Italien får en spelare: kontrollen upphör.
    s.humanNations = ["GER", "ITA"];
    dailyCooperation(s, []);
    expect(s.militaryControl).toEqual({});
    expect(applyOrder(s, "GER", { type: "takeControl", target: "ITA" }).ok).toBe(false);
  });

  it("ritningar: ge direkt, eller be om en och få ja av en god allierad", () => {
    const s = setup();
    const tech = (id: string, requires: string[] = []) => ({ id, name: id, area: "industry", year: 1938, days: 100, requires, effects: [] });
    s.technologies = { t1: tech("t1"), t2: tech("t2", ["t1"]) } as unknown as GameState["technologies"];
    s.research = { GER: { done: ["t1", "t2"], active: [], queue: [], progress: {} }, ITA: { done: [], active: [], queue: [], progress: {} } };
    expect(applyOrder(s, "GER", { type: "giveBlueprint", target: "ITA", tech: "t2" }).ok).toBe(false); // kräver t1
    expect(applyOrder(s, "GER", { type: "giveBlueprint", target: "ITA", tech: "t1" }).ok).toBe(true);
    expect(s.research.ITA!.done).toEqual(["t1"]);
    expect(s.diploPoints!.GER).toBe(90);
    s.humanNations = ["ITA"]; // en AI-giver svarar direkt
    const r = applyOrder(s, "ITA", { type: "requestBlueprint", target: "GER", tech: "t2" });
    expect(r.ok).toBe(true);
    expect(s.research.ITA!.done).toEqual(["t1", "t2"]);
  });
});

describe("logistik: strategisk omgruppering, spårvidd och evakuering", () => {
  it("tåget: kö efter kapacitet, lastning, resa utanför kartan och framkomst", () => {
    const s = makeState();
    for (const id of ["g1", "g2", "g3"]) addUnit(s, id, "GER", "a");
    expect(applyOrder(s, "GER", { type: "railMove", unitId: "g1", target: "x" }).ok).toBe(false); // inte vår provins
    for (const id of ["g1", "g2", "g3"]) expect(applyOrder(s, "GER", { type: "railMove", unitId: id, target: "c" }).ok).toBe(true);
    expect(railCapacity(s, "GER")).toBe(2);
    runRailways(s, []);
    expect(s.units.g1!.rail!.departTick).toBe(s.tick + LOAD_HOURS);
    expect(s.units.g3!.rail!.departTick).toBeUndefined(); // väntar på tåg
    s.tick += LOAD_HOURS;
    runRailways(s, []);
    expect(s.units.g1).toBeUndefined();
    expect(s.railTransit!.g1!.to).toBe("c");
    expect(s.units.g3!.rail!.departTick).toBeUndefined(); // båda platserna rullar
    const arrive = s.railTransit!.g1!.arriveTick;
    s.tick = arrive;
    const ev: SimEvent[] = [];
    runRailways(s, ev);
    expect(s.units.g1!.location).toBe("c");
    expect(s.units.g1!.org).toBe(36);
    expect(ev.some((e) => e.type === "railArrived")).toBe(true);
    expect(s.units.g3!.rail!.departTick).toBe(s.tick + LOAD_HOURS); // nu finns plats
  });

  it("spårvidd: ockuperad bred spårvidd byggs om utifrån, en provins i taget", () => {
    const s = makeState();
    s.nations.POL!.gauge = "broad";
    s.provinces.x!.gauge = "broad";
    s.provinces.y!.gauge = "broad";
    for (const id of ["x", "y"]) s.provinces[id]!.controller = "GER";
    expect(gaugeMismatch(s, s.provinces.x!, "GER")).toBe(true);
    for (let d = 0; d < REGAUGE_DAYS - 1; d++) runRegauging(s);
    expect(s.provinces.x!.gauge).toBe("broad");
    expect(s.regauge!.y).toBeUndefined(); // y gränsar bara till x, som ännu har fel spårvidd
    runRegauging(s);
    expect(s.provinces.x!.gauge).toBeUndefined();
    runRegauging(s);
    expect(s.regauge!.y!.progress).toBeCloseTo(1 / REGAUGE_DAYS);
  });

  it("evakuering: beredskapen följer planekonomi, auktoritärt styre och missnöje", () => {
    const s = makeState();
    s.provinces.a!.industry = 5.5;
    expect(evacuationBlocker(s, "GER", "a", "c")).toMatch(/planned economy/); // inga reglage alls
    s.policies = {
      GER: { democratic: 5, political_left: -5, hawk_dove: 0, interventionism: 0, free_market: 5, standing_army: 0 },
      SWE: { democratic: -4, political_left: 0, hawk_dove: 0, interventionism: 0, free_market: -2, standing_army: 0 },
    };
    const sov = evacuationReadiness(s, "GER");
    expect(sov.possible).toBe(true);
    expect(sov.speed).toBeGreaterThan(1.3);
    expect(evacuationReadiness(s, "SWE").possible).toBe(false);
    s.economy.GER = { ...emptyEconomy(), dissent: 50 };
    expect(evacuationReadiness(s, "GER").possible).toBe(false); // greppet har släppt
    s.economy.GER.dissent = 0;
    s.nations.GER!.evacuationSpeed = 1.15; // evakueringsrådet
    expect(evacuationReadiness(s, "GER").speed).toBeCloseTo(sov.speed * 1.15);
  });

  it("evakuering: nedmontering, förlust på vägen och gradvis omstart", () => {
    const s = makeState();
    s.policies = { GER: { democratic: 5, political_left: -5, hawk_dove: 0, interventionism: 0, free_market: 5, standing_army: 0 } };
    const r = evacuationReadiness(s, "GER");
    s.provinces.a!.industry = 5.5;
    s.provinces.c!.industry = 1;
    expect(applyOrder(s, "GER", { type: "evacuateIndustry", province: "a", to: "c" }).ok).toBe(true);
    expect(railUsed(s, "GER")).toBe(1);
    for (let d = 0; d < Math.ceil(DISMANTLE_DAYS / r.speed) + 1; d++) {
      s.tick += 24;
      runEvacuations(s, []);
    }
    expect(s.provinces.a!.industry).toBeCloseTo(0.5);
    expect(railUsed(s, "GER")).toBe(0);
    for (let d = 0; d < Math.ceil(RESTART_DAYS / r.speed) + 5; d++) {
      s.tick += 24;
      runEvacuations(s, []);
    }
    expect(s.provinces.c!.industry).toBeCloseTo(1 + 5 * (1 - r.loss), 1);
    expect(s.evacuations).toEqual([]);
  });

  it("evakuering: det som inte hunnit monteras ned går förlorat när provinsen faller", () => {
    const s = makeState();
    s.policies = { GER: { democratic: 5, political_left: -5, hawk_dove: 0, interventionism: 0, free_market: 5, standing_army: 0 } };
    const r = evacuationReadiness(s, "GER");
    s.provinces.a!.industry = 5.5;
    applyOrder(s, "GER", { type: "evacuateIndustry", province: "a", to: "c" });
    s.tick += 24;
    runEvacuations(s, []);
    s.provinces.a!.controller = "POL";
    const ev: SimEvent[] = [];
    s.tick += 24;
    runEvacuations(s, ev);
    expect(ev.some((e) => e.type === "evacuationLost")).toBe(true);
    expect(s.provinces.a!.industry).toBeCloseTo(5.5 - 5 / (DISMANTLE_DAYS / r.speed), 2);
  });
});

describe("handel mellan spelare och dold ekonomi", () => {
  it("förslag till en spelare går som förfrågan med eget pris; ja ger avtalet", () => {
    const s = makeState();
    s.humanNations = ["GER", "SWE"];
    s.wars = [];
    const r = applyOrder(s, "GER", { type: "proposeTrade", partner: "SWE", resource: "ore", amount: 10, buy: true, price: 0.5 });
    expect(r.ok).toBe(true);
    const req = s.diploRequests!.find((x) => x.kind === "trade")!;
    expect(req.trade).toEqual({ resource: "ore", amount: 10, buy: true, price: 0.5 });
    expect(applyOrder(s, "SWE", { type: "respondDiplo", requestId: req.id, accept: true }).ok).toBe(true);
    expect(s.trades).toEqual([expect.objectContaining({ exporter: "SWE", importer: "GER", resource: "ore", amount: 10, price: 0.5 })]);
  });

  it("andras ekonomi och forskning är dolda utom för allierade och vid kodknäckningsövertag", () => {
    const s = makeState();
    const econ = (ic: number) => ({ queue: [{ id: "q" }], ic, stock: { oil: 100 }, reinforce: 0, production: 0, unused: 0, reinforceFunding: 1, nextItem: 1, built: {} });
    s.economy = { GER: econ(165.4), POL: econ(30.2) } as unknown as GameState["economy"];
    s.research = { POL: { done: ["t1"], active: ["t2"], queue: [], progress: { t2: 0.5 } } };
    const v = economyView(s, "GER");
    expect(v.GER!.stock).toEqual({ oil: 100 });
    expect(v.POL).toEqual(expect.objectContaining({ ic: 30, hidden: true, queue: [] }));
    expect(v.POL!.stock).toBeUndefined();
    expect(researchView(s, "GER").POL).toEqual({ done: ["t1"], active: [], queue: [], progress: {}, hidden: true });
    s.factions = [{ id: "axis", name: "Axis", leader: "GER", members: ["GER", "POL"], color: "#555555" }];
    expect(economyView(s, "GER").POL!.hidden).toBeUndefined();
  });
});

describe("nya divisioner: hemområde och samlingsplats", () => {
  it("sätts upp efter befolkning, spritt, inte vid fronten", () => {
    const s = makeState();
    s.wars = [["GER", "POL"]];
    s.provinces.a!.population = 1000;
    s.provinces.b!.population = 5000; // vid fronten mot x
    s.provinces.c!.population = 400;
    computeSupply(s);
    expect(raiseLocation(s, "GER")).toBe("a");
    economyOf(s, "GER").raised = { a: 2 };
    expect(raiseLocation(s, "GER")).toBe("c");
  });

  it("samlingsplatsen kräver egen kontroll", () => {
    const s = makeState();
    expect(applyOrder(s, "GER", { type: "setRallyPoint", province: "x" }).ok).toBe(false);
    expect(applyOrder(s, "GER", { type: "setRallyPoint", province: "c" }).ok).toBe(true);
    expect(s.economy!.GER!.rallyPoint).toBe("c");
    expect(applyOrder(s, "GER", { type: "setRallyPoint", province: null }).ok).toBe(true);
    expect(s.economy!.GER!.rallyPoint).toBeUndefined();
  });
});

describe("dag och natt", () => {
  it("solhöjden följer klockslag, longitud och årstid", () => {
    const s = makeState(); // start 1 september, tick 0 = midnatt i Greenwich
    s.provinces.a!.lat = 52; // Berlin
    s.provinces.a!.lon = 13;
    expect(daylight(s, "a")).toBe(0); // natt
    s.tick = 11; // 11:00 GMT = runt 12 lokal soltid
    expect(daylight(s, "a")).toBe(1);
    expect(nightAttackFactor(s, "a")).toBe(1);
    s.tick = 23;
    expect(nightAttackFactor(s, "a")).toBeCloseTo(NIGHT_LAND_ATTACK);
    // Midnattssol vid midsommar långt i norr.
    s.startDate = "1940-06-21";
    s.tick = 23;
    s.provinces.a!.lat = 70;
    s.provinces.a!.lon = 20;
    expect(daylight(s, "a")).toBe(1);
    // Provinser utan koordinater: alltid dag.
    expect(daylight(s, "b")).toBe(1);
  });
});

describe("livsmedel", () => {
  it("befolkningen äter, brist sänker rekryteringen och lång svält krymper befolkningen", () => {
    const s = makeState();
    s.nations.GER!.capital = "a";
    for (const id of ["a", "b", "c"]) s.provinces[id]!.population = 10000; // 30 miljoner
    s.provinces.a!.resources = { food: 10 };
    const econ = economyOf(s, "GER");
    run(s, 24);
    // Startlager 120 dagars förbrukning, behov 30 per dag.
    expect(econ.foodNeed).toBeCloseTo(30, 5);
    expect(econ.foodFactor).toBe(1);
    expect(econ.stock!.food).toBeCloseTo(30 * 120 + 10 - 30, 5);
    const fedGrowth = econ.manpowerGrowth!;
    // Lagret tömt: bara produktionen (10 av 30) räcker.
    econ.stock!.food = 0;
    run(s, 24);
    expect(econ.foodFactor).toBeCloseTo(1 / 3, 2);
    expect(econ.manpowerGrowth!).toBeLessThan(fedGrowth);
    expect(s.provinces.b!.population!).toBeLessThan(10000);
    // Ockuperade provinser äter inte ur ockupantens lager.
    s.provinces.x!.population = 20000;
    s.provinces.x!.controller = "GER";
    run(s, 24);
    expect(econ.foodNeed).toBeLessThan(31);
  });

  it("livsmedel kan handlas som andra råvaror", () => {
    const s = makeState();
    s.nations.GER!.capital = "a";
    s.nations.SWE!.capital = "n";
    s.provinces.a!.population = 10000;
    s.provinces.n!.population = 1000;
    s.provinces.n!.resources = { food: 20 };
    economyOf(s, "GER");
    economyOf(s, "SWE");
    run(s, 24);
    expect(ownNeed(s, "GER", "food")).toBeCloseTo(10, 5);
    expect(TRADE_PRICE.food).toBeGreaterThan(0);
  });
});

describe("konsumtionsvaror och missnöje", () => {
  function eco() {
    const s = makeState();
    for (const p of Object.values(s.provinces)) {
      p.industry = 10;
      p.population = 1000;
    }
    s.nations.GER!.capital = "a";
    s.nations.POL!.capital = "x";
    for (const t of ["GER", "POL"]) economyOf(s, t).manpower = 1000;
    return s;
  }

  it("konsumtionsvarorna tas före förnödenheterna; för lite höjer missnöjet, mer sänker det", () => {
    const s = eco();
    s.nations.GER!.government = "democracy";
    const econ = economyOf(s, "GER");
    run(s, 24);
    // Demokrati i fred: kravet 15 % av 30 IC.
    expect(consumerDemand(s, "GER")).toBe(0.15);
    expect(econ.consumerNeed).toBeCloseTo(4.5, 5);
    expect(econ.consumerGoods).toBeCloseTo(4.5, 5);
    expect(applyOrder(s, "GER", { type: "setConsumerGoods", share: 0 }).ok).toBe(true);
    expect(applyOrder(s, "GER", { type: "setConsumerGoods", share: 0.96 }).ok).toBe(false);
    run(s, 24);
    expect(econ.dissentDrivers!.consumer).toBeCloseTo(CONSUMER_DISSENT, 5);
    const high = econ.dissent!;
    expect(high).toBeGreaterThan(0.4);
    applyOrder(s, "GER", { type: "setConsumerGoods", share: 0.3 });
    run(s, 48);
    expect(econ.dissentDrivers!.consumer).toBeCloseTo(-CONSUMER_RELIEF, 5);
    expect(econ.dissent!).toBeLessThan(high);
  });

  it("krigsekonomin: i krig ställs ekonomin om och konsumtionskravet sjunker; i fred mot fredsnivån", () => {
    const s = eco();
    s.nations.GER!.government = "democracy";
    const econ = economyOf(s, "GER");
    econ.warEconomy = 0;
    econ.warEconomyBase = 0;
    // En jämbördig fiende: målet är full krigsekonomi (WAR_SCALE).
    for (const p of Object.values(s.provinces)) if (p.owner === "POL") p.industry = 1000;
    run(s, 24);
    // Civil demokrati: 90 % av IC till konsumtionsvaror.
    expect(consumerDemand(s, "GER")).toBeCloseTo(0.9, 3);
    addWar(s, "GER", "POL");
    run(s, 24 * 365);
    // Ett år i krig: en tredjedel av vägen (1 − e^(−365/900) ≈ 0,33).
    expect(econ.warEconomy!).toBeGreaterThan(0.3);
    expect(econ.warEconomy!).toBeLessThan(0.36);
    expect(consumerDemand(s, "GER")).toBeCloseTo(0.9 - 0.78 * econ.warEconomy!, 2);
    // Totalt krig (modifieraren) går fortare.
    const before = econ.warEconomy!;
    s.modifiers = [{ nation: "GER", key: "warEconomyRate", amount: 1, name: "Total war", start: s.tick, until: s.tick + 24 * 400 }];
    run(s, 24 * 30);
    expect(econ.warEconomy! - before).toBeGreaterThan(2 * (1 - before) * (1 - Math.exp(-30 / 900)) * 0.9);
    // Fred: tillbaka mot fredsnivån, långsammare.
    s.wars = [];
    s.modifiers = [];
    const top = econ.warEconomy!;
    run(s, 24 * 30);
    expect(econ.warEconomy!).toBeLessThan(top);
    expect(top - econ.warEconomy!).toBeLessThan(top * (30 / 1080) * 1.1);
  });

  it("krigsekonomin: ett litet krig ger bara en del av omställningen; fienden på eget kärnland ger full fart", () => {
    const s = eco();
    const econ = economyOf(s, "GER");
    econ.warEconomy = 0.1;
    econ.warEconomyBase = 0.1;
    for (const p of Object.values(s.provinces)) p.industry = p.owner === "GER" ? 100 : 1;
    addWar(s, "GER", "POL");
    run(s, 24 * 60);
    expect(econ.warEconomy!).toBeLessThan(0.12);
    const mine = Object.values(s.provinces).filter((p) => p.owner === "GER");
    mine[0]!.controller = "POL";
    const before = econ.warEconomy!;
    runWarEconomy(s, "GER", econ);
    expect(econ.warEconomy! - before).toBeCloseTo((1 - before) * (HOMELAND_RATE * WAR_ECONOMY_RATE), 3);
  });

  it("serieproduktion: vanan växer i slaget som tillverkas, glöms annars, och sänker kostnaden", () => {
    const s = eco();
    const econ = economyOf(s, "GER");
    econ.serial = { infantry: 0, vehicles: 0.5, aircraft: 0, ships: 0 };
    const full = itemCost(s, { type: "infantry" }, "GER").cost;
    const spent = { infantry: 10, vehicles: 0, aircraft: 0, ships: 0 };
    const one = { infantry: 1, vehicles: 0, aircraft: 0, ships: 0 };
    for (let d = 0; d < 600; d++) runSerial(econ, spent, one);
    expect(econ.serial.infantry!).toBeCloseTo(1 - Math.exp(-1), 1);
    expect(econ.serial.vehicles!).toBeCloseTo(0.5 * Math.exp(-600 / 900), 1);
    expect(itemCost(s, { type: "infantry" }, "GER").cost).toBeCloseTo(full * (1 - econ.serial.infantry! * SERIAL_BASE), 1);
    // Sex typer i samma slag på en gång: hälften så snabb inlärning.
    // Ammunitionen lärs in när den tar en stor del av industrin, annars inte.
    const am = { ...econ, serial: { supplies: 0 } as NonNullable<typeof econ.serial> };
    runSerial(am, spent, one, 0);
    expect(am.serial.supplies).toBe(0);
    runSerial(am, spent, one, 0.3);
    expect(am.serial.supplies!).toBeGreaterThan(0);
    const a = { ...econ, serial: { infantry: 0 } }, b = { ...econ, serial: { infantry: 0 } };
    runSerial(a, spent, one);
    runSerial(b, spent, { ...one, infantry: 6 });
    expect(b.serial.infantry).toBeCloseTo(a.serial.infantry / 2, 4);
    // Industritekniken höjer taket.
    s.technologies = { ...s.technologies, ind_x: { id: "ind_x", name: "Flow", area: "industry", year: 1938, days: 10, effects: [{ serial: 10 }] } as never };
    s.research = { GER: { done: ["ind_x"], active: [], queue: [], progress: {} } };
    expect(serialCap(s, "GER")).toBeCloseTo(SERIAL_BASE + 0.1, 5);
  });

  it("officerskåren: täckning ur behovet, förluster i strid, utspädning av nya divisioner och ledningstempo", () => {
    const s = eco();
    const econ = economyOf(s, "GER");
    expect(commandDelay(s, "GER")).toBe(0); // utan officersdata
    for (let i = 0; i < 10; i++) addUnit(s, `o${i}`, "GER", "a");
    econ.officers = 5;
    runOfficers(s, "GER", econ, Object.values(s.units).filter((u) => u.owner === "GER"));
    expect(officerCoverage(s, "GER")).toBeCloseTo(5 / econ.officerNeed!, 1);
    const slow = (() => { econ.officers = 0.5 * econ.officerNeed!; return commandDelay(s, "GER"); })();
    econ.officers = econ.officerNeed!;
    expect(commandDelay(s, "GER")).toBe(COMMAND_HOURS);
    expect(slow).toBeGreaterThan(COMMAND_HOURS * 1.4);
    // Förlorad styrka tar officerare, en förlorad division alla.
    const before = econ.officers;
    loseOfficers(s, s.units.o0!, 10);
    expect(before - econ.officers).toBeCloseTo(0.1 * 0.5 * OFFICER_LOSS, 5);
    loseOfficers(s, s.units.o1!, 100, true);
    expect(before - econ.officers).toBeCloseTo(0.1 * 0.5 * OFFICER_LOSS + 0.5, 5);
    // Överraskning: organisationen faller och orderna tar längre tid.
    const org = s.units.o2!.org;
    surpriseArmy(s, "GER", 0.5, 10);
    expect(s.units.o2!.org).toBeCloseTo(org / 2, 5);
    expect(commandDelay(s, "GER")).toBeGreaterThan(COMMAND_HOURS * 2);
  });

  it("vapenförråden: öppnas i ett stort krig och betalar en del av infanteriet; reservofficerare kallas in", () => {
    const s = eco();
    const econ = economyOf(s, "GER");
    econ.depots = 9000;
    econ.officers = 1;
    econ.officerReserve = 10;
    for (let i = 0; i < 10; i++) addUnit(s, `o${i}`, "GER", "a");
    expect(depotAllowance(s, "GER")).toBe(0);
    for (const p of Object.values(s.provinces)) if (p.owner === "POL") p.industry = 100;
    run(s, 24);
    addWar(s, "GER", "POL");
    expect(depotAllowance(s, "GER")).toBeCloseTo(100, 5);
    const before = econ.officers!;
    s.humanNations = ["GER"];
    econ.manpower = 1000;
    expect(applyOrder(s, "GER", { type: "queueProduction", unitType: "infantry", count: 3 }).ok).toBe(true);
    run(s, 24);
    expect(econ.depots!).toBeLessThan(9000);
    expect(econ.officers!).toBeGreaterThan(before);
    expect(econ.officerReserve!).toBeLessThan(10);
  });

  it("ledningstempot: ett stillastående förband väntar på ordern, ett på väg går direkt", () => {
    const s = eco();
    const econ = economyOf(s, "GER");
    addUnit(s, "o0", "GER", "a");
    econ.officers = 100;
    econ.officerNeed = 100;
    expect(applyOrder(s, "GER", { type: "move", unitId: "o0", target: "b" }).ok).toBe(true);
    const depart = s.units.o0!.waitUntil!;
    expect(depart).toBe(s.tick + COMMAND_HOURS);
    expect(applyOrder(s, "GER", { type: "move", unitId: "o0", target: "c" }).ok).toBe(true);
    expect(s.units.o0!.waitUntil).toBe(depart);
    expect(applyOrder(s, "GER", { type: "setTraining", level: "short" }).ok).toBe(true);
    expect(econ.trainingLevel).toBe("short");
    expect(trainingOf(s, "GER")).toBeCloseTo(0.7 * 0 , 5);
  });

  it("utbildning: ur doktrinerna och reglaget; nya förband och påfyllning får den som erfarenhet", () => {
    const s = eco();
    // Utan reglage och forskning (ett testläge) ingen utbildning.
    expect(trainingOf(s, "GER")).toBe(0);
    s.policies = { GER: { democratic: 0, political_left: 0, hawk_dove: 0, interventionism: 0, free_market: 0, standing_army: 4 } };
    expect(trainingOf(s, "GER")).toBe(10 - 4);
    s.technologies = { ...s.technologies, doc_x: { id: "doc_x", name: "Staff", area: "land_doctrine", year: 1936, days: 10, effects: [{ training: 15 }] } as never };
    s.research = { GER: { done: ["doc_x"], active: [], queue: [], progress: {} } };
    expect(trainingOf(s, "GER")).toBe(21);
    const u = addUnit(s, "g1", "GER", "a");
    u.experience = 61;
    u.strength = 50;
    run(s, 24 * 10);
    // Påfyllningen drar erfarenheten mot utbildningen, inte mot noll.
    expect(u.strength).toBeGreaterThan(50);
    expect(u.experience!).toBeLessThan(61);
    expect(u.experience!).toBeGreaterThan(21);
  });

  it("outnyttjad kapacitet: IC växer med krigsekonomin", () => {
    const s = eco();
    const econ = economyOf(s, "GER");
    run(s, 24);
    const base = econ.icBase!;
    s.nations.GER!.idleCapacity = 0.7;
    econ.warEconomy = 0.5;
    econ.warEconomyBase = 0.5;
    expect(idleCapacityFactor(s, "GER")).toBeCloseTo(1.35, 5);
    run(s, 24);
    expect(econ.icBase!).toBeCloseTo(base * 1.35, 0);
  });

  it("matbrist, förlorade divisioner och förlorat land höjer missnöjet; en seger sänker det", () => {
    const s = eco();
    const econ = economyOf(s, "GER");
    run(s, 24);
    econ.stock!.food = 0;
    for (const p of Object.values(s.provinces)) if (p.owner === "GER") delete p.resources;
    s.wars = [["GER", "POL"]];
    econ.divisionsLost = 2;
    s.provinces.c!.controller = "POL";
    run(s, 24);
    const d = econ.dissentDrivers!;
    expect(d.food).toBeGreaterThan(0.4);
    expect(d.losses).toBeCloseTo(1.2, 5); // 0,6 × 20 × 2 / 20
    expect(d.territory).toBeGreaterThan(2); // en del av landet × 20
    expect(d.decay ?? 0).toBeGreaterThanOrEqual(-0.01); // långsam återgång i krig
    const before = econ.dissent!;
    econ.victories = 1;
    run(s, 24);
    expect(econ.dissentDrivers!.conquest).toBeCloseTo(-VICTORY_RELIEF, 5);
    expect(econ.dissent!).toBeLessThan(before + 2);
  });

  it("verkan: svagare trupper, lägre IC och rekrytering, tidigare kapitulation", () => {
    const s = eco();
    s.wars = [["GER", "POL"]];
    const before = capitulationStatus(s, "GER").threshold;
    economyOf(s, "GER").dissent = 100;
    expect(dissentCombatFactor(s, "GER")).toBeCloseTo(0.6, 5);
    expect(dissentIcFactor(s, "GER")).toBeCloseTo(0.75, 5);
    expect(dissentRecruitFactor(s, "GER")).toBeCloseTo(0.5, 5);
    expect(capitulationStatus(s, "GER").threshold).toBeCloseTo(before + 0.25, 5);
  });

  it("oroligheter vid högt missnöje i provinser utan trupper; en division i en vecka lugnar", () => {
    const s = eco();
    const econ = economyOf(s, "GER");
    econ.dissent = 100;
    econ.consumerShare = 0.5; // håller missnöjet nere lite, men långt över 50
    let t = 0;
    while (!s.provinces.c!.unrest && t++ < 2000) {
      run(s, 24);
      econ.dissent = 100;
    }
    expect(s.provinces.c!.unrest).toBe(true);
    // Orolig provins ger halv IC.
    expect(industryOf(s, "GER").total).toBeLessThan(30);
    addUnit(s, "g", "GER", "c");
    econ.dissent = 0;
    run(s, 8 * 24);
    expect(s.provinces.c!.unrest).toBeUndefined();
  });

  it("partisaner växer i ockuperat land, sänker ockupantens utbyte och hålls nere av garnison", () => {
    const s = eco();
    s.wars = [["GER", "POL"]];
    s.provinces.y!.controller = "GER";
    run(s, 60 * 24);
    const r = s.provinces.y!.resistance!;
    expect(r).toBeGreaterThan(5);
    expect(provinceOutputFactor(s.provinces.y!)).toBeCloseTo(1 - r / 200, 5);
    addUnit(s, "g", "GER", "y");
    run(s, 10 * 24);
    expect(s.provinces.y!.resistance ?? 0).toBeLessThan(r);
    // Befrias provinsen försvinner motståndet.
    s.provinces.y!.controller = "POL";
    run(s, 24);
    expect(s.provinces.y!.resistance).toBeUndefined();
  });
});

describe("nationella modellnamn", () => {
  function named() {
    const s = makeState();
    s.nations.CAN = { tag: "CAN", name: "Canada", color: "#a33" };
    s.technologies = {
      inf36: { id: "inf36", name: "Infantry 1936", area: "infantry", year: 1936, days: 5, requires: [], model: true, effects: [{ units: ["infantry"], soft_attack: 50 }] },
      inf39: { id: "inf39", name: "Infantry 1939", area: "infantry", year: 1939, days: 5, requires: ["inf36"], model: true, effects: [{ units: ["infantry"], soft_attack: 50 }] },
      at40: { id: "art_at_1940", name: "Anti-Tank Guns 1940", area: "artillery", year: 1940, days: 5, requires: [], effects: [{ brigades: ["anti_tank"], hard_attack: 1 }] },
    } as GameState["technologies"];
    s.modelNames = {
      sources: { CAN: "ENG" },
      names: { infantry: { inf39: { GER: "Kar98k", ENG: "No. 4 Rifle" } }, anti_tank: { art_at_1940: { GER: "5 cm PaK 38" } } },
    };
    s.research = { GER: { done: ["inf36", "inf39", "art_at_1940"], active: [], queue: [], progress: {} } };
    return s;
  }

  it("ägarens namn, namnkällan och det generiska namnet", () => {
    const s = named();
    expect(modelLabel(s, "infantry", 2, "GER")).toBe("Kar98k");
    expect(modelLabel(s, "infantry", 2, "CAN")).toBe("No. 4 Rifle"); // Kanada lånar brittiska namn
    expect(modelLabel(s, "infantry", 2, "POL")).toBe("Infantry 1939");
    expect(modelLabel(s, "infantry", 1, "GER")).toBe("Infantry 1936");
    expect(genericModelLabel(s, "infantry", 2)).toBe("Infantry 1939");
    const u = addUnit(s, "u", "GER", "a");
    u.model = 2;
    expect(unitModelLabel(s, u)).toBe("Kar98k");
    // En utlånad division behåller långivarens namn.
    u.owner = "POL";
    u.lentFrom = "GER";
    expect(unitModelLabel(s, u)).toBe("Kar98k");
    expect(techNationalName(s, "inf39", "GER")).toBe("Kar98k");
    expect(techNationalName(s, "inf36", "GER")).toBeNull();
  });

  it("brigader får namnet på den senaste framforskade tekniken", () => {
    const s = named();
    expect(brigadeModelLabel(s, "GER", "anti_tank")).toBe("5 cm PaK 38");
    expect(brigadeModelLabel(s, "POL", "anti_tank")).toBeNull();
  });
});

describe("reglage och statsskick", () => {
  function pol() {
    const s = makeState();
    s.policies = {
      GER: { democratic: 5, political_left: 5, hawk_dove: -4, interventionism: -3, free_market: 3, standing_army: 4 },
      POL: { democratic: -3, political_left: 0, hawk_dove: 1, interventionism: 4, free_market: -2, standing_army: -1 },
      SWE: { democratic: -4, political_left: -3, hawk_dove: 3, interventionism: 4, free_market: -2, standing_army: 3 },
    };
    s.neutrality = { GER: 20, POL: 60, SWE: 70 };
    return s;
  }

  it("statsskick av de två första reglagen", () => {
    expect(governmentFromSliders(5, 5)).toBe("national_socialist");
    expect(governmentFromSliders(3, 4)).toBe("fascist");
    expect(governmentFromSliders(5, -5)).toBe("stalinist");
    expect(governmentFromSliders(2, -4)).toBe("leninist");
    expect(governmentFromSliders(3, 1)).toBe("paternal_autocrat");
    expect(governmentFromSliders(-4, -3)).toBe("social_democrat");
    expect(governmentFromSliders(-5, 0)).toBe("social_liberal");
    expect(governmentFromSliders(-4, 3)).toBe("social_conservative");
  });

  it("ett steg i taget, sedan 180 dagars väntan; statsskicket begränsar", () => {
    const s = pol();
    const r = applyOrder(s, "POL", { type: "setPolicy", slider: "political_left", dir: -1 });
    expect(r.ok).toBe(true);
    expect(r.ok && r.events?.some((e) => e.type === "governmentChanged")).toBe(true); // socialliberal → vänsterliberal
    expect(s.policies!.POL!.political_left).toBe(-1);
    expect(applyOrder(s, "POL", { type: "setPolicy", slider: "free_market", dir: 1 }).ok).toBe(false); // väntan
    s.tick += 180 * 24;
    expect(applyOrder(s, "POL", { type: "setPolicy", slider: "free_market", dir: 1 }).ok).toBe(true);
    // En demokrati kan inte ha full planekonomi.
    s.policies!.POL!.free_market = 3;
    s.policies!.POL!.next = 0;
    expect(policyBlocker(s, "POL", "free_market", 1)).toMatch(/democracy/);
    // Stalinismen tillåter ingen fri marknad.
    s.policies!.GER = { democratic: 5, political_left: -5, hawk_dove: 0, interventionism: 0, free_market: 1, standing_army: 0 };
    expect(policyBlocker(s, "GER", "free_market", -1)).toMatch(/free market/);
  });

  it("verkan: produktion, forskning, rekrytering, krigsgräns, isolationism och konsumtionskrav", () => {
    const s = pol();
    // Hök −4 och planekonomi +3: produktionen 7 % billigare, IC +3 %, forskning −6 %.
    expect(policyFactor(s, "GER", "buildCost")).toBeCloseTo(0.93, 5);
    expect(techFactor(s, "GER", "industry")).toBeCloseTo(1.03, 5);
    expect(techFactor(s, "GER", "research")).toBeCloseTo(0.94, 5);
    expect(policyFactor(s, "GER", "manpower")).toBeCloseTo(1.08 * 1.16, 5);
    // Demokratier behöver lägre neutralitet för krig; auktoritära får fria händer.
    expect(warNeutralityFor(s, "POL", WAR_NEUTRALITY)).toBe(40 - 9 - 4);
    expect(warNeutralityFor(s, "GER", WAR_NEUTRALITY)).toBe(40 + 15 + 3);
    // Isolationism +4 stänger fraktioner och allianser.
    expect(isolationBlocker(s, "SWE")).toMatch(/isolationist/);
    expect(allianceBlocker(s, "GER", "SWE")).toMatch(/isolationist/);
    // Konsumtionskravet: demokrati, duva och fri marknad höjer det.
    expect(consumerDemand(s, "SWE")).toBeCloseTo(0.15 + 0.02 + 0.009 + 0.006, 5);
    expect(consumerDemand(s, "GER")).toBeCloseTo(0.08 - 0.025 - 0.012 - 0.009, 5);
  });

  it("duvor i fred drar neutraliteten uppåt; ideologin drar relationerna", () => {
    const s = pol();
    run(s, 24);
    expect(s.neutrality!.SWE).toBeCloseTo(70.06, 5);
    expect(s.neutrality!.GER).toBe(20);
    expect(campDrift(s, "POL", "SWE")).toBe(25);
    expect(campDrift(s, "GER", "SWE")).toBe(-25);
  });
});

describe("befälhavare: tjänstetid, befordringar och gradnamn", () => {
  function gens() {
    const s = makeState();
    s.nations.SOV = { tag: "SOV", name: "Soviet Union", color: "#a00" };
    s.leaders = {
      rei: { id: "rei", nation: "GER", name: "Walther von Reichenau", rank: 2, skill: 4, traits: [], periods: [{ until: "1939-09-05", reason: "died" }] },
      hoe: { id: "hoe", nation: "GER", name: "Erich Hoepner", rank: 2, skill: 4, traits: [], periods: [{ until: "1939-09-05", reason: "dismissed" }] },
      gud: { id: "gud", nation: "GER", name: "Heinz Guderian", rank: 2, skill: 5, traits: [], periods: [{ until: "1939-09-03", reason: "dismissed" }, { from: "1939-09-10" }] },
      rom: { id: "rom", nation: "GER", name: "Erwin Rommel", rank: 2, skill: 5, traits: [], promotions: [{ rank: 3, date: "1939-09-04" }] },
      zhu: { id: "zhu", nation: "SOV", name: "Georgy Zhukov", rank: 1, skill: 5, traits: [] },
    };
    s.armies = {};
    return s;
  }

  it("död gäller alltid, avsättning bara för AI med historisk AI; perioder; befordringar", () => {
    const s = gens();
    expect(rankTitle(s, s.leaders!.rom!)).toBe("Colonel General");
    run(s, 4 * 24);
    expect(leaderAvailable(s, s.leaders!.rei!)).toBe(false); // död
    expect(leaderUnavailableReason(s, s.leaders!.rei!)).toBe("died");
    expect(leaderAvailable(s, s.leaders!.hoe!)).toBe(true); // GER spelas av en människa
    s.humanNations = ["POL", "SWE"];
    s.settings = { historicalAI: true };
    expect(leaderAvailable(s, s.leaders!.hoe!)).toBe(false);
    expect(leaderAvailable(s, s.leaders!.gud!)).toBe(false); // avsatt mellan perioderna
    run(s, 6 * 24);
    expect(leaderAvailable(s, s.leaders!.gud!)).toBe(true); // återkallad
    expect(leaderRank(s, s.leaders!.rom!)).toBe(3);
    expect(leaderTitle(s, s.leaders!.rom!)).toBe("Field Marshal Erwin Rommel");
    // Sovjets gamla grader före juni 1940.
    expect(rankTitle(s, s.leaders!.zhu!)).toBe("Corps Commander");
  });

  it("en befälhavare som lämnar tjänsten lämnar armén", () => {
    const s = gens();
    addUnit(s, "g1", "GER", "a");
    s.armies = { a1: { id: "a1", owner: "GER", name: "6th Army", leader: "rei", units: ["g1"] } };
    const events = run(s, 5 * 24);
    expect(s.armies.a1!.leader).toBeUndefined();
    expect(events.some((e) => e.type === "leaderLost" && e.leader === "rei")).toBe(true);
  });

  it("vinterspecialist på vintermark", () => {
    const s = gens();
    s.leaders!.win = { id: "win", nation: "GER", name: "Winter", rank: 2, skill: 1, traits: ["winter_specialist"] };
    const u = addUnit(s, "g1", "GER", "a");
    s.armies = { a1: { id: "a1", owner: "GER", name: "1st Army", leader: "win", units: ["g1"] } };
    const p = s.provinces.a!;
    expect(leaderFire(s, u, true, "plains", p)).toBeCloseTo(1.05, 5);
  });
});

describe("befälhavare: erfarenhet, avsättningar och kriser", () => {
  function cmdState() {
    const s = makeState();
    s.nations.GER!.capital = "a";
    s.nations.POL!.capital = "y";
    s.leaders = {
      man: { id: "man", nation: "GER", name: "Erich von Manstein", rank: 2, skill: 4, traits: [], periods: [{ until: "1939-09-03", reason: "dismissed" }, { from: "1940-01-01" }] },
      gud: { id: "gud", nation: "GER", name: "Heinz Guderian", rank: 1, skill: 3, traits: [] },
    };
    return s;
  }

  it("erfarenhet höjer skickligheten vid 100 och 300; befordran kostar erfarenhet och har ett tak", () => {
    const s = cmdState();
    const l = s.leaders!.gud!;
    expect(promoteBlocker(s, l)).toMatch(/Needs 75/);
    gainXp(s, l, 120);
    expect(l.skill).toBe(4);
    expect(xpToNextSkill(l)).toBe(180);
    gainXp(s, l, 400);
    expect(l.skill).toBe(5); // högst två steg (och högst 5)
    expect(xpToNextSkill(l)).toBeNull();
    expect(applyOrder(s, "GER", { type: "promoteLeader", leaderId: "gud" }).ok).toBe(true);
    expect(leaderRank(s, l)).toBe(2);
    // Utan divisioner räcker det till två på grad 2 (Manstein är otillgänglig efter 3 september först).
    expect(applyOrder(s, "GER", { type: "promoteLeader", leaderId: "gud" }).ok).toBe(true);
    expect(leaderRank(s, l)).toBe(3);
    expect(promoteBlocker(s, l)).toMatch(/highest rank/);
  });

  it("Relieve: borta i 90 dagar och lämnar armén", () => {
    const s = cmdState();
    addUnit(s, "g1", "GER", "a");
    s.armies = { a1: { id: "a1", owner: "GER", name: "1st Army", leader: "gud", units: ["g1"] } };
    expect(applyOrder(s, "GER", { type: "relieveLeader", leaderId: "gud" }).ok).toBe(true);
    expect(s.armies.a1!.leader).toBeUndefined();
    expect(leaderAvailable(s, s.leaders!.gud!)).toBe(false);
    expect(leaderUnavailableReason(s, s.leaders!.gud!)).toMatch(/relieved until 1939-11-30/);
    s.tick = 90 * 24;
    expect(leaderAvailable(s, s.leaders!.gud!)).toBe(true);
  });

  it("historisk avsättning blir en fråga för spelaren vid motgång; Keep ger missnöje och onåd, Dismiss avsätter", () => {
    const s = cmdState();
    addUnit(s, "g1", "GER", "a");
    s.armies = { a1: { id: "a1", owner: "GER", name: "11th Army", leader: "man", units: ["g1"] } };
    s.wars = [["GER", "POL"]];
    run(s, 24); // första mätpunkten
    s.provinces.c!.controller = "POL"; // en förlorad provins
    const events = run(s, 3 * 24);
    const c = s.commandCrises?.[0];
    expect(c?.kind).toBe("dismissal");
    expect(c?.options).toEqual(["dismiss", "keep"]);
    expect(events.some((e) => e.type === "commandCrisis")).toBe(true);
    const before = s.economy.GER?.dissent ?? 0;
    expect(applyOrder(s, "GER", { type: "resolveCrisis", id: c!.id, option: "keep" }).ok).toBe(true);
    expect(s.economy.GER!.dissent).toBeCloseTo(before + 2, 5);
    expect(s.leaders!.man!.outOfFavour).toBe(true);
    expect(leaderAvailable(s, s.leaders!.man!)).toBe(true);
    // Nästa motgång (en månad senare): bara Dismiss.
    run(s, 30 * 24);
    s.provinces.b!.controller = "POL";
    run(s, 2 * 24);
    const again = s.commandCrises?.find((x) => x.leader === "man");
    expect(again?.options).toEqual(["dismiss"]);
    applyOrder(s, "GER", { type: "resolveCrisis", id: again!.id, option: "dismiss" });
    expect(s.armies.a1!.leader).toBeUndefined();
    expect(leaderAvailable(s, s.leaders!.man!)).toBe(false); // tillbaka 1940-01-01
    s.tick = 130 * 24;
    expect(leaderAvailable(s, s.leaders!.man!)).toBe(true);
  });

  it("inringad armé: Hold at all costs, armén kapitulerar efter 30 dagar och befälhavaren tas till fånga", () => {
    const s = cmdState();
    // Sex divisioner i neutrala Sverige: ingen försörjning.
    const ids = [1, 2, 3, 4, 5, 6].map((i) => addUnit(s, `g${i}`, "GER", "n").id);
    s.armies = { a1: { id: "a1", owner: "GER", name: "6th Army", leader: "gud", units: ids } };
    s.leaders!.gud!.periods = undefined;
    const events: SimEvent[] = [];
    for (let d = 0; d < 11; d++) events.push(...run(s, 24));
    const c = s.commandCrises?.find((x) => x.kind === "encircled");
    expect(c?.options).toEqual(["hold", "fieldMarshal", "breakout"]);
    expect(aiChoice(s, c!)).toBe("breakout"); // utan historisk AI
    expect(applyOrder(s, "GER", { type: "resolveCrisis", id: c!.id, option: "hold" }).ok).toBe(true);
    expect(s.armies.a1!.hold).toBeDefined();
    // Utan försörjning nöts divisionerna ned; tvinga kvar dem så att kapitulationen prövas.
    for (let d = 0; d < 31; d++) {
      for (const id of ids) if (s.units[id]) s.units[id]!.strength = 100;
      events.push(...run(s, 24));
    }
    expect(events.some((e) => e.type === "armySurrendered")).toBe(true);
    expect(ids.every((id) => !s.units[id])).toBe(true);
    expect(s.leaders!.gud!.captured).toBe(true);
  });

  it("utbrytning ger +25 % i anfall; huvudstaden tagen ger Stor seger och befordran", () => {
    const s = cmdState();
    const u = addUnit(s, "g1", "GER", "b");
    s.armies = { a1: { id: "a1", owner: "GER", name: "10th Army", leader: "gud", units: ["g1"], breakoutUntil: 100 } };
    expect(breakoutFactor(s, u.id, true)).toBeCloseTo(1.25, 5);
    expect(breakoutFactor(s, u.id, false)).toBe(1);
    s.wars = [["GER", "POL"]];
    u.location = "x";
    s.provinces.x!.controller = "GER";
    u.path = ["y"];
    const events = run(s, 48);
    expect(events.some((e) => e.type === "provinceCaptured" && e.province === "y")).toBe(true);
    const c = s.commandCrises?.find((x) => x.kind === "victory");
    expect(c?.options).toEqual(["promote", "decorate"]);
    expect(aiChoice(s, c!)).toBe("promote");
    applyOrder(s, "GER", { type: "resolveCrisis", id: c!.id, option: "promote" });
    expect(leaderRank(s, s.leaders!.gud!)).toBe(2);
    expect(s.leaders!.gud!.xp ?? 0).toBeGreaterThan(0);
  });
});

describe("händelsemotorn 1936: nya villkor och effekter", () => {
  const ev = (id: string, fire_for: string[], trigger: unknown, effects: unknown[], extra: unknown[] = []): EventDef => ({
    id,
    title: id,
    description: "",
    fire_for,
    mean_time_to_happen_days: 0,
    options: [
      { id: "yes", text: "Yes", ai_weight: 100, historical: true, effects: effects as Effect[] },
      { id: "no", text: "No", ai_weight: 0, historical: false, effects: extra as Effect[] },
    ],
    trigger: trigger as Condition,
  });
  function withSlovakia() {
    const s = makeState();
    s.nations.SLK = { tag: "SLK", name: "Slovakia", color: "#7a8fb0", capital: "c", dormant: "Appears in 1939" };
    s.humanNations = [];
    s.settings = { historicalAI: true };
    return s;
  }

  it("villkor: datum, kontroll, eventval i kedja och om en nation finns", () => {
    const s = withSlovakia();
    const day = (c: unknown) => checkCondition(s, c as Condition, s.startDate);
    expect(day({ date_before: "1939-09-02" })).toBe(true);
    expect(day({ controls_all: { nation: "GER", provinces: ["a", "b"] } })).toBe(true);
    expect(day({ controls_count: { nation: "GER", provinces: ["a", "x", "y"], min: 2 } })).toBe(false);
    expect(day({ exists: { nation: "SLK" } })).toBe(false); // vilande
    expect(day({ at_peace: { nation: "GER" } })).toBe(true);
    s.events = [
      ev("crisis", ["GER"], { date_after: "1939-09-01" }, [{ set_flag: "demand" }]),
      ev("answer", ["POL"], { event_option: { event: "crisis", option: "yes", nation: "GER" } }, [{ add_dissent: { nation: "POL", amount: 5 } }]),
    ];
    run(s, 48);
    expect(s.eventChoices?.["crisis:GER"]).toBe("yes");
    expect(s.firedEvents["answer:POL"]).toBeDefined();
    expect(s.economy.POL?.dissent).toBeGreaterThan(4.5); // 5, minus fredens dagliga avklingning
  });

  it("effekter: provinser i ett steg, en vilande nation uppstår, ny fraktion och utrensning", () => {
    const s = withSlovakia();
    s.leaders = { tuk: { id: "tuk", nation: "POL", name: "Mikhail Tukhachevsky", rank: 3, skill: 5, traits: [] } };
    s.events = [
      ev("munich", ["GER"], { date_after: "1939-09-01" }, [
        { transfer_provinces: { provinces: ["x", "y"], to: "GER" } },
        { release_nation: { nation: "SLK", provinces: ["c"] } },
        { create_faction: { id: "axis", name: "Axis", leader: "GER", members: ["SLK"] } },
        { leaders_purged: { nation: "POL", leaders: ["tuk"] } },
        { relations: { a: "GER", b: "SWE", amount: -30 } },
      ]),
    ];
    run(s, 24);
    expect(s.provinces.x!.owner).toBe("GER");
    expect(s.provinces.c!.owner).toBe("SLK");
    expect(s.nations.SLK!.dormant).toBeUndefined();
    expect(checkCondition(s, { exists: { nation: "SLK" } }, s.startDate)).toBe(true);
    expect(s.factions?.find((f) => f.id === "axis")?.members).toEqual(["GER", "SLK"]);
    expect(leaderAvailable(s, s.leaders.tuk!)).toBe(false);
    expect(leaderUnavailableReason(s, s.leaders.tuk!)).toBe("purged");
  });

  it("utrensning med lott: rätt antal, viktat urval och fängslade som kommer tillbaka", () => {
    const counts: Record<string, number> = {};
    let released = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const s = withSlovakia();
      s.rngState = seed;
      s.leaders = Object.fromEntries(["a", "b", "c", "d", "e", "f"].map((id) => [id, { id, nation: "POL", name: id, rank: 2, skill: 3, traits: [] }]));
      s.leaders.x = { id: "x", nation: "GER", name: "x", rank: 2, skill: 3, traits: [] };
      const ids = purgeLeaders(s, { nation: "POL", leaders: ["a", "b", "c", "d", "e", "f", "x"], count: 3, weights: { a: 10 }, return_chance: 0.5, return_days: 10 });
      expect(ids).toHaveLength(3);
      expect(ids).not.toContain("x"); // fel nation
      for (const id of ids) counts[id] = (counts[id] ?? 0) + 1;
      const back = ids.filter((id) => s.leaders![id]!.purgedUntil !== undefined);
      released += back.length;
      for (const id of back) {
        expect(leaderAvailable(s, s.leaders![id]!)).toBe(false);
        expect(leaderUnavailableReason(s, s.leaders![id]!)).toMatch(/^imprisoned/);
      }
      if (back[0] && seed % 20 === 0) {
        s.tick += 11 * 24;
        expect(leaderAvailable(s, s.leaders![back[0]]!)).toBe(true);
      }
    }
    expect(counts.a).toBeGreaterThan(180); // vikt 10 mot 1
    expect(Object.keys(counts).length).toBe(6); // alla övriga kan drabbas
    expect(released).toBeGreaterThan(200);
    expect(released).toBeLessThan(400);
  });

  it("modifierare: verkan på industri, strid och konsumtion, avtar och går ut", () => {
    const s = withSlovakia();
    s.events = [
      ev("purge", ["GER"], { date_after: "1939-09-01" }, [
        { modifier: { nation: "GER", key: "industry", amount: -0.2, days: 10, name: "Planners purged" } },
        { modifier: { nation: "GER", key: "landCombat", amount: -0.2, days: 10, fade: true, name: "After the purges" } },
        { modifier: { nation: "GER", key: "consumerDemand", amount: 0.02, days: 10, name: "Concessions" } },
      ]),
    ];
    const demand0 = consumerDemand(s, "GER");
    run(s, 24);
    expect(techFactor(s, "GER", "industry")).toBeCloseTo(0.8);
    expect(techFactor(s, "POL", "industry")).toBeCloseTo(1);
    expect(modifierFactor(s, "GER", "landCombat")).toBeCloseTo(0.8, 1);
    expect(consumerDemand(s, "GER")).toBeCloseTo(demand0 + 0.02);
    const f1 = modifierFactor(s, "GER", "landCombat");
    run(s, 5 * 24);
    expect(modifierFactor(s, "GER", "landCombat")).toBeGreaterThan(f1 + 0.05); // avtar
    expect(techFactor(s, "GER", "industry")).toBeCloseTo(0.8); // avtar inte
    run(s, 7 * 24);
    expect(s.modifiers).toHaveLength(0);
    expect(techFactor(s, "GER", "industry")).toBeCloseTo(1);
  });

  it("upprustning i fred: målet växer jämnt mot datumet, bara för AI med historisk AI", () => {
    const s = withSlovakia();
    const start = Object.values(s.units).filter((u) => u.owner === "GER").length;
    s.rearmament = { GER: { divisions: start + 10, by: "1939-09-11" } };
    expect(rearmamentDivisions(s, "GER")).toBe(start);
    s.tick = 5 * 24;
    expect(rearmamentDivisions(s, "GER")).toBe(start + 5);
    s.tick = 30 * 24;
    expect(rearmamentDivisions(s, "GER")).toBe(start + 10);
    expect(rearmamentDivisions(s, "POL")).toBeNull();
    s.humanNations = ["GER"];
    expect(rearmamentDivisions(s, "GER")).toBeNull();
    s.humanNations = [];
    s.settings = { historicalAI: false };
    expect(rearmamentDivisions(s, "GER")).toBeNull();
  });

  it("inbördeskrig: rebellerna tar provinserna och hälften av förbanden där, och krig utbryter", () => {
    const s = withSlovakia();
    for (const id of ["g1", "g2", "g3", "g4"]) addUnit(s, id, "GER", "c");
    addUnit(s, "g5", "GER", "a");
    s.events = [ev("civil", ["GER"], { date_after: "1939-09-01" }, [{ civil_war: { rebel: "SLK", from: "GER", provinces: ["c"], units: 0.5 } }])];
    run(s, 24);
    expect(s.provinces.c!.owner).toBe("SLK");
    expect(atWar(s, "SLK", "GER")).toBe(true);
    const rebels = Object.values(s.units).filter((u) => u.owner === "SLK");
    expect(rebels).toHaveLength(2);
    expect(s.units.g5!.owner).toBe("GER");
    expect(Object.values(s.units).filter((u) => u.owner === "GER" && u.location === "c")).toHaveLength(0); // flyttade hem
  });

  it("frivilliga: stannar utan allians så länge mottagaren är i krig, åker hem i fred", () => {
    const s = withSlovakia();
    s.nations.SLK!.dormant = undefined;
    s.provinces.c!.owner = "SLK";
    s.provinces.c!.controller = "SLK";
    addUnit(s, "g1", "GER", "a");
    addUnit(s, "g2", "GER", "a");
    s.wars = [["POL", "SLK"]];
    s.events = [ev("condor", ["GER"], { date_after: "1939-09-01" }, [{ expeditionary: { from: "GER", to: "SLK", divisions: 1 } }])];
    run(s, 24 * 3);
    const v = Object.values(s.units).find((u) => u.lentFrom === "GER")!;
    expect(v.owner).toBe("SLK");
    expect(v.location).toBe("c");
    expect(v.volunteer).toBe(true);
    s.wars = [];
    run(s, 24);
    expect(v.owner).toBe("GER");
    expect(v.volunteer).toBeUndefined();
  });
});

describe("lägesevents: platshållare, AI-val, separatfred, sidbyte och ny huvudstad", () => {
  const opt = (id: string, effects: unknown[], extra: Partial<EventDef["options"][number]> = {}): EventDef["options"][number] => ({ id, text: id, ai_weight: 1, historical: false, effects: effects as Effect[], ...extra });
  function world() {
    const s = makeState();
    s.nations.GER!.capital = "a";
    s.nations.POL!.capital = "x";
    s.humanNations = [];
    s.settings = { historicalAI: true };
    addWar(s, "GER", "POL");
    return s;
  }

  it('"*" och THIS/ENEMY: eventet gäller den som förlorat huvudstaden, med fienden ifylld', () => {
    const s = world();
    s.provinces.x!.controller = "GER";
    addUnit(s, "g1", "GER", "x");
    s.events = [
      {
        id: "flees", title: "{THIS} flees", description: "{ENEMY} holds the capital", fire_for: ["*"], mean_time_to_happen_days: 0,
        trigger: { all: [{ at_war_any: { nation: "THIS" } }, { capital_lost: { nation: "THIS" } }, { enemy_near: { nation: "THIS" } }] } as Condition,
        options: [opt("move", [{ move_capital: { nation: "THIS" } }, { add_dissent: { nation: "ENEMY", amount: 7 } }], { historical: true })],
      },
    ];
    const ev = run(s, 24);
    expect(s.firedEvents["flees:POL"]).toBeDefined();
    expect(s.firedEvents["flees:GER"]).toBeUndefined();
    expect(s.nations.POL!.capital).toBe("y");
    expect(s.economy.GER?.dissent).toBeGreaterThan(1); // 7 minus glädjen över erövringen
    const r = ev.find((e) => e.type === "eventResolved");
    expect(r && "bind" in r ? r.bind : undefined).toEqual({ THIS: "POL", ENEMY: "GER", ENEMY_LEADER: "GER" });
    expect(bindText(s, "{THIS} flees from {ENEMY}", { THIS: "POL", ENEMY: "GER" })).toBe("Poland flees from Germany");
  });

  it("AI-alternativ visas inte för spelare och väljs inte åt dem", () => {
    const s = world();
    s.humanNations = ["POL"];
    const def: EventDef = { id: "e", title: "", description: "", fire_for: ["POL"], mean_time_to_happen_days: 0, trigger: { at_war_any: { nation: "POL" } } as Condition, options: [opt("peace", [], { ai_only: true, historical: true }), opt("fight", [])] };
    expect(optionsFor(s, def, "POL").map((o) => o.id)).toEqual(["fight"]);
    s.events = [def];
    run(s, 24);
    expect(applyOrder(s, "POL", { type: "eventChoice", key: "e:POL", option: "peace" })).toMatchObject({ ok: false, reason: "Unknown option" });
    s.tick += EVENT_DEADLINE_HOURS + 1;
    run(s, 1);
    expect(s.eventChoices?.["e:POL"]).toBe("fight");
  });

  it("separatfred avträder det fienden håller, och sidbyte ger krig mot den gamla ledaren", () => {
    const s = world();
    s.factions = [
      { id: "axis", name: "Axis", leader: "GER", members: ["GER"], color: "#555" },
      { id: "allies", name: "Allies", leader: "SWE", members: ["SWE", "POL"], color: "#36c" },
    ];
    s.provinces.x!.controller = "GER";
    s.events = [ { id: "p", title: "", description: "", fire_for: ["POL"], mean_time_to_happen_days: 0, trigger: { at_war_any: { nation: "POL" } } as Condition, options: [opt("p", [{ separate_peace: { nation: "POL", with: "GER", cede: true } }], { historical: true })] } ];
    run(s, 24);
    expect(atWar(s, "GER", "POL")).toBe(false);
    expect(s.provinces.x!.owner).toBe("GER");
    expect(s.factions.find((f) => f.id === "allies")!.members).toEqual(["SWE"]);

    const t = world();
    t.factions = [
      { id: "axis", name: "Axis", leader: "GER", members: ["GER"], color: "#555" },
      { id: "allies", name: "Allies", leader: "SWE", members: ["SWE", "POL"], color: "#36c" },
    ];
    t.wars = [];
    addWar(t, "SWE", "GER");
    addWar(t, "POL", "GER");
    t.events = [ { id: "s", title: "", description: "", fire_for: ["POL"], mean_time_to_happen_days: 0, trigger: { at_war_any: { nation: "POL" } } as Condition, options: [opt("s", [{ switch_side: { nation: "POL", faction: "GER" } }], { historical: true })] } ];
    run(t, 24);
    expect(t.factions.find((f) => f.id === "axis")!.members).toContain("POL");
    expect(atWar(t, "POL", "GER")).toBe(false);
    expect(atWar(t, "POL", "SWE")).toBe(true);
  });

  it("vapenstillestånd med exilregering: förbanden hos de allierade och en del av arbetskraften går till ledaren", () => {
    const s = world();
    s.factions = [{ id: "allies", name: "Allies", leader: "SWE", members: ["SWE", "POL"], color: "#36c" }];
    s.access = [["POL", "SWE"]];
    addUnit(s, "p1", "POL", "n"); // i Sverige
    addUnit(s, "p2", "POL", "y"); // hemma
    s.economy.POL = { ...emptyEconomy(), manpower: 100 };
    s.economy.SWE = { ...emptyEconomy(), manpower: 0 };
    s.provinces.x!.controller = "GER";
    s.events = [
      {
        id: "arm", title: "", description: "", fire_for: ["POL"], mean_time_to_happen_days: 0, trigger: { capital_lost: { nation: "THIS" } } as Condition,
        options: [opt("arm", [{ exile: { nation: "THIS", host: "ALLY_LEADER", share: 0.25 } }, { separate_peace: { nation: "THIS", with: "ENEMY", cede: true } }], { historical: true })],
      },
    ];
    run(s, 24);
    expect(s.units.p1!.owner).toBe("SWE");
    expect(s.units.p2!.owner).toBe("POL");
    expect(s.economy.SWE!.manpower).toBeGreaterThan(24);
    expect(s.provinces.x!.owner).toBe("GER");
    expect(atWar(s, "POL", "GER")).toBe(false);
  });

  it("krigspoäng och krigets längd som villkor", () => {
    const s = world();
    s.provinces.y!.controller = "GER";
    const day = (c: unknown) => checkCondition(s, c as Condition, s.startDate);
    expect(day({ war_score: { a: "POL", b: "GER", below: -20 } })).toBe(true);
    expect(day({ war_score: { a: "GER", b: "POL", above: 20 } })).toBe(true);
    expect(day({ war_score: { a: "GER", b: "SWE", above: -100 } })).toBe(false); // inte i krig
    expect(day({ at_war_days: { a: "GER", b: "POL", days: 10 } })).toBe(false);
    s.tick += 11 * 24;
    expect(day({ at_war_days: { a: "POL", b: "GER", days: 10 } })).toBe(true);
  });
});

describe("neutralitetsåren: handelsstopp, lån och arrende, fartyg och lydstater via events", () => {
  it("handelsstopp bryter avtal och stoppar nya; lån och arrende flyttar IC längs handelsvägen", () => {
    const s = makeState();
    s.humanNations = [];
    s.economy.GER = { ...emptyEconomy(), ic: 100, stock: { oil: 100 } };
    s.economy.SWE = { ...emptyEconomy(), ic: 20, stock: {} };
    s.trades = [{ id: "t1", exporter: "GER", importer: "SWE", resource: "oil", amount: 1, price: 0.3, since: 0 }];
    applyEffectsForTest(s, [{ embargo: { from: "GER", to: "SWE", resources: ["oil"] } }, { lend_lease: { from: "GER", to: "SWE", share: 0.1 } }]);
    expect(embargoed(s, "GER", "SWE", "oil")).toBe(true);
    expect(embargoed(s, "GER", "SWE", "coal")).toBe(false);
    const ev: SimEvent[] = [];
    const delta = runTrade(s, ev);
    expect(s.trades).toHaveLength(0);
    expect(ev.some((e) => e.type === "tradeEnded" && e.reason === "embargo")).toBe(true);
    expect(delta.get("GER")).toBeCloseTo(-10);
    expect(delta.get("SWE")).toBeCloseTo(10);
    expect(proposeTrade(s, "SWE", "GER", "oil", 1, true, [])).toMatch(/embargo/);
    applyEffectsForTest(s, [{ end_embargo: { from: "GER", to: "SWE" } }]);
    expect(embargoed(s, "GER", "SWE", "oil")).toBe(false);
  });
});

describe("inrikes och ekonomi: teknikbyte, forskningsbonus, evakueringsrätt och råvaror", () => {
  it("effekterna verkar", () => {
    const s = makeState();
    s.technologies = {
      t1: { id: "t1", name: "T1", area: "electronics", year: 1936, days: 10, requires: [], effects: [] },
      t2: { id: "t2", name: "T2", area: "electronics", year: 1937, days: 10, requires: ["t1"], effects: [] },
    } as unknown as GameState["technologies"];
    s.research = { GER: { done: ["t1", "t2"], active: [], queue: [], progress: {} }, SWE: { done: [], active: [], queue: [], progress: {} } };
    s.economy.SWE = { ...emptyEconomy(), stock: { food: 10 } };
    applyEffectsForTest(s, [
      { share_techs: { from: "GER", to: "SWE", techs: ["t2", "t1"] } },
      { research_bonus: { nation: "SWE", area: "secret", amount: 0.3 } },
      { organise_evacuation: { nation: "SWE", speed: 1.15 } },
      { add_resource: { nation: "SWE", resource: "food", amount: -15 } },
    ]);
    expect(s.research.SWE!.done).toEqual(["t1", "t2"]);
    expect(s.research.SWE!.bonus?.secret).toBeCloseTo(0.3);
    expect(s.nations.SWE!.evacuationSpeed).toBe(1.15);
    expect(s.economy.SWE!.stock!.food).toBe(0);
  });
});

function applyEffectsForTest(s: GameState, effects: unknown[]) {
  s.events = [{ id: `fx${s.tick}`, title: "", description: "", fire_for: ["GER"], mean_time_to_happen_days: 0, trigger: { date_after: "1900-01-01" } as Condition, options: [{ id: "a", text: "", ai_weight: 1, historical: true, effects: effects as Effect[] }] }];
  s.humanNations = s.humanNations.filter((t) => t !== "GER");
  s.settings = { historicalAI: true };
  const ev: SimEvent[] = [];
  processEvents(s, ev, true);
  s.tick++;
}

describe("AI steg 2: järnväg och evakuering", () => {
  function chain() {
    const s = makeState();
    const prov = (id: string, owner: string, neighbors: string[], x: number) => ({ id, name: id, owner, controller: owner, terrain: "plains" as const, infra: 1, neighbors, x, y: 0, core: owner });
    s.provinces = {};
    for (let i = 0; i <= 9; i++) s.provinces[`g${i}`] = prov(`g${i}`, "GER", [i > 0 ? `g${i - 1}` : "", i < 9 ? `g${i + 1}` : "p0"].filter(Boolean), i * 100);
    s.provinces.p0 = prov("p0", "POL", ["g9", "p1"], 1000);
    s.provinces.p1 = prov("p1", "POL", ["p0"], 1100);
    s.nations.GER!.capital = "g0";
    s.nations.POL!.capital = "p1";
    s.humanNations = ["POL"];
    s.settings = { historicalAI: true };
    s.economy.GER = { ...emptyEconomy(), ic: 100 };
    addWar(s, "GER", "POL");
    return s;
  }

  it("en reserv långt från fronten åker tåg", () => {
    const s = chain();
    addUnit(s, "r1", "GER", "g0");
    for (const id of ["e1", "e2", "e3"]) addUnit(s, id, "POL", "p0");
    run(s, AI_INTERVAL + 1);
    expect(s.units.r1?.rail?.to ?? Object.values(s.railTransit ?? {})[0]?.to).toBe("g9");
  });

  it("en planekonomi med fast grepp evakuerar industrin nära fronten bakåt", () => {
    const s = chain();
    s.policies = { GER: { democratic: 5, political_left: -5, hawk_dove: 0, interventionism: 0, free_market: 5, standing_army: 0 } };
    s.provinces.g8!.industry = 5.5;
    addUnit(s, "e1", "POL", "p0");
    addUnit(s, "d1", "GER", "g9");
    s.tick = 23;
    run(s, 2);
    const e = s.evacuations?.find((x) => x.from === "g8");
    expect(e?.to).toBe("g0");
  });
});

describe("divisionschefer och staben (commanders.ts)", () => {
  const setup = () => {
    const s = makeState();
    s.leaders = {
      man: { id: "man", nation: "GER", name: "Erich von Manstein", rank: 2, skill: 4, traits: [] },
      gud: { id: "gud", nation: "GER", name: "Heinz Guderian", rank: 1, skill: 3, traits: [] },
    };
    for (let i = 0; i < 6; i++) addUnit(s, `g${i}`, "GER", "a");
    addUnit(s, "g6", "GER", "b");
    addUnit(s, "g7", "GER", "c");
    return s;
  };
  const own = (s: GameState) => Object.values(s.units).filter((u) => u.owner === "GER");

  it("staben ger varje division en befälhavare, och befintliga arméer rörs inte", () => {
    const s = setup();
    const first = own(s).find((u) => own(s).filter((v) => v.location === u.location).length >= 2)!;
    const pair = own(s).filter((u) => u.location === first.location).slice(0, 2).map((u) => u.id);
    expect(applyOrder(s, "GER", { type: "createArmy", name: "Mine", unitIds: pair }).ok).toBe(true);
    expect(applyOrder(s, "GER", { type: "assignCommanders" }).ok).toBe(true);
    for (const u of own(s)) expect(commandOf(s, u), u.name).not.toBeNull();
    expect(armyOf(s, pair[0]!)!.name).toBe("Mine");
    expect(armyOf(s, pair[0]!)!.units).toEqual(pair);
    const armies = (Object.values(s.armies!) as Army[]).filter((a) => a.owner === "GER");
    expect(new Set(armies.map((a) => a.leader)).size).toBe(armies.length);
    for (const a of armies) if (a.name !== "Mine") expect(commandFactor(s, a)).toBe(1);
    expect(applyOrder(s, "GER", { type: "assignCommanders" }).ok).toBe(false);
  });

  it("en ensam division får en divisionschef; slås den ihop blir det en kår utan honom", () => {
    const s = setup();
    applyOrder(s, "GER", { type: "assignCommanders" });
    const lone: Army[] = (Object.values(s.armies!) as Army[]).filter((a) => a.owner === "GER" && a.units.length === 1);
    expect(lone.length).toBeGreaterThan(0);
    const a = lone[0]!;
    expect(leaderRank(s, s.leaders![a.leader!]!)).toBe(0);
    expect(rankTitle(s, s.leaders![a.leader!]!)).toBe("Major General");
    expect(a.name).toBe(s.units[a.units[0]!]!.name);
    const other = lone[1]!.units[0]!;
    s.units[other]!.location = s.units[a.units[0]!]!.location;
    expect(applyOrder(s, "GER", { type: "addToArmy", armyId: a.id, unitIds: [other] }).ok).toBe(true);
    expect(a.leader).toBeUndefined();
    expect(a.name).toMatch(/Corps$/);
  });

  it("varje dag bara om spelaren bett om det; en svag officerskår ger sämre nya chefer", () => {
    const s = setup();
    step(s);
    expect((Object.values(s.armies ?? {}) as Army[]).some((a) => a.owner === "GER")).toBe(false);
    applyOrder(s, "GER", { type: "assignCommanders", auto: true });
    const u = own(s)[0]!;
    applyOrder(s, "GER", { type: "removeFromArmy", unitIds: [u.id] });
    for (let i = 0; i < 25; i++) step(s);
    expect(commandOf(s, s.units[u.id]!)).not.toBeNull();
    const mean = (officers: number) => {
      const t = setup();
      t.economy!.GER = { ...emptyEconomy(), officers, officerNeed: 100 };
      let n = 0;
      for (let i = 0; i < 200; i++) n += commission(t, "GER", 0).skill;
      return n / 200;
    };
    expect(mean(100)).toBeGreaterThan(mean(30) + 0.2);
  });
});

describe("hamnkapacitet", () => {
  /** Tyskt brohuvud i y (polsk kust); x ligger emellan och är polskt. */
  function overseas(n: number) {
    const s = makeState();
    s.nations.GER!.capital = "a";
    s.nations.POL!.capital = "x";
    s.wars.push(["GER", "POL"]);
    for (const id of ["a", "y"]) s.provinces[id]!.coastal = true;
    s.provinces.y!.controller = "GER";
    for (let i = 0; i < n; i++) addUnit(s, `g${i}`, "GER", "y");
    return s;
  }

  it("hemlandet har ingen gräns, ett område utan landväg har det", () => {
    const s = overseas(1);
    expect(overseasArea(s, "GER", "b")).toBeNull();
    expect(overseasArea(s, "GER", "y")!.load).toBe(1);
  });

  it("en marinbas höjer kapaciteten och en sprängd gör det inte", () => {
    const s = overseas(1);
    const bare = overseasArea(s, "GER", "y")!.capacity;
    s.provinces.y!.navalBase = 6;
    expect(overseasArea(s, "GER", "y")!.capacity).toBeCloseTo(bare + 6 * PORT_DIVISIONS);
    s.provinces.y!.portWrecked = s.tick + 1000;
    expect(overseasArea(s, "GER", "y")!.capacity).toBeCloseTo(bare);
  });

  it("för många divisioner sänker försörjningen för alla, men inte under golvet", () => {
    const few = overseas(2), many = overseas(14), far = overseas(200);
    for (const s of [few, many, far]) computeSupply(s);
    expect(few.supply!.GER!.y).toBeGreaterThan(0);
    const f = overseasFactor(overseasArea(many, "GER", "y")!);
    expect(f).toBeLessThan(1);
    expect(many.supply!.GER!.y).toBeCloseTo(few.supply!.GER!.y! * f, 1);
    expect(overseasFactor(overseasArea(far, "GER", "y")!)).toBe(OVERLOAD_FLOOR);
  });

  it("en allierad med sin huvudstad i området belastar inte hamnarna", () => {
    const s = overseas(0);
    s.provinces.y!.owner = "POL";
    s.provinces.y!.controller = "POL";
    s.nations.POL!.capital = "y";
    s.wars = [];
    s.provinces.x!.owner = s.provinces.x!.controller = "SWE"; // ingen landväg
    s.factions = [{ id: "f", name: "F", members: ["GER", "POL"], leader: "GER" } as never];
    addUnit(s, "p1", "POL", "y");
    addUnit(s, "g1", "GER", "y");
    expect(overseasArea(s, "GER", "y")!.load).toBe(1);
  });

  it("AI:n slår tillbaka ett brohuvud trots en hotad front", () => {
    const s = overseas(0);
    s.humanNations = ["POL"];
    s.provinces.y!.controller = "POL";
    s.provinces.c!.controller = "POL";
    for (let i = 0; i < 24; i++) addUnit(s, `g${String(i).padStart(2, "0")}`, "GER", i < 20 ? "b" : "a");
    for (let i = 0; i < 4; i++) addUnit(s, `pc${i}`, "POL", "c");
    for (let i = 0; i < 12; i++) addUnit(s, `px${i}`, "POL", "x");
    run(s, 24 * 25);
    expect(s.provinces.c!.controller).toBe("GER");
  });
});

describe("lydstatens fred", () => {
  it("drar inte med sig herren ur kriget, men herrens fred gäller också lydstaten", () => {
    const setup = () => {
      const s = makeState();
      s.puppets = { SWE: "GER" };
      s.wars = [["GER", "POL"], ["POL", "SWE"]];
      return s;
    };
    const a = setup();
    signPeace(a, { from: "POL", to: "SWE", demands: [], concessions: [] }, []);
    expect(a.wars).toEqual([["GER", "POL"]]);
    const b = setup();
    signPeace(b, { from: "POL", to: "GER", demands: [], concessions: [] }, []);
    expect(b.wars).toEqual([]);
  });
});

describe("inringning", () => {
  it("en avskuren armé bryter sig ut i stället för att stå still", () => {
    // a (GER, huvudstad) – b (POL, en division) – c (GER, avskuren armé).
    const s = makeState();
    s.humanNations = ["POL"];
    s.nations.GER!.capital = "a";
    s.wars.push(["GER", "POL"]);
    s.provinces.b!.controller = "POL";
    addUnit(s, "p1", "POL", "b");
    for (let i = 0; i < 5; i++) addUnit(s, `g${i}`, "GER", "c");
    run(s, 24 * 5);
    expect(s.provinces.b!.controller).toBe("GER");
    expect(Object.values(s.units).filter((u) => u.owner === "GER").length).toBe(5);
  });
});

describe("anfall med dålig försörjning", () => {
  it("försvagar anfallaren mer än försvararen, utom den som nyss skars av", () => {
    const s = makeState();
    const u = addUnit(s, "g1", "GER", "b");
    s.supply = { GER: { b: 1 } };
    expect(supplyAttackFactor(s, u)).toBe(1);
    s.supply = { GER: { b: 0.4 } };
    expect(supplyAttackFactor(s, u) * supplyCombatFactor(s, u)).toBeCloseTo(0.46);
    s.supply = { GER: { b: 0 } };
    u.cutSince = s.tick;
    expect(supplyAttackFactor(s, u)).toBe(1);
    s.tick += 24 * 10;
    expect(supplyAttackFactor(s, u)).toBeCloseTo(0.2);
  });
});

describe("räkningen av förband", () => {
  it("skiljer på start, producerade, kvar och förlorade", () => {
    const s = makeState();
    s.economy = { GER: { queue: [], built: {} } as never };
    addUnit(s, "g1", "GER", "a");
    addUnit(s, "g2", "GER", "b");
    initForceTally(s);
    addUnit(s, "g3", "GER", "b");
    noteProduced(s, "GER", s.units.g3!.type);
    delete s.units.g1;
    delete s.units.g2;
    expect(forceTally(s, "GER")).toEqual([{ type: s.units.g3!.type, cls: "land", start: 2, produced: 1, now: 1, gone: 2 }]);
    expect(forceTotals(s, "GER").land.gone).toBe(2);
  });
});

describe("misslyckade landstigningar", () => {
  it("kostar en demokrati mer missnöje än en vanlig förlust, men inte en diktatur", () => {
    const loss = (gov: string, landing: boolean) => {
      const s = makeState();
      s.nations.GER!.government = gov as never;
      s.economy = { GER: { queue: [], built: {}, dissent: 10 } as never };
      addUnit(s, "g1", "GER", "a");
      noteDissentEvents(s, [{ type: "unitDestroyed", unitId: "x", owner: "GER", name: "x", province: "c", ...(landing ? { landing: true } : {}) }]);
      dailyDissent(s, []);
      return s.economy.GER!.dissent!;
    };
    expect(loss("democracy", true)).toBeGreaterThan(loss("democracy", false));
    expect(loss("authoritarian", true)).toBe(loss("authoritarian", false));
  });
});

describe("säcken", () => {
  it("AI:n drar ut armén innan halsen faller", () => {
    // Kedjan a – b – c: armén i c hänger på b, där fienden (x) är mycket starkare än vakten.
    const s = makeState();
    s.humanNations = ["POL"];
    s.nations.GER!.capital = "a";
    s.nations.POL!.capital = "x";
    s.wars.push(["GER", "POL"]);
    for (let i = 0; i < 8; i++) addUnit(s, `ga${i}`, "GER", "a");
    addUnit(s, "gb", "GER", "b");
    for (let i = 0; i < 14; i++) addUnit(s, `gc${String(i).padStart(2, "0")}`, "GER", "c");
    for (let i = 0; i < 40; i++) addUnit(s, `p${i}`, "POL", "x");
    run(s, 24 * 3);
    const left = Object.values(s.units).filter((u) => u.owner === "GER" && u.location === "c" && u.path.length === 0).length;
    expect(left).toBeLessThan(5);
  });
});

describe("uppsättning utan huvudstad", () => {
  it("nya divisioner sätts upp också när försörjningen är begränsad", () => {
    const s = makeState();
    s.supply = { GER: { a: 0, b: 0.6, c: 0.6 } };
    s.nations.GER!.capital = "a";
    s.provinces.a!.controller = "POL";
    expect(deployLocation(s, "GER")).not.toBeNull();
    expect(raiseLocation(s, "GER")).not.toBeNull();
  });
});

describe("huvudstaden flyttar", () => {
  it("till en egen provins utan kostnad när den faller, och hem när den befrias", () => {
    const s = makeState();
    s.humanNations = ["GER", "POL"];
    s.nations.POL!.capital = "y";
    s.provinces.x!.victoryPoints = 10; // Polen håller ut
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    s.provinces.y!.controller = "GER";
    const ev = run(s, 24);
    expect(s.nations.POL!.capital).toBe("x");
    expect(s.nations.POL!.homeCapital).toBe("y");
    expect(ev.filter((e) => e.type === "capitalMoved").length).toBe(1);
    expect(s.economy.POL?.dissentDrivers?.territory ?? 0).toBeLessThan(6);
    expect(capitulationStatus(s, "POL").capitalLost).toBe(true); // den gamla räknas
    s.provinces.y!.controller = "POL";
    run(s, 1);
    expect(s.nations.POL!.capital).toBe("y");
    expect(s.nations.POL!.homeCapital).toBeUndefined();
  });
});

describe("ersättarna", () => {
  it("pansar kostar mer industri per förlust än infanteri", () => {
    expect(REINFORCE_COST_PER_POINT.vehicles).toBeGreaterThan(1.5 * REINFORCE_COST_PER_POINT.infantry);
  });
});

describe("ockupationspolitiken", () => {
  function occupied(policy?: "cooperation" | "exploitation") {
    const s = makeState();
    s.humanNations = ["GER", "POL"];
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    s.provinces.x!.controller = "GER";
    s.nations.POL!.capital = "y";
    economyOf(s, "GER");
    if (policy) expect(setOccupation(s, "GER", policy)).toBeNull();
    return s;
  }
  it("utsugning ger mer industri och mer motstånd, samarbete tvärtom", () => {
    const a = occupied("cooperation"), b = occupied(), c = occupied("exploitation");
    expect(industryShare(a, a.provinces.x!)).toBeLessThan(industryShare(b, b.provinces.x!));
    expect(industryShare(c, c.provinces.x!)).toBeGreaterThan(industryShare(b, b.provinces.x!));
    for (const s of [a, b, c]) run(s, 24 * 20);
    expect(a.provinces.x!.resistance ?? 0).toBeLessThan(b.provinces.x!.resistance!);
    expect(c.provinces.x!.resistance!).toBeGreaterThan(b.provinces.x!.resistance!);
  });
  it("en demokrati kan inte suga ut, och politiken ligger fast en tid", () => {
    const s = occupied("cooperation");
    expect(applyOrder(s, "GER", { type: "setOccupation", policy: "exploitation" }).ok).toBe(false);
    s.tick += 24 * 91;
    expect(applyOrder(s, "GER", { type: "setOccupation", policy: "exploitation" }).ok).toBe(true);
    s.nations.POL!.government = "democracy";
    economyOf(s, "POL");
    expect(setOccupation(s, "POL", "exploitation")).toMatch(/democracy/);
  });
});

describe("civil olja", () => {
  it("ransoneras i krigsekonomin, går efter förbanden och sänker industrin när den fattas", () => {
    const s = makeState();
    const econ = economyOf(s, "GER");
    econ.civilOil = 0.1;
    econ.warEconomy = 0;
    const full = { coal: 9999, ore: 9999, rare: 9999, food: 9999 };
    econ.stock = { ...full, oil: 100 };
    runResources(s, econ, 100, undefined, 5);
    expect(econ.oilNeed).toBeCloseTo(15, 1);
    econ.warEconomy = 1;
    runResources(s, econ, 100, undefined, 5);
    expect(econ.oilNeed).toBeCloseTo(9, 1);
    econ.stock = { ...full, oil: 5 };
    expect(runResources(s, econ, 100, undefined, 5)).toBeCloseTo(100 * CIVIL_OIL_FLOOR, 0);
    expect(econ.oilFactor).toBe(1);
  });
  it("oljekris: bara för en sjömakt med underskott och krympande lager", () => {
    const s = makeState();
    const econ = economyOf(s, "GER");
    econ.oilNeed = 5;
    econ.stock = { coal: 0, ore: 0, rare: 0, food: 0, oil: 500 };
    expect(oilCrisis(s, "GER")).toBe(false);
    s.navalPowers = ["GER"];
    expect(oilCrisis(s, "GER")).toBe(true);
    econ.stock.oil = 5000;
    expect(oilCrisis(s, "GER")).toBe(false);
  });
});

describe("delning av råvaror", () => {
  it("den som snart står utan olja tar över en del av en välförsörjd allierads köp", () => {
    const s = makeState();
    s.humanNations = [];
    s.factions = [{ id: "f", name: "F", leader: "GER", members: ["GER", "POL"] }] as NonNullable<typeof s.factions>;
    s.nations.SWE = { ...s.nations.POL!, tag: "SWE", name: "Sweden", capital: "y" };
    s.provinces.y!.owner = s.provinces.y!.controller = "SWE";
    s.wars = [];
    for (const [tag, oil, need] of [["GER", 0, 10], ["POL", 1000, 5], ["SWE", 0, 0]] as const) {
      const e = economyOf(s, tag);
      e.stock = { coal: 0, ore: 0, rare: 0, food: 0, oil };
      e.oilNeed = need;
    }
    s.trades = [{ id: "t1", exporter: "SWE", importer: "POL", resource: "oil", amount: 6, price: 6, since: 0 }];
    s.tick = 0;
    runAITrade(s, []);
    const ger = s.trades.filter((t) => t.importer === "GER" && t.resource === "oil").reduce((n, t) => n + t.amount, 0);
    expect(ger).toBeGreaterThan(3);
  });
});

describe("statistiken", () => {
  it("mäter var tionde dag och döljer främmande nationers hemliga tal", () => {
    const s = makeState();
    s.humanNations = ["GER", "POL"];
    economyOf(s, "GER");
    economyOf(s, "POL");
    run(s, 24 * 25);
    expect(s.history!.map((p) => p.tick / 24)).toEqual([1, 10, 20]);
    const p = historyView(s, "GER", s.history![1]!);
    expect(p.nations.GER!.divisions).toBeDefined();
    expect(Object.keys(p.nations.POL!)).toEqual(["ic"]);
  });
});

describe("stridsfönstret", () => {
  function fight() {
    const s = makeState();
    s.humanNations = ["GER", "POL"];
    addUnit(s, "g1", "GER", "a");
    addUnit(s, "g2", "GER", "a");
    addUnit(s, "p1", "POL", "x");
    applyOrder(s, "GER", { type: "declareWar", target: "POL" });
    for (const id of ["g1", "g2"]) s.units[id]!.path = ["x"];
    s.units.p1!.strength = 63;
    s.units.p1!.experience = 40;
    s.units.p1!.entrench = 0.5;
    s.battles = battlesIn(s);
    return s;
  }
  it("divisionens faktorer ger samma eld och skydd som striden räknar med", () => {
    const s = fight();
    const b = s.battles.x!, r = reportOf(s, b);
    for (const [side, attacking] of [[r.attackers, true], [r.defenders, false]] as const) {
      for (const x of side.units) {
        const f = unitFactors(s, b, r, s.units[x.id]!, attacking);
        expect(f.fire.reduce((n, a) => n * a.value, f.baseFire)).toBeCloseTo(x.fire, 6);
        expect(f.protection.reduce((n, a) => n * a.value, f.baseProtection)).toBeCloseTo(x.protection, 6);
      }
    }
    expect(advantage(battleOutlook(s, b))).toBeGreaterThan(0.5);
  });
  it("motståndaren i en strid blir känd, avrundat och utan marschväg", () => {
    const s = fight();
    const v = fogFor(s, "GER");
    expect(v.units.p1).toMatchObject({ strength: 60, experience: 40, name: s.units.p1!.name });
    expect(v.battles.x!.outlook!.attackers).toBeGreaterThan(v.battles.x!.outlook!.defenders);
  });
});
