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
    events: [],
    flags: {},
    firedEvents: {},
    pendingEvents: [],
    // Som standard spelas alla av människor, så att AI:n inte lägger sig i testerna.
    humanNations: ["GER", "POL", "SWE"],
    capitulated: [],
    settings: { historicalAI: false },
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
