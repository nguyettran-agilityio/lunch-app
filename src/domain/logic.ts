// Business rules of docs/spec.md as pure functions on the State.
// Every action returns a new state or an error code; nothing is mutated. Actions that create
// records take a `newId` generator as their last argument (B24, B30).
import { orderCode } from './code'
import { addDays, stamp, stampMinutes } from './time'
import type {
  Building,
  Customer,
  DateStr,
  Dish,
  DishGroup,
  EditChange,
  EditDraft,
  Line,
  NewId,
  NewLine,
  Order,
  PaymentState,
  PlateLine,
  RefundMethod,
  RefundReason,
  RefundTo,
  ServiceDay,
  State,
  Status,
} from './types'

export type ErrorCode =
  | 'dayNotOpen'
  | 'pastCutoff'
  | 'preparing'
  | 'notActive'
  | 'emptyCart'
  | 'invalidPlate'
  | 'buildingPending'
  | 'buildingMissing'
  | 'buildingExists'
  | 'buildingGone'
  | 'notPlaced'
  | 'notConfirmed'
  | 'notPreparing'
  | 'notDelivering'
  | 'nothingOwed'
  | 'nothingReported'
  | 'cannotReject'
  | 'cannotKeep'
  | 'noRefundDue'
  | 'refundToMissing'
  | 'cashNotAllowed'
  | 'notFound'
  // Carts and placing an order (BR-11b, BR-15, CN-59 – CN-62, CN-87, PR M3-1).
  | 'notOnSale'
  | 'plateNotFitting'
  | 'priceChanged'
  | 'cartChanged'
  | 'tooManyPortions'
  | 'noteTooLong'
  | 'profileIncomplete'
  // A dish an order still to be delivered holds (BR-6, CN-60 – CN-62, CN-87).
  | 'dishInActiveOrders'

export type Result = { ok: true; state: State; id?: string } | { ok: false; error: ErrorCode }

const ok = (state: State, id?: string): Result => ({ ok: true, state, id })
const fail = (error: ErrorCode): { ok: false; error: ErrorCode } => ({ ok: false, error })

// ---------- Lookups ----------

export const findDish = (s: State, id: string): Dish | undefined => s.dishes.find((d) => d.id === id)
export const findGroup = (s: State, id: string): DishGroup | undefined => s.groups.find((g) => g.id === id)
export const findBuilding = (s: State, id: string): Building | undefined => s.buildings.find((b) => b.id === id)
export const findCustomer = (s: State, id: string): Customer | undefined => s.customers.find((c) => c.id === id)
export const findOrder = (s: State, id: string): Order | undefined => s.orders.find((o) => o.id === id)
export const findDay = (s: State, date: DateStr): ServiceDay | undefined => s.days.find((d) => d.date === date)

/** Dish name in the interface language: the optional English name in English, else the Vietnamese one (CN-31). */
export function dishName(s: State, id: string): string {
  const d = findDish(s, id)
  if (!d) return ''
  return s.lang === 'en' && d.nameEn ? d.nameEn : d.name
}

/**
 * Dish ids sorted A–Z by the name shown in the interface language (CN-85, AC253, AC256): the English
 * name in English when the dish has one, else the Vietnamese one, compared as that language does.
 */
export function byShownName(s: State, ids: string[]): string[] {
  const collator = new Intl.Collator(s.lang)
  return [...ids].sort((a, b) => collator.compare(dishName(s, a), dishName(s, b)))
}

export function dishDescription(s: State, id: string): string {
  const d = findDish(s, id)
  if (!d) return ''
  return s.lang === 'en' && d.descriptionEn ? d.descriptionEn : d.description
}

// ---------- Days and cutoff (BR-3, BR-4, D6) ----------

export function week(s: State): DateStr[] {
  return Array.from({ length: 7 }, (_, i) => addDays(s.clock.today, i))
}

export function cutoffOf(s: State, date: DateStr): number {
  return findDay(s, date)?.cutoff ?? s.settings.defaultCutoff
}

/** True while orders for `date` can still be placed, edited or cancelled (time only). */
export function beforeCutoff(s: State, date: DateStr): boolean {
  if (date > s.clock.today) return true
  if (date < s.clock.today) return false
  return s.clock.minutes < cutoffOf(s, date)
}

export type DayState = 'open' | 'pastCutoff' | 'closed' | 'noMenu' | 'outOfRange'

export function dayState(s: State, date: DateStr): DayState {
  // Only today and the next 6 days take orders (BR-3, CN-7).
  if (date < s.clock.today || date > addDays(s.clock.today, 6)) return 'outOfRange'
  const day = findDay(s, date)
  if (day?.closed) return 'closed'
  if (!day?.menu) return 'noMenu'
  if (!beforeCutoff(s, date)) return 'pastCutoff'
  return 'open'
}

// ---------- Build-your-own plates (BR-7 – BR-9) ----------

export function groupCounts(s: State, picks: string[]): Map<string, number> {
  const counts = new Map<string, number>(s.groups.map((g) => [g.id, 0]))
  for (const id of picks) {
    const g = findDish(s, id)?.groupId
    if (g) counts.set(g, (counts.get(g) ?? 0) + 1)
  }
  return counts
}

/** Base price + every chosen dish's surcharge + the extra dish fee beyond each group's included count. */
export function platePrice(s: State, picks: string[]): number {
  let price = s.settings.basePrice
  for (const id of picks) price += findDish(s, id)?.surcharge ?? 0
  for (const [groupId, n] of groupCounts(s, picks)) {
    const g = findGroup(s, groupId)
    if (g && n > g.included) price += (n - g.included) * g.extraFee
  }
  return price
}

