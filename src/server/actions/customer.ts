'use server'
// Server Actions of the customer's carts and "Place order", S-C4 – S-C6 (plan.md section 1.3, the
// M3-1 plan, B83): each checks that the account signed in is a customer (a shop account is refused,
// AC57) and whether the profile is complete (BR-15, AC16, AC278), then calls `server/cart.ts` and
// refreshes the page.
import { refresh } from 'next/cache'
import { MAX_PORTIONS, type ShownLine } from '@/domain/logic'
import type { NewLine } from '@/domain/types'
import { now } from '@/server/clock'
import { getDb } from '@/server/db/client'
import { currentAccount, getLang } from '@/server/session'
import * as cart from '@/server/cart'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)
const isDate = (v: unknown): v is string => typeof v === 'string' && DATE.test(v)
const isQty = (v: unknown, min: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= 10_000
const REFUSED: cart.CartAnswer = { ok: false, error: 'notFound' }

/** The deps of a customer action, or null when nobody is signed in; a shop account is refused by server/cart.ts (AC57). */
async function customerDeps(): Promise<cart.CartDeps | null> {
  const account = await currentAccount()
  if (!account) return null
  const [lang, clock] = await Promise.all([getLang(), now()])
  return {
    db: getDb(),
    ctx: { me: account.user.id, lang, clock: { today: clock.today, minutes: clock.minutes } },
    // server/cart.ts refuses a shop account (AC57).
    role: account.user.role,
    complete: account.complete,
    at: clock.date,
  }
}

/** The shape of a line "Add" sends: a Server Action can be called with anything. */
function isNewLine(v: unknown): v is NewLine {
  const l = v as Record<string, unknown> | null
  if (!l || typeof l !== 'object' || !isQty(l.qty, 1)) return false
  if (l.kind === 'fixed') return isId(l.dishId)
  return l.kind === 'plate' && Array.isArray(l.picks) && l.picks.length <= 50 && l.picks.every(isId)
}

const done = (r: cart.CartAnswer): cart.CartAnswer => {
  if (r.ok) refresh()
  return r
}

/** "Add" (BR-11a); the price sent by the browser is not used: the server works it out (B83). */
export async function addToCartAction(date: string, line: NewLine): Promise<cart.CartAnswer> {
  const deps = await customerDeps()
  if (!deps || !isDate(date) || !isNewLine(line)) return REFUSED
  return done(await cart.addToCart(deps, date, line))
}

export async function setCartQtyAction(date: string, lineId: string, qty: number): Promise<cart.CartAnswer> {
  const deps = await customerDeps()
  if (!deps || !isDate(date) || !isId(lineId) || !isQty(qty, 0)) return REFUSED
  return done(await cart.setCartQty(deps, date, lineId, qty))
}

export async function removeCartLineAction(date: string, lineId: string): Promise<cart.CartAnswer> {
  const deps = await customerDeps()
  if (!deps || !isDate(date) || !isId(lineId)) return REFUSED
  return done(await cart.removeCartLine(deps, date, lineId))
}

function isShown(v: unknown): v is ShownLine[] {
  return (
    Array.isArray(v) &&
    v.length <= 200 &&
    v.every((x) => !!x && typeof x === 'object' && isId(x.id) && isQty(x.qty, 1) && x.qty <= MAX_PORTIONS && Number.isInteger(x.unitPrice))
  )
}

/**
 * "Place order" (BR-10 – BR-12, BR-11b). The page also loads again when the cart is shown again:
 * a price changed (AC65, AC267), the cart changed on another device (AC268), a line no longer on sale.
 */
export async function placeOrderAction(
  date: string,
  building: { id: string; name: string },
  note: string,
  shown: ShownLine[],
): Promise<cart.CartAnswer> {
  const deps = await customerDeps()
  const buildingOk = !!building && typeof building === 'object' && typeof building.id === 'string' && typeof building.name === 'string'
  if (!deps || !isDate(date) || !buildingOk || typeof note !== 'string' || note.length > 10_000 || !isShown(shown)) return REFUSED
  const r = await cart.placeOrder(deps, date, building, note, shown)
  if (r.ok || ['priceChanged', 'cartChanged', 'notOnSale', 'plateNotFitting', 'pastCutoff', 'dayNotOpen', 'emptyCart'].includes(r.error))
    refresh()
  return r
}
