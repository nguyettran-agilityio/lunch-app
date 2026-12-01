// The State slice a rule of `domain/logic.ts` needs, built from the database (plan.md section
// 1.3, step 3, B24). First built in PR M1-5, for buildings only; PR M2-1 adds the dish groups,
// the dishes and the shop settings; each milestone adds its entities.
import 'server-only'
import { and, asc, eq, inArray, or, type SQL } from 'drizzle-orm'
import { dayCutoff, defaultCutoffOf, type DayRow } from '@/domain/days'
import { stamp, vietnamNow } from '@/domain/time'
import type { Building, Clock, DateStr, Dish, DishGroup, HistoryEntry, Lang, Line, Order, RefundTo, State } from '@/domain/types'
import type { AnyDb } from '@/server/db/client'
import {
  buildingTimes,
  buildings,
  cartLines,
  dayMenu,
  dishGroups,
  dishes,
  orderCounters,
  orderHistory,
  orderLines,
  orders,
  profiles,
  serviceDays,
  shopSettings,
} from '@/server/db/schema'

export const toGroup = (r: typeof dishGroups.$inferSelect): DishGroup => ({
  id: r.id,
  name: r.name,
  min: r.min,
  max: r.max,
  included: r.included,
  extraFee: r.extraFee,
  position: r.position,
})

export const toDish = (r: typeof dishes.$inferSelect): Dish => ({
  id: r.id,
  name: r.name,
  description: r.description,
  ...(r.nameEn ? { nameEn: r.nameEn } : {}),
  ...(r.descriptionEn ? { descriptionEn: r.descriptionEn } : {}),
  price: r.price,
  groupId: r.groupId,
  surcharge: r.surcharge,
  photoPath: r.photoPath,
  drawing: r.drawing,
  active: r.active,
})

/** The shop's base price, or null while the settings row does not exist yet (B71). */
export async function loadBasePrice(db: AnyDb): Promise<number | null> {
  const [row] = await db.select({ basePrice: shopSettings.basePrice }).from(shopSettings)
  return row?.basePrice ?? null
}

/**
 * A State with the dish groups (in their order), every dish and the base price filled: what the
 * rules of the Dishes and Build-your-own rules screens need (S-S1, S-S2, B24). The base price is 0
 * while it is not set; the page reads it with `loadBasePrice` to show an empty field.
 */
export async function loadShopState(db: AnyDb, ctx: { me: string; lang: Lang; clock: Clock }): Promise<State> {
  const [groups, rows, basePrice] = await Promise.all([
    db.select().from(dishGroups).orderBy(asc(dishGroups.position)),
    db.select().from(dishes),
    loadBasePrice(db),
  ])
  return {
    ...emptyState(ctx),
    settings: { defaultCutoff: 0, bank: { name: '', account: '', holder: '' }, basePrice: basePrice ?? 0 },
    groups: groups.map(toGroup),
    dishes: rows.map(toDish),
  }
}

/** The settings of S-S4 as saved (PR M2-2); every value null while not saved yet (B73). */
export type SavedSettings = { defaultCutoff: number | null; bankBin: string | null; bankAccount: string | null; bankHolder: string | null }

export async function loadSettings(db: AnyDb): Promise<SavedSettings> {
  const [row] = await db
    .select({
      defaultCutoff: shopSettings.defaultCutoff,
      bankBin: shopSettings.bankBin,
      bankAccount: shopSettings.bankAccount,
      bankHolder: shopSettings.bankHolder,
    })
    .from(shopSettings)
  return row ?? { defaultCutoff: null, bankBin: null, bankAccount: null, bankHolder: null }
}

/** The stored rows of these days with their menus (S-S3, PR M2-2); a day with no row is not in the list. */
export async function loadDays(db: AnyDb, dates: DateStr[]): Promise<DayRow[]> {
  if (dates.length === 0) return []
  const [days, menus] = await Promise.all([
    db.select().from(serviceDays).where(inArray(serviceDays.date, dates)),
    db.select().from(dayMenu).where(inArray(dayMenu.date, dates)),
  ])
  return days.map((d) => ({
    date: d.date,
    cutoff: d.cutoff,
    lockedCutoff: d.lockedCutoff,
    closed: d.closed,
    menu: menus.filter((r) => r.date === d.date).map((r) => ({ dishId: r.dishId, kind: r.kind })),
  }))
}