export function plateValid(s: State, date: DateStr, picks: string[]): boolean {
  const components = findDay(s, date)?.menu?.components ?? []
  if (picks.some((id) => !components.includes(id))) return false
  return plateFits(s, picks)
}

/** Every group has between its minimum and maximum dishes, on the current groups (BR-9, CN-61, CN-87). */
export function plateFits(s: State, picks: string[]): boolean {
  for (const [groupId, n] of groupCounts(s, picks)) {
    const g = findGroup(s, groupId)
    if (g && (n < g.min || n > g.max)) return false
  }
  return true
}

// ---------- Money (BR-19 – BR-21, section 4.2 and 4.3) ----------

export const lineTotal = (l: Line): number => l.unitPrice * l.qty
export const linesTotal = (lines: Line[]): number => lines.reduce((sum, l) => sum + lineTotal(l), 0)
export const orderTotal = (o: Order): number => linesTotal(o.lines)

export const isActive = (st: Status): boolean => st !== 'rejected' && st !== 'cancelled'

/** Money the shop holds for the order: confirmed receipts minus refunds recorded. */
export const netPaid = (o: Order): number => o.received - o.refunds.reduce((sum, r) => sum + r.amount, 0)

/**
 * What happened to the customer's money, for display: everything the shop confirmed it received,
 * refunds still to send back, and refunds already sent. A refund does not lower "received".
 */
export function moneySummary(o: Order): { received: number; reported: number; pendingRefund: number; refunded: number } {
  const sum = (done: boolean) => o.refunds.filter((r) => (r.refundedAt !== null) === done).reduce((n, r) => n + r.amount, 0)
  return { received: o.received, reported: reportedTotal(o), pendingRefund: sum(false), refunded: sum(true) }
}

/** Money of an active order the shop has not confirmed yet; reported money is not confirmed (CN-6, CN-42). */
export function owed(o: Order): number {
  if (!isActive(o.status)) return 0
  return Math.max(0, orderTotal(o) - netPaid(o))
}

/** All transfers reported and not yet confirmed or turned down (CN-37, CN-43). */
export const reportedTotal = (o: Order): number => o.reports.reduce((sum, r) => sum + r.amount, 0)

/** What the customer still has to transfer: not confirmed, minus what they already reported (CN-37). */
export function toPay(o: Order): number {
  return Math.max(0, owed(o) - reportedTotal(o))
}

export function paymentState(o: Order): PaymentState {
  if (netPaid(o) >= orderTotal(o)) return 'paid'
  if (o.reports.length > 0) return 'reported'
  if (netPaid(o) > 0) return 'underpaid'
  return 'unpaid'
}

export type RefundState = 'none' | 'needsRefund' | 'refunded'

export function refundState(o: Order): RefundState {
  if (o.refunds.length === 0) return 'none'
  return o.refunds.some((r) => r.refundedAt === null) ? 'needsRefund' : 'refunded'
}

// ---------- Guards ----------

/** Can the customer edit or cancel this order now? (BR-13, OQ6, CN-12) */
export function customerChangeBlock(s: State, o: Order): ErrorCode | null {
  if (!isActive(o.status)) return 'notActive'
  if (o.status !== 'placed' && o.status !== 'confirmed') return 'preparing'
  if (!beforeCutoff(s, o.date)) return 'pastCutoff'
  return null
}

export const canReject = (o: Order): boolean => o.status === 'placed' || o.status === 'confirmed'

// ---------- Helpers ----------

function now(s: State): string {
  return stamp(s.clock.today, s.clock.minutes)
}

function patchOrder(s: State, id: string, fn: (o: Order) => Order): State {
  return { ...s, orders: s.orders.map((o) => (o.id === id ? fn(o) : o)) }
}

function moveTo(s: State, o: Order, status: Status): Order {
  return { ...o, status, history: [...o.history, { kind: 'status', status, at: now(s) }] }
}

function withRefund(s: State, o: Order, amount: number, reason: RefundReason, newId: NewId, createdAt = now(s)): Order {
  if (amount <= 0) return o
  return { ...o, refunds: [...o.refunds, { id: newId('r'), amount, reason, createdAt, refundedAt: null, method: null }] }
}

/** Cash at delivery can be chosen only for an order still to be delivered (CN-54). */
export const cashAllowed = (o: Order): boolean => o.status === 'placed' || o.status === 'confirmed' || o.status === 'preparing'

/** A closed order is not delivered: a cash choice goes back to not chosen (CN-54). */
const dropCash = (o: Order): Order => (o.refundTo?.kind === 'cash' ? { ...o, refundTo: null } : o)

/** How the customer wants the refund, as the default way the shop records it (CN-54). */
export const customerRefundMethod = (o: Order): RefundMethod => (o.refundTo?.kind === 'cash' ? 'cash' : 'transfer')

// ---------- Customer actions ----------

/** At most 99 portions of one cart line (CN-87, AC282, AC286). */
export const MAX_PORTIONS = 99
/** At most 200 characters in a delivery note, spaces at the start and end removed (CN-87, AC282). */
export const NOTE_MAX = 200

/** How a cart line stands now (BR-11b, CN-59 – CN-61, CN-87). */
export type CartLineState = 'ok' | 'priceChanged' | 'notOnSale' | 'plateNotFitting'

/** The price of a cart line now: the ready meal's price, or the plate's price on the current rules; null when no longer a ready meal. */
export function currentPrice(s: State, l: Line | NewLine): number | null {
  return l.kind === 'fixed' ? (findDish(s, l.dishId)?.price ?? null) : platePrice(s, l.picks)
}

