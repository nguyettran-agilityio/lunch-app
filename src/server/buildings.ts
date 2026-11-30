// The shop's Buildings screen, S-S5 (BR-16, BR-18, CN-61, CN-84, the M2-3 plan, B76), with its
// database passed in, so the tests run it on PGlite. The Server Actions of `actions/shop.ts` check
// the shop role and call these. Each write takes the one building lock first (B76), then loads the
// slice, runs the rule of `domain/logic.ts` and writes what changed (plan.md section 1.3, B24).
import 'server-only'
import { randomUUID } from 'node:crypto'
import * as logic from '@/domain/logic'
import type { Clock, Lang, State } from '@/domain/types'
import type { ActionResult } from '@/screens/app'
import { inTransaction, type AnyDb } from '@/server/db/client'
import { loadBuildingsState } from '@/server/load'
import { lockBuildings } from '@/server/locks'
import { saveState } from '@/server/save'

export type BuildingsDeps = { db: AnyDb; ctx: { me: string; lang: Lang; clock: Clock } }

/** The Buildings page's data: every building, the customers and today's cutoff. */
export async function buildingsPage(deps: BuildingsDeps): Promise<State> {
  return loadBuildingsState(deps.db, deps.ctx)
}

async function write(deps: BuildingsDeps, rule: (s: State) => logic.Result): Promise<ActionResult> {
  return inTransaction(deps.db, async (tx) => {
    await lockBuildings(tx)
    const before = await loadBuildingsState(tx, deps.ctx)
    const r = rule(before)
    if (!r.ok) return { ok: false as const, error: r.error }
    await saveState(tx, before, r.state)
    return { ok: true as const, id: r.id }
  })
}

/** "Add building": approved at once (CN-61); an empty name or one that exists is refused (AC240, AC241). */
export function addBuilding(deps: BuildingsDeps, name: string, address: string, deliveryTime: number): Promise<ActionResult> {
  return write(deps, (s) => logic.addBuilding(s, name, address, deliveryTime, () => randomUUID()))
}

/** "Approve" with the card's address and time; pending buildings of the same name are merged (AC246, AC249). */
export function approveBuilding(deps: BuildingsDeps, id: string, address: string, deliveryTime: number): Promise<ActionResult> {
  return write(deps, (s) => logic.approveBuilding(s, id, address, deliveryTime))
}

/** "Save time": today keeps its time once past its cutoff (BR-18, AC245). */
export function setDeliveryTime(deps: BuildingsDeps, id: string, deliveryTime: number): Promise<ActionResult> {
  return write(deps, (s) => logic.setDeliveryTime(s, id, deliveryTime))
}