/** Every dish, for the Days screen and its rules (PR M2-2). */
export async function loadDishes(db: AnyDb): Promise<Dish[]> {
  return (await db.select().from(dishes)).map(toDish)
}

function emptyState(ctx: { me: string; lang: Lang; clock: Clock }): State {
  return {
    lang: ctx.lang,
    clock: ctx.clock,
    me: ctx.me,
    settings: { defaultCutoff: 0, bank: { name: '', account: '', holder: '' }, basePrice: 0 },
    groups: [],
    dishes: [],
    days: [],
    buildings: [],
    customers: [],
    orders: [],
    carts: {},
    refundReminderSeen: null,
  }
}

type Row = typeof buildings.$inferSelect

export const toBuilding = (r: Row): Building => ({
  id: r.id,
  name: r.name,
  address: r.address,
  deliveryTime: r.deliveryTime,
  // Earlier delivery times (BR-18) are filled by `loadBuildingsState`; the profile does not need them.
  past: [],
  state: r.state,
  proposedBy: r.proposedBy,
})

/**
 * The buildings a customer may see and pick (BR-16, CN-25, CN-78): the approved ones, and the
 * pending ones they proposed. A declined building is left out, also their own default (AC188).
 */
export async function loadBuildings(db: AnyDb, me: string): Promise<Building[]> {
  const rows = await db
    .select()
    .from(buildings)
    .where(or(eq(buildings.state, 'approved'), and(eq(buildings.state, 'pending'), eq(buildings.proposedBy, me))))
    .orderBy(buildings.name)
  return rows.map(toBuilding)
}

/**
 * What the Buildings screen and its rules need (S-S5, PR M2-3, B24): every building with its earlier
 * delivery times, the customers with their default building (for "Proposed by" and the note of a
 * building nobody picked, CN-84), and today's cutoff, its own or the default, for BR-18. A customer
 * with no name yet is shown by their email (B76).
 */
export async function loadBuildingsState(db: AnyDb, ctx: { me: string; lang: Lang; clock: Clock }): Promise<State> {
  const [rows, times, people, settings, [today], sent] = await Promise.all([
    db.select().from(buildings),
    db.select().from(buildingTimes),
    db
      .select({ id: profiles.id, name: profiles.name, email: profiles.email, phone: profiles.phone, buildingId: profiles.buildingId })
      .from(profiles),
    loadSettings(db),
    loadDays(db, [ctx.clock.today]),
    // Each order's building and status only: a merge moves them, and they count for "Nobody has
    // picked it as their building" (CN-84, CN-87, AC246, AC283).
    db.select({ id: orders.id, buildingId: orders.buildingId, status: orders.status, date: orders.date }).from(orders),
  ])
  const defaultCutoff = defaultCutoffOf(settings.defaultCutoff)
  const base = emptyState(ctx)
  return {
    ...base,
    settings: { ...base.settings, defaultCutoff },
    days: [{ date: ctx.clock.today, menu: null, cutoff: dayCutoff(today, defaultCutoff), closed: today?.closed ?? false }],
    buildings: rows.map((r) => ({
      ...toBuilding(r),
      past: times.filter((t) => t.buildingId === r.id).map((t) => ({ until: t.until, time: t.time })),
    })),
    customers: people.map((p) => ({ id: p.id, name: p.name ?? p.email, phone: p.phone ?? '', buildingId: p.buildingId ?? '' })),
    orders: sent.map((o) => orderStub(o)),
  }
}