/**
 * A cart line against the menu customers see that day and the current rules: a dish off that day's
 * menu in that kind (also one hidden by CN-83), or a dish of a plate, is "No longer on sale today";
 * a plate whose group counts break the current groups "This plate no longer fits the rules"; each
 * shown alone, without the price change (AC60, AC269, AC271, AC288); else a price that differs from
 * the price the customer saw last is "Price changed from X" (AC59).
 */
export function lineState(s: State, date: DateStr, l: Line): CartLineState {
  const menu = findDay(s, date)?.menu
  if (l.kind === 'fixed') {
    if (!menu?.fixed.includes(l.dishId) || findDish(s, l.dishId)?.price == null) return 'notOnSale'
  } else {
    if (l.picks.some((id) => !menu?.components.includes(id))) return 'notOnSale'
    if (!plateFits(s, l.picks)) return 'plateNotFitting'
  }
  return currentPrice(s, l) === l.unitPrice ? 'ok' : 'priceChanged'
}

/** A line that blocks placing until it is removed, and whose "+" is disabled (CN-87, AC280). */
export const blocks = (st: CartLineState): boolean => st === 'notOnSale' || st === 'plateNotFitting'

/** The same ready meal, or a plate with the same dishes in any order (CN-87, AC281). */
function sameItem(a: Line, b: NewLine): boolean {
  if (a.kind === 'fixed' || b.kind === 'fixed') return a.kind === 'fixed' && b.kind === 'fixed' && a.dishId === b.dishId
  return [...a.picks].sort().join() === [...b.picks].sort().join()
}

/**
 * "Add" on the day menu or the plate builder (BR-11a): the price is worked out here, never taken
 * from the browser, on the menu customers see; the same ready meal or plate joins its line, whose
 * price to compare with becomes the price just seen (AC281, AC284); a line never passes 99 portions
 * (AC286).
 */
export function addToCart(s: State, date: DateStr, line: NewLine, newId: NewId): Result {
  if (dayState(s, date) !== 'open') return fail(dayState(s, date) === 'pastCutoff' ? 'pastCutoff' : 'dayNotOpen')
  const menu = findDay(s, date)?.menu
  if (line.kind === 'fixed') {
    if (!menu?.fixed.includes(line.dishId) || findDish(s, line.dishId)?.price == null) return fail('notOnSale')
  } else {
    if (line.picks.some((id) => !menu?.components.includes(id))) return fail('notOnSale')
    // A dish is picked once (the plate builder toggles it); a request with one twice is refused.
    if (new Set(line.picks).size !== line.picks.length || !plateFits(s, line.picks)) return fail('invalidPlate')
  }
  const unitPrice = currentPrice(s, line)!
  const cart = s.carts[date] ?? []
  const same = cart.find((l) => sameItem(l, line))
  if ((same?.qty ?? 0) + line.qty > MAX_PORTIONS) return fail('tooManyPortions')
  if (same) {
    const lines = cart.map((l) => (l.id === same.id ? { ...l, qty: l.qty + line.qty, unitPrice } : l))
    return ok({ ...s, carts: { ...s.carts, [date]: lines } }, same.id)
  }
  const id = newId('l')
  return ok({ ...s, carts: { ...s.carts, [date]: [...cart, { ...line, unitPrice, id } as Line] } }, id)
}

/** How many more portions of this ready meal or plate the day's cart takes (CN-87, AC286). */
export function portionsLeft(s: State, date: DateStr, line: NewLine): number {
  const same = (s.carts[date] ?? []).find((l) => sameItem(l, line))
  return MAX_PORTIONS - (same?.qty ?? 0)
}

/** A line's quantity; 0 removes it. "+" is refused on a line that blocks placing and past 99 (AC280, AC282). */
export function setCartQty(s: State, date: DateStr, lineId: string, qty: number): Result {
  const cart = s.carts[date] ?? []
  const line = cart.find((l) => l.id === lineId)
  if (line && qty > line.qty) {
    if (qty > MAX_PORTIONS) return fail('tooManyPortions')
    const st = lineState(s, date, line)
    if (blocks(st)) return fail(st as ErrorCode)
  }
  const next = qty <= 0 ? cart.filter((l) => l.id !== lineId) : cart.map((l) => (l.id === lineId ? { ...l, qty } : l))
  return ok({ ...s, carts: { ...s.carts, [date]: next } })
}

/** One line of the cart as the customer saw it when tapping "Place order" (AC65, AC268). */
export type ShownLine = { id: string; qty: number; unitPrice: number }

/**
 * After "Place order" was refused for a price change: each line whose current price differs from the
 * price shown takes the price shown as its price to compare with, so the cart shows "Price changed
 * from <the price just seen>"; other lines keep theirs (AC267, AC285).
 */
export function seePrices(s: State, date: DateStr, shown: ShownLine[]): State {
  const seen = new Map(shown.map((x) => [x.id, x.unitPrice]))
  const cart = (s.carts[date] ?? []).map((l) => {
    const price = seen.get(l.id)
    return price !== undefined && currentPrice(s, l) !== price ? { ...l, unitPrice: price } : l
  })
  return { ...s, carts: { ...s.carts, [date]: cart } }
}

/** A building name compared as CN-78 says: spaces at the start and end removed, case ignored. */
export const sameName = (a: string, b: string) => a.normalize('NFC').trim().toLowerCase() === b.normalize('NFC').trim().toLowerCase()

/**
 * A customer proposes a building (BR-16, CN-64): pending, shown only to them. Proposing again the
 * name of a pending building they proposed selects it and creates no other, and a new address
 * replaces its old one (an empty one keeps it); a declined one of that name is not reused, so a
 * new pending building is made (CN-78, CN-79, AC189, AC192, AC193).
 */
