import { describe, expect, it } from "vitest";
import {
  applyOrder,
  dateAt,
  findPath,
  formatDate,
  nextRandom,
  step,
  type GameState,
} from "../src/index.js";

function makeState(): GameState {
  const p = (id: string, owner: string, neighbors: string[], x: number) => ({
    id,
    name: id,
    owner,
    controller: owner,
    terrain: "plains" as const,
    infra: 1,
    neighbors,
    x,
    y: 0,
  });
  return {
    tick: 0,
    startDate: "1939-09-01",
    rngState: 42,
    provinces: {
      a: p("a", "GER", ["b"], 0),
      b: p("b", "GER", ["a", "c", "x"], 100),
      c: p("c", "GER", ["b"], 200),
      x: p("x", "POL", ["b"], 150),
    },
    nations: {
      GER: { tag: "GER", name: "Tyskland", color: "#666666" },
      POL: { tag: "POL", name: "Polen", color: "#aa5566" },
    },
    units: {
      u1: { id: "u1", owner: "GER", name: "Test", location: "a", strength: 100, path: [], progress: 0 },
    },
    nextUnitSeq: 2,
  };
}

describe("tid", () => {
  it("räknar datum från ticks", () => {
    expect(formatDate(dateAt("1939-09-01", 0))).toBe("1939-09-01 00:00");
    expect(formatDate(dateAt("1939-09-01", 24 * 30 + 5))).toBe("1939-10-01 05:00");
  });
});

describe("pathfinding", () => {
  it("hittar väg genom grafen", () => {
    expect(findPath(makeState(), "a", "c")).toEqual(["b", "c"]);
  });
  it("respekterar canEnter", () => {
    const s = makeState();
    expect(findPath(s, "a", "x", (p) => p.owner === "GER")).toBeNull();
  });
});

describe("ordrar och rörelse", () => {
  it("avvisar order för annans enhet", () => {
    const r = applyOrder(makeState(), "POL", { type: "move", unitId: "u1", target: "c" });
    expect(r.ok).toBe(false);
  });

  it("flyttar enheten längs vägen över tid", () => {
    const s = makeState();
    expect(applyOrder(s, "GER", { type: "move", unitId: "u1", target: "c" }).ok).toBe(true);
    const moved: string[] = [];
    for (let i = 0; i < 24 * 10 && s.units.u1!.path.length > 0; i++) {
      for (const e of step(s)) if (e.type === "unitMoved") moved.push(e.to);
    }
    expect(moved).toEqual(["b", "c"]);
    expect(s.units.u1!.location).toBe("c");
  });
});

describe("determinism", () => {
  it("samma seed ger samma slumpserie", () => {
    const a = makeState();
    const b = makeState();
    const ra = Array.from({ length: 5 }, () => nextRandom(a));
    const rb = Array.from({ length: 5 }, () => nextRandom(b));
    expect(ra).toEqual(rb);
  });

  it("samma ordrar ger identiskt state", () => {
    const run = () => {
      const s = makeState();
      applyOrder(s, "GER", { type: "move", unitId: "u1", target: "c" });
      for (let i = 0; i < 100; i++) step(s);
      return JSON.stringify(s);
    };
    expect(run()).toBe(run());
  });
});