/** An order with only its id, day, building and status: what the Buildings screen's rules read. */
function orderStub(o: { id: string; buildingId: string; status: Order['status']; date: DateStr }): Order {
  return {
    id: o.id,
    code: '',
    customerId: '',
    date: o.date,
    buildingId: o.buildingId,
    note: '',
    lines: [],
    status: o.status,
    received: 0,
    reports: [],
    missing: [],
    endReason: null,
    refunds: [],
    kept: false,
    history: [],
    shopNote: '',
    refundTo: null,
  }
}

/** A cart or order line of the database as the domain's Line (a ready meal or a plate). */
function toLine(r: { id: string; kind: 'fixed' | 'plate'; dishId: string | null; picks: string[]; qty: number }, unitPrice: number): Line {
  return r.kind === 'fixed'
    ? { id: r.id, kind: 'fixed', dishId: r.dishId ?? '', qty: r.qty, unitPrice }
    : { id: r.id, kind: 'plate', picks: r.picks, qty: r.qty, unitPrice }
}

/** A moment of the database as the domain's Vietnam time stamp, "2026-12-02 08:15" (B83). */
export const toStamp = (d: Date): string => {
  const { today, minutes } = vietnamNow(d)
  return stamp(today, minutes)
}

/**
 * The customer's carts, by day, in the order the lines were added (BR-11a, PR M3-1). A line's
 * `unitPrice` is its `added_price`, the price the customer saw last (BR-11b, B83).
 */
export async function loadCarts(db: AnyDb, me: string): Promise<Record<DateStr, Line[]>> {
  const rows = await db.select().from(cartLines).where(eq(cartLines.customerId, me)).orderBy(asc(cartLines.date), asc(cartLines.position))
  const carts: Record<DateStr, Line[]> = {}
  for (const r of rows) (carts[r.date] ??= []).push(toLine(r, r.addedPrice))
  return carts
}

/** The last order code number of a day; 0 while that day has no order (CN-20, B83). */
export async function loadCounter(db: AnyDb, date: DateStr): Promise<number> {
  const [row] = await db.select({ last: orderCounters.last }).from(orderCounters).where(eq(orderCounters.date, date))
  return row?.last ?? 0
}

/** The orders a condition picks, with their lines and history (section 4, PR M3-1). */
export async function loadOrders(db: AnyDb, where: SQL | undefined): Promise<Order[]> {
  const rows = await db.select().from(orders).where(where).orderBy(asc(orders.placedAt))
  if (rows.length === 0) return []
  const ids = rows.map((r) => r.id)
  const [lines, history] = await Promise.all([
    db.select().from(orderLines).where(inArray(orderLines.orderId, ids)).orderBy(asc(orderLines.position)),
    db.select().from(orderHistory).where(inArray(orderHistory.orderId, ids)).orderBy(asc(orderHistory.at)),
  ])
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    customerId: r.customerId,
    date: r.date,
    buildingId: r.buildingId,
    note: r.note,
    lines: lines.filter((l) => l.orderId === r.id).map((l) => toLine(l, l.unitPrice)),
    status: r.status,
    received: r.received,
    // Transfer reports and refunds come with their tables in M3-2 and M4.
    reports: [],
    missing: r.missing,
    endReason: r.endReason,
    refunds: [],
    kept: r.kept,
    history: history.filter((h) => h.orderId === r.id).map((h) => ({ ...(h.data as object), at: toStamp(h.at) }) as HistoryEntry),
    shopNote: r.shopNote,
    refundTo: (r.refundTo as RefundTo | null) ?? null,
  }))
}

/** The orders still to be delivered, of one day or of every day, for the dish guards (BR-6, CN-60 – CN-62, CN-87). */
export async function loadOrdersToDeliver(db: AnyDb, date?: DateStr): Promise<Order[]> {
  const active = inArray(orders.status, ['placed', 'confirmed', 'preparing', 'delivering'])
  return loadOrders(db, date ? and(active, eq(orders.date, date)) : active)
}

/** A State with only the buildings filled: what the profile's rules need (B24, B29). */
export async function loadProfileState(db: AnyDb, ctx: { me: string; lang: Lang; clock: Clock }): Promise<State> {
  return { ...emptyState(ctx), buildings: await loadBuildings(db, ctx.me) }
}
