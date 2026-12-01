// The customer's carts and "Place order", S-C4 – S-C6 (BR-10 – BR-12, BR-11a, BR-11b, BR-15, CN-87,
// the M3-1 plan, B83), with the database passed in, so the tests run them on PGlite. The Server
// Actions of `actions/customer.ts` check the session and call these. Each write takes the customer's
// cart lock first, loads the State slice, runs the rule of `domain/logic.ts` and writes what changed
// (plan.md section 1.3, B24).
import 'server-only'
import { randomUUID } from 'node:crypto'
import { and, eq, inArray, lt, sql } from 'drizzle-orm'
import * as logic from '@/domain/logic'
import type { Clock, DateStr, Lang, NewLine, State } from '@/domain/types'
import { inTransaction, type AnyDb } from '@/server/db/client'
import { cartLines, dishes, orderCounters, serviceDays } from '@/server/db/schema'
import { loadCounter } from '@/server/load'
import { lockBuildings } from '@/server/locks'
import { customerState } from '@/server/menu'
import { saveState } from '@/server/save'

/**
 * `role`: of the account signed in; a shop account does not order (BR-15, AC57). `complete`: the
 * customer's profile is complete (BR-15); `at`: the server's moment of the action.
 */
export type CartDeps = { db: AnyDb; ctx: { me: string; lang: Lang; clock: Clock }; role: 'customer' | 'shop'; complete: boolean; at?: Date }

export type CartAnswer =
  { ok: true; id?: string; placed?: { code: string; total: number } } | { ok: false; error: logic.ErrorCode; left?: number }

/** Refused before any write: a shop account (AC57), an incomplete profile (AC16, AC278). */
function refused(deps: CartDeps): CartAnswer | null {
  if (deps.role !== 'customer') return { ok: false, error: 'notFound' }
  return deps.complete ? null : { ok: false, error: 'profileIncomplete' }
}

/** One cart write at a time per customer (two tabs, two devices), before any row lock. */
async function lockCart(tx: AnyDb, me: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`cart:${me}`}))`)
}

async function write(
  deps: CartDeps,
  rule: (s: State) => logic.Result,
  onRefused?: (s: State, error: logic.ErrorCode) => Partial<CartAnswer>,
): Promise<CartAnswer> {
  const no = refused(deps)
  if (no) return no
  return inTransaction(deps.db, async (tx) => {
    await lockCart(tx, deps.ctx.me)
    const before = await customerState(tx, deps.ctx)
    const r = rule(before)
    if (!r.ok) return { ...onRefused?.(before, r.error), ok: false as const, error: r.error }
    await saveState(tx, before, r.state, deps.at)
    return { ok: true as const, id: r.id }
  })
}

/**
 * "Add" on the day menu or the plate builder: the price is the server's (AC281, AC284). Past 99
 * portions, the answer says how many more the line takes in the cart held now (AC286).
 */
export function addToCart(deps: CartDeps, date: DateStr, line: NewLine): Promise<CartAnswer> {
  return write(
    deps,
    (s) => logic.addToCart(s, date, line, () => randomUUID()),
    (s, error) => (error === 'tooManyPortions' ? { left: logic.portionsLeft(s, date, line) } : {}),
  )
}

/** A line's quantity, 0 removing it ("+" refused on a blocked line, AC280). */
export function setCartQty(deps: CartDeps, date: DateStr, lineId: string, qty: number): Promise<CartAnswer> {
  return write(deps, (s) => logic.setCartQty(s, date, lineId, qty))
}

export function removeCartLine(deps: CartDeps, date: DateStr, lineId: string): Promise<CartAnswer> {
  return write(deps, (s) => logic.setCartQty(s, date, lineId, 0))
}

/**
 * "Place order" (BR-10 – BR-12, BR-11b). The building lock first, so a pending building picked in the
 * cart and merged meanwhile is found as the approved building of its name (CN-87, AC274); then the
 * day's counter row, created if missing and locked, so two orders at once get two codes (CN-20, B83).
 * A refusal for a price change keeps, for each line whose price differs from the one shown, the price
 * shown as its price to compare with (AC267, AC285); any other refusal writes nothing.
 */
export async function placeOrder(
  deps: CartDeps,
  date: DateStr,
  building: { id: string; name: string },
  note: string,
  shown: logic.ShownLine[],
): Promise<CartAnswer> {
  const no = refused(deps)
  if (no) return no
  return inTransaction(deps.db, async (tx) => {
    await lockBuildings(tx)
    await lockCart(tx, deps.ctx.me)
    // The rows the dish guards lock for update, locked for share: "Stop selling", a dish's Save and
    // a day's Save wait for this order, or this order waits for them and sees the change (BR-6, CN-62, CN-87).
    const held = await tx
      .select({ dishId: cartLines.dishId, picks: cartLines.picks })
      .from(cartLines)
      .where(and(eq(cartLines.customerId, deps.ctx.me), eq(cartLines.date, date)))
    const ids = [...new Set(held.flatMap((l) => (l.dishId ? [l.dishId] : l.picks)))]
    if (ids.length) await tx.select({ id: dishes.id }).from(dishes).where(inArray(dishes.id, ids)).for('share')
    await tx.select({ date: serviceDays.date }).from(serviceDays).where(eq(serviceDays.date, date)).for('share')
    await tx.insert(orderCounters).values({ date, last: 0 }).onConflictDoNothing()
    await tx.select({ date: orderCounters.date }).from(orderCounters).where(eq(orderCounters.date, date)).for('update')
    const state = await customerState(tx, deps.ctx)
    const before: State = { ...state, counters: { [date]: await loadCounter(tx, date) } }
    let buildingId = building.id
    if (!before.buildings.some((b) => b.id === buildingId)) {
      const approved = before.buildings.find((b) => b.state === 'approved' && logic.sameName(b.name, building.name))
      if (approved) buildingId = approved.id
    }
    const r = logic.placeOrder(before, date, buildingId, note, () => randomUUID(), shown)
    if (!r.ok) {
      if (r.error === 'priceChanged') await saveState(tx, before, logic.seePrices(before, date, shown))
      return { ok: false as const, error: r.error }
    }
    await saveState(tx, before, r.state, deps.at)
    const order = r.state.orders.find((o) => o.id === r.id)!
    return { ok: true as const, id: r.id, placed: { code: order.code, total: logic.orderTotal(order) } }
  })
}

/** The lines of the customer's carts of days before today are deleted (CN-87, AC279, B83). */
export async function dropPastCarts(db: AnyDb, me: string, today: DateStr): Promise<void> {
  await db.delete(cartLines).where(and(eq(cartLines.customerId, me), lt(cartLines.date, today)))
}
