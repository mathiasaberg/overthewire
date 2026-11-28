import { describe, expect, it } from "vitest";
import {
  applyOrder,
  atWar,
  dateAt,
  findPath,
  formatDate,
  nextRandom,
  step,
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
      infantry: { id: "infantry", name: "Infantry", symbol: "infantry", speed: 4, attack: 4, defense: 6, maxOrg: 60 },
    },
    units: {},
    wars: [],
    battles: {},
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
