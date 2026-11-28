import { checkScenario, listScenarios, loadScenario } from "./index.js";

let failed = false;
for (const id of listScenarios()) {
  try {
    const loaded = loadScenario(id);
    const { scenario, events, map } = loaded;
    const errors = checkScenario(loaded);
    if (errors.length) {
      failed = true;
      console.error(`✗ ${id}`);
      for (const e of errors) console.error(`   - ${e}`);
    } else {
      console.log(
        `✓ ${id}: karta ${map.id} med ${map.provinces.length} provinser, ${scenario.nations.length} nationer, ` +
          `${scenario.units.length} enheter, ${events.length} events`,
      );
    }
  } catch (err) {
    failed = true;
    console.error(`✗ ${id}: kunde inte läsas`);
    console.error(err);
  }
}
process.exit(failed ? 1 : 0);
