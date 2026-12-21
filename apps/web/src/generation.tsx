import { allied, genericModelLabel, modelOf, nationModel, unitModelLabel, type GameState, type NationTag } from "@otw/sim";

/** Romerska siffror för generationen (I, II, III …), som i HoI2. */
export function roman(n: number): string {
  const table: [number, string][] = [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let out = "";
  for (const [v, s] of table) while (n >= v) (out += s), (n -= v);
  return out || "I";
}

/**
 * Generationsmärke för en division, ett fartyg eller en flygflottilj: I för grundmodellen, II för
 * den första modelltekniken och så vidare. Titeln visar modellens namn (t.ex. "Battleship 1936").
 * Visas bara för egna och allierades enheter.
 */
export function GenBadge({ state, you, owner, type, model }: { state: GameState; you: NationTag; owner: NationTag; type: string; model?: number }) {
  if (owner !== you && !allied(state, you, owner)) return null;
  const level = modelOf(state, { owner, type, model });
  const old = level < nationModel(state, owner, type);
  const national = unitModelLabel(state, { owner, type, model });
  const generic = genericModelLabel(state, type, level);
  const label = national !== generic ? `${national} – ${generic}` : generic;
  return (
    <span className={`genbadge${old ? " old" : ""}`} title={`${label}${old ? " – older than our latest model" : ""}`}>
      {roman(level + 1)}
    </span>
  );
}