export function proposeBuilding(s: State, name: string, address: string, newId: NewId): Result {
  if (!name.trim()) return fail('buildingMissing')
  // The approved building of that name wins: it is picked, and nothing is created or changed (CN-84, AC242).
  const approved = s.buildings.find((b) => b.state === 'approved' && sameName(b.name, name))
  if (approved) return ok(s, approved.id)
  const mine = s.buildings.find((b) => b.state === 'pending' && b.proposedBy === s.me && sameName(b.name, name))
  if (mine) {
    const newAddress = address.trim()
    if (!newAddress || newAddress === mine.address) return ok(s, mine.id)
    return ok({ ...s, buildings: s.buildings.map((b) => (b.id === mine.id ? { ...b, address: newAddress } : b)) }, mine.id)
  }
  const id = newId('b-new-')
  const b: Building = { id, name: name.trim(), address: address.trim(), deliveryTime: null, state: 'pending', proposedBy: s.me, past: [] }
  return ok({ ...s, buildings: [...s.buildings, b] }, id)
}

/** Approved buildings, or a pending one proposed by this customer (BR-16, CN-25). */
function usableBuilding(s: State, id: string): boolean {
  const b = findBuilding(s, id)
  return !!b && (b.state === 'approved' || (b.state === 'pending' && b.proposedBy === s.me))
}

/**
 * "Place order" of one day's cart (BR-10 – BR-12, BR-11b). `shown` is the cart as the customer saw
 * it: lines, quantities and unit prices. Nothing is placed while a line is no longer on sale or no
 * longer fits (AC60, AC78), when the cart changed on another device (AC268) or a price differs from
 * the one shown (AC65); else the order is Placed at the prices shown, with the next code of that day
 * (CN-20), and that day's cart is emptied, the other days' carts kept (AC21). Without `shown` (the
 * prototype's earlier callers) the cart is placed at its current prices.
 */
export function placeOrder(s: State, date: DateStr, buildingId: string, note: string, newId: NewId, shown?: ShownLine[]): Result {
  const state = dayState(s, date)
  if (state === 'pastCutoff') return fail('pastCutoff')
  if (state !== 'open') return fail('dayNotOpen')
  const cart = s.carts[date] ?? []
  if (cart.length === 0) return fail('emptyCart')
  const text = note.normalize('NFC').trim()
  if ([...text].length > NOTE_MAX) return fail('noteTooLong')
  for (const l of cart) {
    const st = lineState(s, date, l)
    if (blocks(st)) return fail(st as ErrorCode)
  }
  if (shown) {
    const seen = new Map(shown.map((x) => [x.id, x]))
    if (shown.length !== cart.length || cart.some((l) => seen.get(l.id)?.qty !== l.qty)) return fail('cartChanged')
    if (cart.some((l) => currentPrice(s, l) !== seen.get(l.id)?.unitPrice)) return fail('priceChanged')
  }
  if (!usableBuilding(s, buildingId)) return fail('buildingMissing')
  const n = (s.counters?.[date] ?? s.orders.filter((o) => o.date === date).length) + 1
  const id = newId('o')
  const order: Order = {
    id,
    code: orderCode(date, n),
    customerId: s.me,
    date,
    buildingId,
    note: text,
    lines: cart.map((l) => ({ ...l, id: newId('l'), unitPrice: currentPrice(s, l)! })),
    status: 'placed',
    received: 0,
    reports: [],
    missing: [],
    endReason: null,
    refunds: [],
    kept: false,
    history: [{ kind: 'status', status: 'placed', at: now(s) }],
    shopNote: '',
    refundTo: null,
  }
  const carts = { ...s.carts }
  delete carts[date]
  const counters = s.counters ? { ...s.counters, [date]: n } : undefined
  return ok({ ...s, orders: [...s.orders, order], carts, ...(counters ? { counters } : {}) }, id)
}

/** Orders still to be delivered: Placed, Shop confirmed, Preparing, Delivering (BR-6, CN-61). */
export const toDeliver = (o: Order): boolean => ['placed', 'confirmed', 'preparing', 'delivering'].includes(o.status)

/**
 * Whether an order still to be delivered holds a dish (BR-6, CN-60 – CN-62, CN-87): as a ready meal
 * (`fixed`), inside a plate (`plate`), or either; only that day's orders when a date is given.
 */
export function dishHeld(orders: Order[], dishId: string, kind?: 'fixed' | 'plate', date?: DateStr): boolean {
  return orders.some(
    (o) =>
      toDeliver(o) &&
      (date === undefined || o.date === date) &&
      o.lines.some((l) => (l.kind === 'fixed' ? kind !== 'plate' && l.dishId === dishId : kind !== 'fixed' && l.picks.includes(dishId))),
  )
}

export function reportTransfer(s: State, id: string, newId: NewId): Result {
  const o = findOrder(s, id)
  if (!o) return fail('notFound')
  // The amount reported is the amount the app asks for at this moment (CN-37).
  const amount = toPay(o)
  if (amount === 0) return fail('nothingOwed')
  // Each tap is its own report, answered on its own by the shop (CN-43).
  const report = { id: newId('p'), amount, at: now(s) }
  return ok(patchOrder(s, id, (x) => ({ ...x, reports: [...x.reports, report], missing: [] })))
}

