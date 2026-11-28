import { z } from "zod";

const tag = z.string().regex(/^[A-Z]{3}$/, "Nationstaggar är tre versaler, t.ex. GER");
const provinceId = z.string().regex(/^[a-z0-9_]+$/, "Provins-id: gemener, siffror, _");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const ProvinceSchema = z.object({
  id: provinceId,
  name: z.string().min(1),
  owner: tag,
  controller: tag.optional(),
  terrain: z.enum(["plains", "forest", "hills", "mountain", "marsh", "urban"]),
  infra: z.number().min(0).max(1),
  neighbors: z.array(provinceId),
  x: z.number(),
  y: z.number(),
});

export const NationSchema = z.object({
  tag,
  name: z.string().min(1),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});

export const UnitSchema = z.object({
  owner: tag,
  name: z.string().min(1),
  location: provinceId,
  strength: z.number().min(0).max(100).default(100),
});

export const ScenarioSchema = z.object({
  id: z.string(),
  name: z.string(),
  startDate: isoDate,
  seed: z.number().int(),
  nations: z.array(NationSchema),
  provinces: z.array(ProvinceSchema),
  units: z.array(UnitSchema),
});

// ---- Events --------------------------------------------------------------

export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { date_after: string }
  | { flag: string }
  | { controls: { nation: string; province: string } }
  | { at_war: { a: string; b: string } }
  | { event_fired: string };

export const ConditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.object({ all: z.array(ConditionSchema) }).strict(),
    z.object({ any: z.array(ConditionSchema) }).strict(),
    z.object({ not: ConditionSchema }).strict(),
    z.object({ date_after: isoDate }).strict(),
    z.object({ flag: z.string() }).strict(),
    z.object({ controls: z.object({ nation: tag, province: provinceId }) }).strict(),
    z.object({ at_war: z.object({ a: tag, b: tag }) }).strict(),
    z.object({ event_fired: z.string() }).strict(),
  ]),
);

export const EffectSchema = z.union([
  z.object({ set_flag: z.string() }).strict(),
  z.object({ declare_war: z.object({ attacker: tag, defender: tag }) }).strict(),
  z.object({ transfer_province: z.object({ province: provinceId, to: tag }) }).strict(),
  z.object({ fire_event: z.string() }).strict(),
]);

export const EventSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]+$/),
  title: z.string(),
  description: z.string(),
  fire_for: z.array(tag).min(1),
  trigger: ConditionSchema,
  mean_time_to_happen_days: z.number().int().min(0).default(0),
  options: z
    .array(
      z.object({
        id: z.string(),
        text: z.string(),
        ai_weight: z.number().min(0).default(1),
        historical: z.boolean().default(false),
        effects: z.array(EffectSchema),
      }),
    )
    .min(1)
    .max(4),
});

export type ScenarioData = z.infer<typeof ScenarioSchema>;
export type EventData = z.infer<typeof EventSchema>;
export type Effect = z.infer<typeof EffectSchema>;
