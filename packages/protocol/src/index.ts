import { z } from "zod";
import type { GameState, SimEvent } from "@otw/sim";

/** Meddelanden klient → server. Allt som kommer in valideras med Zod på servern. */
export const ClientMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("join"), nation: z.string().regex(/^[A-Z]{3}$/), name: z.string().max(32) }),
  z.object({
    type: z.literal("order"),
    order: z.discriminatedUnion("type", [
      z.object({ type: z.literal("move"), unitId: z.string(), target: z.string() }),
      z.object({ type: z.literal("halt"), unitId: z.string() }),
    ]),
  }),
  z.object({ type: z.literal("setSpeed"), speed: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]) }),
  z.object({ type: z.literal("setPaused"), paused: z.boolean() }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

export interface PlayerInfo {
  name: string;
  nation: string;
}

/** Meddelanden server → klient. */
export type ServerMessage =
  | { type: "welcome"; mapId: string; you: PlayerInfo | null; snapshot: GameState; speed: number; paused: boolean; players: PlayerInfo[] }
  | { type: "events"; tick: number; events: SimEvent[] }
  | { type: "clock"; speed: number; paused: boolean; pausedBy: string[] }
  | { type: "players"; players: PlayerInfo[] }
  | { type: "orderRejected"; reason: string }
  | { type: "error"; message: string };

export function encode(msg: ServerMessage | ClientMessage): string {
  return JSON.stringify(msg);
}