export function cancelOrder(s: State, id: string, newId: NewId): Result {
  const o = findOrder(s, id)
  if (!o) return fail('notFound')
  const block = customerChangeBlock(s, o)
  if (block) return fail(block)
  // Only confirmed money is refunded now; a reported transfer waits for the shop (CN-39).
  const withR = withRefund(s, o, netPaid(o), 'cancel', newId)
  return ok(patchOrder(s, id, () => dropCash({ ...moveTo(s, withR, 'cancelled'), endReason: 'cancel' })))
}

/**
 * Edit returns the order to Placed (BR-14); the money difference is topped up or refunded (BR-20).
 * A reported transfer is kept (CN-37); refunds not yet sent are recalculated (CN-40).
 */
export function editOrder(s: State, id: string, lines: Line[], buildingId: string, note: string, newId: NewId): Result {
  const o = findOrder(s, id)
  if (!o) return fail('notFound')
  const block = customerChangeBlock(s, o)
  if (block) return fail(block)
  const kept = lines.filter((l) => l.qty > 0)
  if (kept.length === 0) return fail('emptyCart')
  if (!usableBuilding(s, buildingId) && buildingId !== o.buildingId) return fail('buildingMissing')
  const newTotal = linesTotal(kept)
  // Refunds not yet paid back are recomputed from scratch: a refund is needed only while the
  // money the shop confirmed is more than the new total (section 4.3, BR-20).
  const edited: Order = {
    ...o,
    lines: kept,
    buildingId,
    note: note.trim(),
    refunds: o.refunds.filter((r) => r.refundedAt !== null),
  }
  // A refund recalculated by the edit keeps the time the earliest dropped one was recorded, so the reminder does not restart (CN-53).
  const dropped = o.refunds
    .filter((r) => r.refundedAt === null)
    .map((r) => r.createdAt)
    .sort()[0]
  const withR = withRefund(s, edited, netPaid(edited) - newTotal, 'edit', newId, dropped ?? now(s))
  // Every saved edit is recorded with what changed, then the order is back to Placed (CN-32).
  const entry = {
    kind: 'edit' as const,
    at: now(s),
    fromTotal: orderTotal(o),
    toTotal: newTotal,
    changes: editChanges(o, kept, buildingId, note.trim()),
  }
  const logged = { ...withR, history: [...withR.history, entry] }
  // The Lead's wording: "Order edited", then the line "Placed", also when it was already Placed (CN-32).
  // The edit in progress of this order, if any, is dropped by whoever keeps it (CN-29, B33).
  const next = moveTo(s, logged, 'placed')
  return ok(patchOrder(s, id, () => next))
}

/** What one edit changed: lines added or removed, quantities, building, note (CN-32). */
export function editChanges(o: Order, lines: Line[], buildingId: string, note: string): EditChange[] {
  const changes: EditChange[] = []
  for (const old of o.lines) {
    const cur = lines.find((l) => l.id === old.id)
    if (!cur) changes.push({ type: 'removed', line: old })
    else if (cur.qty !== old.qty) changes.push({ type: 'qty', line: old, from: old.qty, to: cur.qty })
  }
  for (const l of lines) if (!o.lines.some((old) => old.id === l.id)) changes.push({ type: 'added', line: l })
  if (buildingId !== o.buildingId) changes.push({ type: 'building', from: o.buildingId, to: buildingId })
  if (note !== o.note) changes.push({ type: 'note', from: o.note, to: note })
  return changes
}

// ---------- Edit drafts: change everything, then save once (CN-29) ----------

// The draft is kept by the caller (the prototype store, later the browser); these functions take and
// return the draft itself (B33).

export type DraftResult = { ok: true; draft: EditDraft; id?: string } | { ok: false; error: ErrorCode }

/** Start editing an order, or keep the edit already in progress (`current`). */
export function startEdit(s: State, id: string, current?: EditDraft): DraftResult {
  const o = findOrder(s, id)
  if (!o) return fail('notFound')
  const block = customerChangeBlock(s, o)
  if (block) return fail(block)
  if (current) return { ok: true, draft: current }
  return { ok: true, draft: { lines: o.lines, buildingId: o.buildingId, note: o.note } }
}

/** A new build-your-own plate goes into the edit in progress, not straight into the order (CN-23, CN-29). */
export function addPlateToDraft(
  s: State,
  id: string,
  current: EditDraft | undefined,
  plate: Omit<PlateLine, 'id'>,
  newId: NewId,
): DraftResult {
  const started = startEdit(s, id, current)
  if (!started.ok) return started
  const o = findOrder(s, id)!
  if (!plateValid(s, o.date, plate.picks)) return fail('invalidPlate')
  const lineId = newId('l')
  return { ok: true, draft: { ...started.draft, lines: [...started.draft.lines, { ...plate, id: lineId }] }, id: lineId }
}

/** How the customer wants the refund of this order: an account or QR photo (CN-33), or cash at delivery (CN-54). */
export function setRefundTo(s: State, id: string, to: RefundTo): Result {
  const o = findOrder(s, id)
  if (!o) return fail('notFound')
  if (refundState(o) !== 'needsRefund') return fail('noRefundDue')
  if (to.kind === 'cash') return cashAllowed(o) ? ok(patchOrder(s, id, (x) => ({ ...x, refundTo: to }))) : fail('cashNotAllowed')
  const filled = to.kind === 'account' ? [to.bank, to.account, to.holder].every((v) => v.trim() !== '') : to.image.startsWith('data:image/')
  if (!filled) return fail('refundToMissing')
  const clean: RefundTo =
    to.kind === 'account' ? { kind: 'account', bank: to.bank.trim(), account: to.account.trim(), holder: to.holder.trim() } : to
  return ok(patchOrder(s, id, (x) => ({ ...x, refundTo: clean })))
}

