import { checkScenario, listScenarios, loadScenario } from "./index.js";

let failed = false;
for (const id of listScenarios()) {
  try {
    const { scenario, events } = loadScenario(id);
    const errors = checkScenario(scenario, events);
    if (errors.length) {
      failed = true;
      console.error(`✗ ${id}`);
      for (const e of errors) console.error(`   - ${e}`);
    } else {
      console.log(
        `✓ ${id}: ${scenario.provinces.length} provinser, ${scenario.nations.length} nationer, ` +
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
