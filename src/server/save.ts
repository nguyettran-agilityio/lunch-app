// Writes what a rule of `domain/logic.ts` changed (plan.md section 1.3, step 5, B24): it compares
// the State slice before and after and writes only the difference, per entity. First built in
// PR M1-5, for buildings only; PR M2-1 adds the dish groups and the dishes (the base price is
// written by its Server Action, which creates the settings row, B71); each milestone adds its entities.
import 'server-only'
import { randomUUID } from 'node:crypto'
import { eq, inArray, sql } from 'drizzle-orm'
import { nameKey } from '@/domain/dishes'
import type { Building, DateStr, Dish, DishGroup, Line, State } from '@/domain/types'
import type { AnyDb } from '@/server/db/client'
import {
  buildingTimes,
  buildings,
  cartLines,
  dishGroups,
  dishes,
  orderCounters,
  orderHistory,
  orderLines,
  orders,
  profiles,
} from '@/server/db/schema'

/** The columns a cart or order line shares: a ready meal's dish, or a plate's picks. */
const lineDish = (l: Line) =>
  l.kind === 'fixed' ? { kind: 'fixed' as const, dishId: l.dishId, picks: [] } : { kind: 'plate' as const, dishId: null, picks: l.picks }

/** Every cart line of a State with its day and position, by id. */
function cartIndex(s: State): Map<string, { date: DateStr; line: Line; position: number }> {
  const index = new Map<string, { date: DateStr; line: Line; position: number }>()
  for (const [date, lines] of Object.entries(s.carts)) lines.forEach((line, position) => index.set(line.id, { date, line, position }))
  return index
}

/** The customer's cart lines (BR-11a, PR M3-1): added, changed (quantity, price last seen, position) and removed. */
async function saveCarts(db: AnyDb, before: State, after: State): Promise<void> {
  const was = cartIndex(before)
  const now = cartIndex(after)
  for (const [id, { date, line, position }] of now) {
    const old = was.get(id)
    if (!old)
      await db
        .insert(cartLines)
        .values({ id, customerId: after.me, date, ...lineDish(line), qty: line.qty, addedPrice: line.unitPrice, position })
    else if (old.line.qty !== line.qty || old.line.unitPrice !== line.unitPrice || old.position !== position)
      await db.update(cartLines).set({ qty: line.qty, addedPrice: line.unitPrice, position }).where(eq(cartLines.id, id))
  }
  const gone = [...was.keys()].filter((id) => !now.has(id))
  if (gone.length) await db.delete(cartLines).where(inArray(cartLines.id, gone))
}

/** "2026-12-02 08:15" of Vietnam time as a moment; seconds come from `at` when it is that minute. */
function toMoment(stamp: string, at: Date | undefined): Date {
  const moment = new Date(`${stamp.replace(' ', 'T')}:00+07:00`)
  return at && Math.abs(at.getTime() - moment.getTime()) < 60_000 ? at : moment
}

/**
 * New orders with their lines and history (PR M3-1), and orders moved to another building by a
 * merge, whose version goes up (CN-84, AC246, plan.md section 1.3). Run before merged buildings are
 * deleted. `at` is the server's moment of the action, so orders placed in the same minute keep their order.
 */
async function saveOrders(db: AnyDb, before: State, after: State, at: Date | undefined): Promise<void> {
  const old = new Map(before.orders.map((o) => [o.id, o]))
  for (const o of after.orders) {
    const was = old.get(o.id)
    if (!was) {
      const history = o.history.map((h) => ({ at: toMoment(h.at, at), entry: h }))
      await db.insert(orders).values({
        id: o.id,
        code: o.code,
        customerId: o.customerId,
        date: o.date,
        buildingId: o.buildingId,
        note: o.note,
        status: o.status,
        received: o.received,
        missing: o.missing,
        endReason: o.endReason,
        kept: o.kept,
        shopNote: o.shopNote,
        refundTo: o.refundTo,
        placedAt: history[0]?.at ?? at ?? new Date(),
      })
      if (o.lines.length)
        await db
          .insert(orderLines)
          .values(o.lines.map((l, position) => ({ id: l.id, orderId: o.id, ...lineDish(l), qty: l.qty, unitPrice: l.unitPrice, position })))
      if (history.length)
        await db.insert(orderHistory).values(
          // `data` is the entry without its time, which is the `at` column (plan.md section 2).
          history.map(({ at: moment, entry }) => ({
            id: randomUUID(),
            orderId: o.id,
            at: moment,
            kind: entry.kind,
            data: Object.fromEntries(Object.entries(entry).filter(([k]) => k !== 'at')),
          })),
        )
    } else if (was.buildingId !== o.buildingId) {
      await db
        .update(orders)
        .set({ buildingId: o.buildingId, version: sql`${orders.version} + 1` })
        .where(eq(orders.id, o.id))
    }
  }
}