// ---------- Shop actions ----------

export function confirmOrder(s: State, id: string): Result {
  const o = findOrder(s, id)
  if (!o) return fail('notFound')
  if (o.status !== 'placed') return fail('notPlaced')
  if (findBuilding(s, o.buildingId)?.state !== 'approved') return fail('buildingPending')
  return ok(patchOrder(s, id, (x) => moveTo(s, x, 'confirmed')))
}

/**
 * Shop confirms receipt from Unpaid, Reported or Underpaid (BR-19, CN-17).
 * - With a report id: exactly that report's amount (CN-38, CN-43), also on a Cancelled or Rejected order (CN-39).
 * - Without one: the full amount owed that the customer has not reported (CN-28, CN-48); this also
 *   clears the "not found" notice (CN-46).
 * Money beyond what the order now needs is recorded as Needs refund.
 */
export function confirmPayment(s: State, id: string, reportId: string | undefined, newId: NewId): Result {
  const o = findOrder(s, id)
  if (!o) return fail('notFound')
  let amount: number
  let reports = o.reports
  let missing = o.missing
  if (reportId !== undefined) {
    const report = o.reports.find((r) => r.id === reportId)
    if (!report) return fail('nothingReported')
    amount = report.amount
    reports = o.reports.filter((r) => r.id !== reportId)
  } else {
    amount = toPay(o)
    missing = []
  }
  if (amount === 0) return fail('nothingOwed')
  const paid = { ...o, received: o.received + amount, reports, missing }
  const active = isActive(o.status)
  const extra = netPaid(paid) - (active ? orderTotal(paid) : 0)
  const withR = withRefund(s, paid, extra, active ? 'edit' : (o.endReason ?? 'reject'), newId)
  return ok(patchOrder(s, id, () => withR))
}

/** The shop did not find one reported transfer: clear that report and tell the customer (CN-41, CN-43). */
export function reportNotReceived(s: State, id: string, reportId: string): Result {
  const o = findOrder(s, id)
  if (!o) return fail('notFound')
  const report = o.reports.find((r) => r.id === reportId)
  if (!report) return fail('nothingReported')
  const entry = { kind: 'reportMissing' as const, at: now(s), amount: report.amount }
  return ok(
    patchOrder(s, id, (x) => ({
      ...x,
      reports: x.reports.filter((r) => r.id !== reportId),
      missing: [...x.missing, report.amount],
      history: [...x.history, entry],
    })),
  )
}

export function rejectOrder(s: State, id: string, reason: RefundReason, newId: NewId): Result {
  const o = findOrder(s, id)
  if (!o) return fail('notFound')
  if (!canReject(o)) return fail(isActive(o.status) ? 'cannotReject' : 'notActive')
  // Only confirmed money is refunded now; a reported transfer waits for the shop (CN-39).
  const withR = withRefund(s, o, netPaid(o), reason, newId)
  return ok(patchOrder(s, id, () => dropCash({ ...moveTo(s, withR, 'rejected'), endReason: reason })))
}

/** Keep an unpaid order at the cutoff review; it leaves the list (CN-18). */
export function keepOrder(s: State, id: string): Result {
  const o = findOrder(s, id)
  if (!o) return fail('notFound')
  if (!reviewList(s, o.date).some((x) => x.id === id) || o.status === 'placed') return fail('cannotKeep')
  return ok(patchOrder(s, id, (x) => ({ ...x, kept: true })))
}

function moveMany(s: State, ids: string[], from: Status, to: Status, error: ErrorCode, note?: string): Result {
  const orders = ids.map((id) => findOrder(s, id))
  if (orders.some((o) => !o)) return fail('notFound')
  if (orders.some((o) => o!.status !== from)) return fail(error)
  let next = s
  for (const id of ids) {
    next = patchOrder(next, id, (x) => ({ ...moveTo(next, x, to), shopNote: note?.trim() ? note.trim() : x.shopNote }))
  }
  return ok(next)
}

/** Each selected Shop confirmed order moves on its own; Placed orders cannot move (BR-24). */
export const startPreparing = (s: State, ids: string[]) => moveMany(s, ids, 'confirmed', 'preparing', 'notConfirmed')
export const markDelivering = (s: State, ids: string[]) => moveMany(s, ids, 'preparing', 'delivering', 'notPreparing')
export const markDelivered = (s: State, ids: string[], note?: string) => moveMany(s, ids, 'delivering', 'delivered', 'notDelivering', note)

/** Mark a refund made, recording how: bank transfer or cash, by default the customer's choice (CN-54). */
export function markRefunded(s: State, orderId: string, refundId: string, method?: RefundMethod): Result {
  const o = findOrder(s, orderId)
  if (!o) return fail('notFound')
  const how = method ?? customerRefundMethod(o)
  return ok(
    patchOrder(s, orderId, (x) => ({
      ...x,
      refunds: x.refunds.map((r) => (r.id === refundId && r.refundedAt === null ? { ...r, refundedAt: now(s), method: how } : r)),
    })),
  )
}

/** Money still to give back on an order. */
export const pendingRefund = (o: Order): number => o.refunds.filter((r) => r.refundedAt === null).reduce((n, r) => n + r.amount, 0)

/** "Cash given back" on the delivery list: every pending refund of the order is made in cash (CN-54). */
export function giveCashBack(s: State, id: string): Result {
  const o = findOrder(s, id)
  if (!o) return fail('notFound')
  if (pendingRefund(o) === 0) return fail('noRefundDue')
  let next = s
  for (const r of o.refunds) {
    if (r.refundedAt !== null) continue
    const res = markRefunded(next, id, r.id, 'cash')
    if (res.ok) next = res.state
  }
  return ok(next)
}

/**
 * The shop's reminder (CN-53): shown once any refund has been pending for an hour, hidden for an hour
 * after "Seen". Counts every order not refunded, with the total.
 */
export function refundReminder(s: State): { orders: number; total: number } | null {
  const at = stampMinutes(now(s))
  const pending = s.orders.flatMap((o) => o.refunds.filter((r) => r.refundedAt === null).map((r) => ({ o, r })))
  if (!pending.some(({ r }) => at - stampMinutes(r.createdAt) >= 60)) return null
  if (s.refundReminderSeen && at - stampMinutes(s.refundReminderSeen) < 60) return null
  return { orders: new Set(pending.map(({ o }) => o.id)).size, total: pending.reduce((n, { r }) => n + r.amount, 0) }
}

export function seeRefundReminder(s: State): State {
  return { ...s, refundReminderSeen: now(s) }
}

/**
 * The shop adds a building itself: approved at once, with its delivery time, and every customer
 * sees it (BR-16, BR-18, CN-61). The name is required with no length limit and the address is
 * optional; the name of an approved or pending building is refused (CN-84, AC240, AC241).
 */
export function addBuilding(s: State, name: string, address: string, deliveryTime: number, newId: NewId): Result {
  if (!name.trim()) return fail('buildingMissing')
  if (s.buildings.some((b) => b.state !== 'declined' && sameName(b.name, name))) return fail('buildingExists')
  const id = newId('b-new-')
  const b: Building = { id, name: name.trim(), address: address.trim(), deliveryTime, state: 'approved', proposedBy: null, past: [] }
  return ok({ ...s, buildings: [...s.buildings, b] }, id)
}

/**
 * The shop approves a pending building with the address of its card and a delivery time (BR-18,
 * CN-84, AC249). Every other pending building of the same name is merged into it: the customers
 * and the orders that had one of them now have this one, and those buildings are gone (AC246); a
 * declined one is not merged. A building approved meanwhile from another device takes the time as
 * a change of its delivery time, and one merged meanwhile is gone (AC251).
 */
export function approveBuilding(s: State, id: string, address: string, deliveryTime: number): Result {
  const b = findBuilding(s, id)
  if (!b || b.state === 'declined') return fail('buildingGone')
  if (b.state === 'approved') return setDeliveryTime(s, id, deliveryTime)
  // Another approved building of that name (data from before M2-3 only): refused (B78).
  if (s.buildings.some((x) => x.id !== id && x.state === 'approved' && sameName(x.name, b.name))) return fail('buildingExists')
  const merged = new Set(s.buildings.filter((x) => x.id !== id && x.state === 'pending' && sameName(x.name, b.name)).map((x) => x.id))
  return ok({
    ...s,
    buildings: s.buildings
      .filter((x) => !merged.has(x.id))
      .map((x) => (x.id === id ? { ...x, state: 'approved', address: address.trim(), deliveryTime } : x)),
    customers: s.customers.map((c) => (merged.has(c.buildingId) ? { ...c, buildingId: id } : c)),
    orders: s.orders.map((o) => (merged.has(o.buildingId) ? { ...o, buildingId: id } : o)),
  })
}

/**
 * A new delivery time applies to days not yet past their cutoff (BR-18, OQ5): the time a day
 * already past its cutoff had is kept for it, and a second change on the same day keeps the time
 * that day had at its cutoff (CN-84, AC245, B76).
 */
export function setDeliveryTime(s: State, id: string, deliveryTime: number): Result {
  // Only an approved building has its time changed; a pending one gets it when approved (BR-18).
  if (findBuilding(s, id)?.state !== 'approved') return fail('buildingGone')
  const lastLocked = beforeCutoff(s, s.clock.today) ? addDays(s.clock.today, -1) : s.clock.today
  return ok({
    ...s,
    buildings: s.buildings.map((b) =>
      b.id !== id
        ? b
        : {
            ...b,
            deliveryTime,
            past: b.past.some((e) => e.until === lastLocked) ? b.past : [...b.past, { until: lastLocked, time: b.deliveryTime }],
          },
    ),
  })
}

/** Today's delivery time and the new one, when they differ: "Today 11:30 · from tomorrow 12:00" (CN-84, AC245). */
export function timeChangedToday(s: State, b: Building): { today: number | null; next: number | null } | null {
  const today = deliveryTimeOn(b, s.clock.today)
  return today === b.deliveryTime ? null : { today, next: b.deliveryTime }
}

/** A pending building nobody has as their default and no order goes to, Cancelled and Rejected ones not counted (CN-84, CN-87, AC243, AC283). */
export function nobodyPicked(s: State, id: string): boolean {
  return !s.customers.some((c) => c.buildingId === id) && !s.orders.some((o) => o.buildingId === id && isActive(o.status))
}

/** Declined buildings to list on S-S5: one that an approved building has the name of is left out (CN-84, AC248). */
export function declinedToList(s: State): Building[] {
  const approved = s.buildings.filter((b) => b.state === 'approved')
  return s.buildings.filter((b) => b.state === 'declined' && !approved.some((a) => sameName(a.name, b.name)))
}

/** The delivery time that applies to a building on a given day. */
export function deliveryTimeOn(b: Building, date: DateStr): number | null {
  let best: Building['past'][number] | null = null
  for (const e of b.past) if (e.until >= date && (best === null || e.until < best.until)) best = e
  return best ? best.time : b.deliveryTime
}