/** The last order code number of each day that changed (CN-20, B83). */
async function saveCounters(db: AnyDb, before: State, after: State): Promise<void> {
  for (const [date, last] of Object.entries(after.counters ?? {})) {
    if (before.counters?.[date] === last) continue
    await db.insert(orderCounters).values({ date, last }).onConflictDoUpdate({ target: orderCounters.date, set: { last } })
  }
}

const buildingColumns = (b: Building) => ({
  name: b.name,
  address: b.address,
  deliveryTime: b.deliveryTime,
  state: b.state,
  proposedBy: b.proposedBy,
})

const groupColumns = (g: DishGroup) => ({
  name: g.name,
  nameKey: nameKey(g.name),
  min: g.min,
  max: g.max,
  included: g.included,
  extraFee: g.extraFee,
  position: g.position,
})

const dishColumns = (d: Dish) => ({
  name: d.name,
  nameKey: nameKey(d.name),
  description: d.description,
  nameEn: d.nameEn ?? null,
  descriptionEn: d.descriptionEn ?? null,
  photoPath: d.photoPath,
  drawing: d.drawing,
  price: d.price,
  groupId: d.groupId,
  surcharge: d.surcharge,
  active: d.active,
})

const same = <T>(columns: (x: T) => object, a: T, b: T) => JSON.stringify(columns(a)) === JSON.stringify(columns(b))

/**
 * Inserts the new rows, updates the changed ones and deletes the removed ones (no dish is ever
 * deleted). `at` is the server's moment of the action, kept on new orders and their history.
 */
export async function saveState(db: AnyDb, before: State, after: State, at?: Date): Promise<void> {
  const oldBuildings = new Map(before.buildings.map((b) => [b.id, b]))
  const nowBuildings = new Set(after.buildings.map((b) => b.id))
  for (const b of after.buildings) {
    const was = oldBuildings.get(b.id)
    if (!was) await db.insert(buildings).values({ id: b.id, ...buildingColumns(b) })
    else if (!same(buildingColumns, was, b)) await db.update(buildings).set(buildingColumns(b)).where(eq(buildings.id, b.id))
  }
  // Earlier delivery times are only ever added (BR-18, B76): one row per building and day.
  for (const b of after.buildings) {
    const had = new Set((oldBuildings.get(b.id)?.past ?? []).map((e) => e.until))
    const added = b.past.filter((e) => !had.has(e.until))
    if (added.length)
      await db
        .insert(buildingTimes)
        .values(added.map((e) => ({ buildingId: b.id, until: e.until, time: e.time })))
        .onConflictDoNothing()
  }
  // A customer's default moved by a merge (CN-84, AC246), before the merged buildings are deleted.
  const oldCustomers = new Map(before.customers.map((c) => [c.id, c]))
  for (const c of after.customers) {
    const was = oldCustomers.get(c.id)
    if (was && was.buildingId !== c.buildingId)
      await db
        .update(profiles)
        .set({ buildingId: c.buildingId || null })
        .where(eq(profiles.id, c.id))
  }
  // Orders, and the orders a merge moves, before the merged buildings are deleted (CN-84, CN-87).
  await saveOrders(db, before, after, at)
  await saveCounters(db, before, after)
  await saveCarts(db, before, after)
  const goneBuildings = before.buildings.filter((b) => !nowBuildings.has(b.id)).map((b) => b.id)
  if (goneBuildings.length) {
    await db.delete(buildingTimes).where(inArray(buildingTimes.buildingId, goneBuildings))
    await db.delete(buildings).where(inArray(buildings.id, goneBuildings))
  }

  // Groups first, so a dish can point at a new group; deleted groups last, after the dishes moved.
  const oldGroups = new Map(before.groups.map((g) => [g.id, g]))
  const nowGroups = new Set(after.groups.map((g) => g.id))
  for (const g of after.groups) {
    const was = oldGroups.get(g.id)
    if (!was) await db.insert(dishGroups).values({ id: g.id, ...groupColumns(g) })
    else if (!same(groupColumns, was, g)) await db.update(dishGroups).set(groupColumns(g)).where(eq(dishGroups.id, g.id))
  }
  const oldDishes = new Map(before.dishes.map((d) => [d.id, d]))
  for (const d of after.dishes) {
    const was = oldDishes.get(d.id)
    if (!was) await db.insert(dishes).values({ id: d.id, ...dishColumns(d) })
    else if (!same(dishColumns, was, d)) await db.update(dishes).set(dishColumns(d)).where(eq(dishes.id, d.id))
  }
  const goneGroups = before.groups.filter((g) => !nowGroups.has(g.id)).map((g) => g.id)
  if (goneGroups.length) await db.delete(dishGroups).where(inArray(dishGroups.id, goneGroups))
}