/**
 * Orders that declining a building would reject, with the amount each would need refunded (CN-26),
 * and the amount reported but not confirmed, refunded only if the shop confirms it (CN-39).
 */
export function declinePreview(s: State, id: string): { order: Order; refund: number; reported: number }[] {
  return s.orders
    .filter((o) => o.buildingId === id && canReject(o))
    .map((order) => ({ order, refund: Math.max(0, netPaid(order)), reported: reportedTotal(order) }))
}

/** Decline a pending building and reject its active orders, with refunds if paid (BR-17, F5). */
export function declineBuilding(s: State, id: string, newId: NewId): Result {
  if (!findBuilding(s, id)) return fail('notFound')
  let next: State = { ...s, buildings: s.buildings.map((b) => (b.id === id ? { ...b, state: 'declined' } : b)) }
  for (const o of next.orders) {
    if (o.buildingId === id && canReject(o)) {
      const r = rejectOrder(next, o.id, 'building', newId)
      if (r.ok) next = r.state
    }
  }
  return ok(next)
}

// ---------- Shop views ----------

export function dayOrders(s: State, date: DateStr): Order[] {
  return s.orders.filter((o) => o.date === date)
}

/** Cutoff review (BR-22, BR-23, AC9): after the cutoff, orders still Placed and unpaid orders not yet kept. */
export function reviewList(s: State, date: DateStr): Order[] {
  if (beforeCutoff(s, date)) return []
  return dayOrders(s, date).filter((o) => isActive(o.status) && (o.status === 'placed' || (paymentState(o) !== 'paid' && !o.kept)))
}

export type PrepColumn = 'preparing' | 'confirmed' | 'placed' | 'done'
export type PrepRow = { dishId: string; kind: 'fixed' | 'component'; counts: Record<PrepColumn, number>; total: number }

const prepColumn = (st: Status): PrepColumn | null => {
  if (st === 'preparing' || st === 'confirmed' || st === 'placed') return st
  if (st === 'delivering' || st === 'delivered') return 'done'
  return null
}

/** Preparation sheet (BR-25, CN-21): portions per fixed dish and per component, by status. */
export function prepSheet(s: State, date: DateStr): PrepRow[] {
  const rows = new Map<string, PrepRow>()
  const add = (dishId: string, kind: PrepRow['kind'], col: PrepColumn, qty: number) => {
    const key = `${kind}:${dishId}`
    const row = rows.get(key) ?? { dishId, kind, counts: { preparing: 0, confirmed: 0, placed: 0, done: 0 }, total: 0 }
    row.counts[col] += qty
    row.total += qty
    rows.set(key, row)
  }
  for (const o of dayOrders(s, date)) {
    const col = prepColumn(o.status)
    if (!col) continue
    for (const l of o.lines) {
      if (l.kind === 'fixed') add(l.dishId, 'fixed', col, l.qty)
      else for (const d of l.picks) add(d, 'component', col, l.qty)
    }
  }
  const order = (r: PrepRow) => s.dishes.findIndex((d) => d.id === r.dishId)
  return [...rows.values()].sort((a, b) => (a.kind === b.kind ? order(a) - order(b) : a.kind === 'fixed' ? -1 : 1))
}

export type DeliveryGroup = { building: Building; time: number | null; orders: Order[] }

const DELIVERY_STATUSES: Status[] = ['confirmed', 'preparing', 'delivering', 'delivered']

/** Delivery list (BR-26, CN-19): orders from Shop confirmed onwards, by building and delivery time. */
export function deliveryList(s: State, date: DateStr): DeliveryGroup[] {
  const groups = new Map<string, DeliveryGroup>()
  for (const o of dayOrders(s, date)) {
    if (!DELIVERY_STATUSES.includes(o.status)) continue
    const building = findBuilding(s, o.buildingId)
    if (!building) continue
    const g = groups.get(building.id) ?? { building, time: deliveryTimeOn(building, date), orders: [] }
    g.orders.push(o)
    groups.set(building.id, g)
  }
  return [...groups.values()].sort((a, b) => (a.time ?? 9999) - (b.time ?? 9999))
}

export function refundList(s: State): { order: Order; refund: Order['refunds'][number] }[] {
  return s.orders.flatMap((order) => order.refunds.map((refund) => ({ order, refund })))
}

// ---------- Sorting and searching on the shop screens (CN-56) ----------

/** The time the customer placed the order: its first history line. */
export const placedAt = (o: Order): string => o.history[0]?.at ?? ''

/** Newest order first, by the time it was placed; orders placed at the same minute keep the newest created first. */
export function newestFirst<T>(s: State, items: T[], orderOf: (x: T) => Order): T[] {
  const index = new Map(s.orders.map((o, i) => [o.id, i]))
  return [...items].sort((a, b) => {
    const oa = orderOf(a)
    const ob = orderOf(b)
    const byTime = stampMinutes(placedAt(ob)) - stampMinutes(placedAt(oa))
    return byTime !== 0 ? byTime : (index.get(ob.id) ?? 0) - (index.get(oa.id) ?? 0)
  })
}

/** Lower case without Vietnamese accents, so "binh" matches "Bình". */
export function plain(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase()
}

/** Search by order code, customer name or phone number: contains, ignoring case, accents and spaces in the phone (CN-56). */
export function matchesSearch(s: State, o: Order, query: string): boolean {
  const q = plain(query.trim())
  if (q === '') return true
  const c = findCustomer(s, o.customerId)
  const digits = q.replace(/\s/g, '')
  return (
    plain(o.code).includes(q) || plain(c?.name ?? '').includes(q) || (digits !== '' && (c?.phone ?? '').replace(/\s/g, '').includes(digits))
  )
}
