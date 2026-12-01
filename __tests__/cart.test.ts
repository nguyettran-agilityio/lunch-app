// @vitest-environment node
// Carts and placing an order (S-C4 – S-C6, PR M3-1, CN-87, B83): the rules of `domain/logic.ts` on a
// State slice, and `server/cart.ts`, the dish guards of `server/shop.ts` and `server/days.ts`, and the
// orders a merge moves (`server/buildings.ts`) with load.ts and save.ts on PGlite. Test names give AC
// ids and scenario ids only (X7).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import * as logic from '@/domain/logic'
import type { Clock, DishGroup, Dish, Line, Order, ServiceDay, State } from '@/domain/types'
import {
  buildings,
  cartLines,
  dayMenu,
  dishGroups,
  dishes,
  orderCounters,
  orderLines,
  orders,
  profiles,
  serviceDays,
  shopSettings,
} from '@/server/db/schema'
import { createTestDb, type TestDb } from './helpers/db'

vi.mock('server-only', () => ({}))
const cart = await import('@/server/cart')
const shop = await import('@/server/shop')
const days = await import('@/server/days')
const bld = await import('@/server/buildings')
const { customerState } = await import('@/server/menu')
const { cartCount } = await import('@/server/customer-page')
const { clockAt } = await import('@/server/clock')

const MON = '2026-12-07'
const TUE = '2026-12-08'
const at = (hh: number, mm: number, today = MON): Clock => ({ today, minutes: hh * 60 + mm })

// ---------- The rules, on a State slice ----------

const MAN: DishGroup = { id: 'g-man', name: 'Món mặn', min: 1, max: 2, included: 1, extraFee: 10000, position: 0 }
const RAU: DishGroup = { id: 'g-rau', name: 'Rau', min: 1, max: 1, included: 1, extraFee: 0, position: 1 }

function dish(id: string, name: string, over: Partial<Dish> = {}): Dish {
  return { id, name, description: '', price: null, groupId: null, surcharge: 0, photoPath: null, drawing: null, active: true, ...over }
}

const DISHES = [
  dish('suon', 'Cơm sườn ram', { price: 45000, groupId: 'g-man', surcharge: 5000 }),
  dish('bunbo', 'Bún bò Huế', { price: 45000 }),
  dish('cakho', 'Cá kho tộ', { groupId: 'g-man' }),
  dish('trung', 'Trứng chiên', { groupId: 'g-man' }),
  dish('rau', 'Rau muống xào', { groupId: 'g-rau' }),
]

const day = (date: string, fixed: string[], components: string[], cutoff = 570): ServiceDay => ({
  date,
  menu: { fixed, components },
  cutoff,
  closed: false,
})

function slice(over: Partial<State> = {}): State {
  return {
    lang: 'vi',
    clock: at(8, 0),
    me: 'lan',
    settings: { defaultCutoff: 570, bank: { name: '', account: '', holder: '' }, basePrice: 35000 },
    groups: [MAN, RAU],
    dishes: DISHES,
    days: [day(MON, ['suon', 'bunbo'], ['suon', 'cakho', 'trung', 'rau']), day(TUE, ['suon', 'bunbo'], ['cakho', 'rau'])],
    buildings: [{ id: 'abc', name: 'Tòa ABC', address: '', deliveryTime: 690, past: [], state: 'approved', proposedBy: null }],
    customers: [{ id: 'lan', name: 'Lan', phone: '0912345678', buildingId: 'abc' }],
    orders: [],
    carts: {},
    counters: {},
    refundReminderSeen: null,
    ...over,
  }
}

let seq = 0
const newId = (p: string) => `${p}${++seq}`
const must = (r: logic.Result): State => {
  if (!r.ok) throw new Error(r.error)
  return r.state
}
const fixed = (dishId: string, qty = 1) => ({ kind: 'fixed' as const, dishId, qty, unitPrice: 0 })
const plate = (picks: string[], qty = 1) => ({ kind: 'plate' as const, picks, qty, unitPrice: 0 })
const shownOf = (s: State, date = MON) => (s.carts[date] ?? []).map((l) => ({ id: l.id, qty: l.qty, unitPrice: logic.currentPrice(s, l)! }))
const withDish = (s: State, id: string, change: Partial<Dish>): State => ({
  ...s,
  dishes: s.dishes.map((d) => (d.id === id ? { ...d, ...change } : d)),
})
const line = (s: State, date = MON, i = 0): Line => s.carts[date]![i]

describe('the cart rules (domain/logic.ts)', () => {
  it('AC3 D2 a plate is priced by the rules and one with 0 mains or 2 vegetables cannot be added; the price comes from the server', () => {
    let s = must(logic.addToCart(slice(), MON, { ...plate(['suon', 'rau']), unitPrice: 1 }, newId))
    expect(line(s).unitPrice).toBe(40000)
    s = must(logic.addToCart(s, MON, plate(['suon', 'trung', 'rau']), newId))
    expect(line(s, MON, 1).unitPrice).toBe(50000)
    expect(logic.addToCart(s, MON, plate(['rau']), newId)).toEqual({ ok: false, error: 'invalidPlate' })
    expect(logic.addToCart(s, MON, plate(['suon', 'rau', 'rau']), newId)).toEqual({ ok: false, error: 'invalidPlate' })
  })

  it("AC21 Q15 placing Tuesday leaves Monday's cart as it is", () => {
    let s = must(logic.addToCart(slice(), MON, fixed('suon'), newId))
    s = must(logic.addToCart(s, TUE, fixed('bunbo'), newId))
    const placed = must(logic.placeOrder(s, TUE, 'abc', '', newId, shownOf(s, TUE)))
    expect(placed.carts[MON]).toEqual(s.carts[MON])
    expect(placed.carts[TUE]).toBeUndefined()
    expect(placed.orders).toHaveLength(1)
  })

  it('AC59 R2 a price changed since adding shows "Price changed from 45,000" and the order is placed at 50,000', () => {
    let s = must(logic.addToCart(slice(), MON, fixed('suon'), newId))
    s = withDish(s, 'suon', { price: 50000 })
    expect(logic.lineState(s, MON, line(s))).toBe('priceChanged')
    expect(line(s).unitPrice).toBe(45000)
    const placed = must(logic.placeOrder(s, MON, 'abc', '', newId, shownOf(s)))
    expect(placed.orders[0].lines[0].unitPrice).toBe(50000)
  })

  it('AC60 R3 a dish taken off the menu and a plate with a dish deactivated block placing until removed; the other lines stay', () => {
    let s = must(logic.addToCart(slice(), MON, fixed('bunbo'), newId))
    s = must(logic.addToCart(s, MON, plate(['trung', 'rau']), newId))
    s = must(logic.addToCart(s, MON, fixed('suon'), newId))
    // Bún bò off Monday's menu; Trứng chiên not sold, so not on the menu customers see (CN-83).
    s = { ...s, days: [day(MON, ['suon'], ['suon', 'cakho', 'rau'])] }
    expect(s.carts[MON]!.map((l) => logic.lineState(s, MON, l))).toEqual(['notOnSale', 'notOnSale', 'ok'])
    expect(logic.placeOrder(s, MON, 'abc', '', newId, shownOf(s))).toEqual({ ok: false, error: 'notOnSale' })
    for (const l of s.carts[MON]!.slice(0, 2)) s = must(logic.setCartQty(s, MON, l.id, 0))
    expect(must(logic.placeOrder(s, MON, 'abc', '', newId, shownOf(s))).orders[0].lines).toHaveLength(1)
  })

  it('AC65 AC267 P4 CT1 a price changed after the cart was shown places nothing; the line then compares with the price shown', () => {
    let s = must(logic.addToCart(slice(), MON, fixed('suon'), newId))
    s = withDish(s, 'suon', { price: 50000 })
    const shown = shownOf(s)
    // Opening the cart again changes nothing: still "from 45,000".
    expect(line(s).unitPrice).toBe(45000)
    s = withDish(s, 'suon', { price: 55000 })
    expect(logic.placeOrder(s, MON, 'abc', '', newId, shown)).toEqual({ ok: false, error: 'priceChanged' })
    s = logic.seePrices(s, MON, shown)
    expect(line(s).unitPrice).toBe(50000)
    expect(logic.lineState(s, MON, line(s))).toBe('priceChanged')
    expect(must(logic.placeOrder(s, MON, 'abc', '', newId, shownOf(s))).orders[0].lines[0].unitPrice).toBe(55000)
  })

  it('AC285 CT22 after a refused place only the line whose price changed again takes the price shown', () => {
    let s = must(logic.addToCart(slice(), MON, fixed('suon'), newId))
    s = must(logic.addToCart(s, MON, fixed('bunbo'), newId))
    s = withDish(s, 'suon', { price: 50000 })
    const shown = shownOf(s)
    s = withDish(s, 'bunbo', { price: 50000 })
    expect(logic.placeOrder(s, MON, 'abc', '', newId, shown)).toEqual({ ok: false, error: 'priceChanged' })
    s = logic.seePrices(s, MON, shown)
    expect(s.carts[MON]!.map((l) => l.unitPrice)).toEqual([45000, 45000])
    expect(s.carts[MON]!.map((l) => logic.lineState(s, MON, l))).toEqual(['priceChanged', 'priceChanged'])
  })

  it('AC268 CT2 a cart changed on another device after it was shown places nothing', () => {
    let s = must(logic.addToCart(slice(), MON, fixed('suon'), newId))
    const shown = shownOf(s)
    s = must(logic.setCartQty(s, MON, line(s).id, 3))
    expect(logic.placeOrder(s, MON, 'abc', '', newId, shown)).toEqual({ ok: false, error: 'cartChanged' })
    const t = must(logic.addToCart(must(logic.setCartQty(s, MON, line(s).id, 1)), MON, plate(['cakho', 'rau']), newId))
    expect(logic.placeOrder(t, MON, 'abc', '', newId, shown)).toEqual({ ok: false, error: 'cartChanged' })
    expect(logic.orderTotal(must(logic.placeOrder(s, MON, 'abc', '', newId, shownOf(s))).orders[0])).toBe(135000)
  })

  it('AC269 CT3 a line whose price changed and that is then off the menu shows only "No longer on sale today"', () => {
    let s = must(logic.addToCart(slice(), MON, fixed('bunbo'), newId))
    s = withDish(s, 'bunbo', { price: 50000 })
    s = { ...s, days: [day(MON, ['suon'], ['cakho', 'rau'])] }
    expect(logic.lineState(s, MON, line(s))).toBe('notOnSale')
    expect(logic.currentPrice(s, line(s))).toBe(50000)
  })

  it("AC270 CT4 the code comes from the day's counter, so a year later the same code is made again", () => {
    const y1 = must(
      logic.addToCart(
        slice({ clock: at(8, 0, '2026-12-02'), days: [day('2026-12-02', ['suon'], [])] }),
        '2026-12-02',
        fixed('suon'),
        newId,
      ),
    )
    const p1 = must(logic.placeOrder(y1, '2026-12-02', 'abc', '', newId, shownOf(y1, '2026-12-02')))
    expect(p1.orders[0].code).toBe('LA1202001')
    expect(p1.counters).toEqual({ '2026-12-02': 1 })
    const y2 = must(
      logic.addToCart(
        slice({ clock: at(8, 0, '2027-12-01'), days: [day('2027-12-02', ['suon'], [])] }),
        '2027-12-02',
        fixed('suon'),
        newId,
      ),
    )
    expect(must(logic.placeOrder(y2, '2027-12-02', 'abc', '', newId, shownOf(y2, '2027-12-02'))).orders[0].code).toBe('LA1202001')
    // A counter already at 6 gives the 7th code of that day.
    const s7 = { ...y1, counters: { '2026-12-02': 6 } }
    expect(must(logic.placeOrder(s7, '2026-12-02', 'abc', '', newId, shownOf(s7, '2026-12-02'))).orders[0].code).toBe('LA1202007')
  })

  it('AC271 CT5 a ready meal no longer a ready meal is no longer on sale; a plate whose dish moved group is checked on the new groups', () => {
    let s = must(logic.addToCart(slice(), MON, fixed('bunbo'), newId))
    s = must(logic.addToCart(s, MON, plate(['cakho', 'rau']), newId))
    // Bún bò's price cleared: customers no longer see it as a ready meal (CN-83).
    const a = { ...withDish(s, 'bunbo', { price: null }), days: [day(MON, ['suon'], ['suon', 'cakho', 'trung', 'rau'])] }
    expect(logic.lineState(a, MON, line(a))).toBe('notOnSale')
    // Cá kho tộ moved to "Rau" (maximum 1): 2 Rau dishes and 0 Món mặn.
    const b = withDish(s, 'cakho', { groupId: 'g-rau' })
    expect(logic.lineState(b, MON, line(b, MON, 1))).toBe('plateNotFitting')
    // With "Rau" allowing 2 and "Món mặn" 0, the moved plate still fits.
    const c = {
      ...b,
      groups: [
        { ...MAN, min: 0, included: 0 },
        { ...RAU, max: 2, included: 2 },
      ],
    }
    expect(logic.lineState(c, MON, line(c, MON, 1))).toBe('ok')
  })

  it('AC78 AC288 Q2 CT25 a plate that no longer fits shows only that, at its current price; a changed base price is a price change', () => {
    const s = must(logic.addToCart(slice(), MON, plate(['suon', 'cakho', 'rau']), newId))
    expect(line(s).unitPrice).toBe(50000)
    const lower = { ...s, groups: [{ ...MAN, max: 1 }, RAU] }
    expect(logic.lineState(lower, MON, line(lower))).toBe('plateNotFitting')
    expect(logic.placeOrder(lower, MON, 'abc', '', newId, shownOf(lower))).toEqual({ ok: false, error: 'plateNotFitting' })
    const raised = { ...s, settings: { ...s.settings, basePrice: 40000 } }
    expect(logic.lineState(raised, MON, line(raised))).toBe('priceChanged')
    expect(logic.currentPrice(raised, line(raised))).toBe(55000)
    const both = { ...lower, settings: { ...s.settings, basePrice: 40000 } }
    expect(logic.lineState(both, MON, line(both))).toBe('plateNotFitting')
    expect(logic.currentPrice(both, line(both))).toBe(55000)
  })

  it('AC280 CT16 "+" on a line that blocks placing is refused; "−" works', () => {
    let s = must(logic.addToCart(slice(), MON, fixed('bunbo', 2), newId))
    s = { ...s, days: [day(MON, ['suon'], ['cakho', 'rau'])] }
    expect(logic.setCartQty(s, MON, line(s).id, 3)).toEqual({ ok: false, error: 'notOnSale' })
    expect(line(must(logic.setCartQty(s, MON, line(s).id, 1))).qty).toBe(1)
  })

  it('AC281 CT17 the same plate with its dishes picked in another order joins its line', () => {
    let s = must(logic.addToCart(slice(), MON, plate(['cakho', 'rau']), newId))
    s = must(logic.addToCart(s, MON, plate(['rau', 'cakho']), newId))
    expect(s.carts[MON]).toEqual([expect.objectContaining({ kind: 'plate', qty: 2, unitPrice: 35000 })])
  })

  it('AC282 CT18 a note over 200 characters places nothing; a line cannot pass 99 portions', () => {
    let s = must(logic.addToCart(slice(), MON, fixed('suon', 99), newId))
    expect(logic.placeOrder(s, MON, 'abc', 'x'.repeat(201), newId, shownOf(s))).toEqual({ ok: false, error: 'noteTooLong' })
    // Spaces at the start and end are not counted.
    expect(logic.placeOrder(s, MON, 'abc', `  ${'x'.repeat(200)}  `, newId, shownOf(s)).ok).toBe(true)
    expect(logic.setCartQty(s, MON, line(s).id, 100)).toEqual({ ok: false, error: 'tooManyPortions' })
    s = must(logic.setCartQty(s, MON, line(s).id, 98))
    expect(line(s).qty).toBe(98)
  })

  it('AC284 CT21 "Add" on a line showing a price change joins it at the price just seen, without the notice', () => {
    let s = must(logic.addToCart(slice(), MON, fixed('suon'), newId))
    s = withDish(s, 'suon', { price: 50000 })
    s = must(logic.addToCart(s, MON, fixed('suon'), newId))
    expect(line(s)).toEqual(expect.objectContaining({ qty: 2, unitPrice: 50000 }))
    expect(logic.lineState(s, MON, line(s))).toBe('ok')
  })

  it('AC291 CT28 "Add" saves the price of that moment, with no notice, also when the menu showed an older one', () => {
    // The menu was loaded at 50,000; the shop set 55,000 before the tap.
    const s = withDish(slice(), 'suon', { price: 55000 })
    const added = must(logic.addToCart(s, MON, { ...fixed('suon'), unitPrice: 50000 }, newId))
    expect(line(added).unitPrice).toBe(55000)
    expect(logic.lineState(added, MON, line(added))).toBe('ok')
  })

  it("AC292 CT29 a line no longer on sale keeps its last price and still counts in the cart's total", () => {
    let s = must(logic.addToCart(slice(), MON, fixed('bunbo'), newId))
    s = must(logic.addToCart(s, MON, fixed('suon'), newId))
    s = { ...withDish(s, 'bunbo', { price: null }), days: [day(MON, ['suon'], [])] }
    s = withDish(s, 'suon', { price: 50000 })
    const shownPrice = (l: Line) => logic.currentPrice(s, l) ?? l.unitPrice
    expect(s.carts[MON]!.map(shownPrice)).toEqual([45000, 50000])
    expect(s.carts[MON]!.reduce((n, l) => n + shownPrice(l) * l.qty, 0)).toBe(95000)
  })

  it('a plate with the same dish twice is refused (a request the screen never sends)', () => {
    expect(logic.addToCart(slice(), MON, plate(['cakho', 'cakho', 'rau']), newId)).toEqual({ ok: false, error: 'invalidPlate' })
  })

  it('AC286 CT23 an "Add" that would pass 99 portions adds nothing', () => {
    const s = must(logic.addToCart(slice(), MON, fixed('suon', 97), newId))
    expect(logic.addToCart(s, MON, fixed('suon', 5), newId)).toEqual({ ok: false, error: 'tooManyPortions' })
    expect(line(must(logic.addToCart(s, MON, fixed('suon', 2), newId))).qty).toBe(99)
  })

  it('AC88 V3 a day past its cutoff refuses placing', () => {
    const s = must(logic.addToCart(slice(), MON, fixed('suon'), newId))
    const closed = { ...s, clock: at(10, 0), days: [day(MON, ['suon'], [], 9 * 60)] }
    expect(logic.placeOrder(closed, MON, 'abc', '', newId, shownOf(s))).toEqual({ ok: false, error: 'pastCutoff' })
  })

  it('AC283 CT19 "Nobody has picked it" does not count Cancelled and Rejected orders', () => {
    const o = (status: Order['status'], buildingId: string) => ({ ...must(placeOne()).orders[0], status, buildingId })
    const s = slice({ customers: [], orders: [o('cancelled', 'xyz'), o('placed', 'mno')] })
    expect(logic.nobodyPicked(s, 'xyz')).toBe(true)
    expect(logic.nobodyPicked(s, 'mno')).toBe(false)
  })

  it('AC246 CT20 approving a building moves the orders of the pending buildings merged into it', () => {
    const order = { ...must(placeOne()).orders[0], buildingId: 'lan-abc' }
    const s = slice({
      buildings: [
        { id: 'minh-abc', name: 'Tòa ABC', address: '', deliveryTime: null, past: [], state: 'pending', proposedBy: 'minh' },
        { id: 'lan-abc', name: 'tòa abc ', address: '', deliveryTime: null, past: [], state: 'pending', proposedBy: 'lan' },
      ],
      orders: [order],
    })
    const after = must(logic.approveBuilding(s, 'minh-abc', '', 690))
    expect(after.orders[0].buildingId).toBe('minh-abc')
  })
})

function placeOne() {
  const s = must(logic.addToCart(slice(), MON, fixed('suon'), newId))
  return logic.placeOrder(s, MON, 'abc', '', newId, shownOf(s))
}

// ---------- On the database ----------

const LAN = '00000000-0000-4000-8000-00000000bb01'
const MINH = '00000000-0000-4000-8000-00000000bb02'
const SHOP = '00000000-0000-4000-8000-00000000bb09'
const ABC = '00000000-0000-4000-8000-00000000cc01'
const G_MAN = '00000000-0000-4000-8000-00000000dd01'
const G_RAU = '00000000-0000-4000-8000-00000000dd02'
const SUON = '00000000-0000-4000-8000-00000000ee01'
const BUNBO = '00000000-0000-4000-8000-00000000ee02'
const CAKHO = '00000000-0000-4000-8000-00000000ee03'
const RAU_D = '00000000-0000-4000-8000-00000000ee04'

describe('carts and orders on the database', () => {
  let t: TestDb
  beforeEach(async () => {
    t = await createTestDb()
    await t.db.insert(buildings).values({ id: ABC, name: 'Tòa ABC', state: 'approved', deliveryTime: 690 })
    await t.db.insert(profiles).values([
      { id: LAN, email: 'lan@example.test', method: 'password', name: 'Lan', phone: '0912345678', buildingId: ABC },
      { id: MINH, email: 'minh@example.test', method: 'password', name: 'Minh', phone: '0912345679', buildingId: ABC },
      { id: SHOP, email: 'shop@example.test', method: 'password' },
    ])
    await t.db.insert(shopSettings).values({ basePrice: 35000 })
    await t.db.insert(dishGroups).values([
      { id: G_MAN, name: 'Món mặn', nameKey: 'món mặn', min: 1, max: 2, included: 1, extraFee: 10000, position: 0 },
      { id: G_RAU, name: 'Rau', nameKey: 'rau', min: 1, max: 1, included: 1, extraFee: 0, position: 1 },
    ])
    await t.db.insert(dishes).values([
      { id: SUON, name: 'Cơm sườn ram', nameKey: 'cơm sườn ram', price: 45000 },
      { id: BUNBO, name: 'Bún bò Huế', nameKey: 'bún bò huế', price: 45000, groupId: G_MAN },
      { id: CAKHO, name: 'Cá kho tộ', nameKey: 'cá kho tộ', price: 40000, groupId: G_MAN },
      { id: RAU_D, name: 'Rau muống xào', nameKey: 'rau muống xào', groupId: G_RAU },
    ])
    for (const date of [MON, TUE]) {
      await t.db.insert(serviceDays).values({ date })
      await t.db.insert(dayMenu).values([
        { date, dishId: SUON, kind: 'fixed' },
        { date, dishId: BUNBO, kind: 'fixed' },
        { date, dishId: BUNBO, kind: 'component' },
        { date, dishId: CAKHO, kind: 'component' },
        { date, dishId: RAU_D, kind: 'component' },
      ])
    }
  })
  afterEach(() => t.close())

  const deps = (
    me = LAN,
    clock = at(8, 0),
    complete = true,
    role: 'customer' | 'shop' = 'customer',
  ): Parameters<typeof cart.addToCart>[0] => ({
    db: t.db,
    ctx: { me, lang: 'vi', clock },
    role,
    complete,
  })
  const shopDeps = (clock = at(8, 0)) => ({ db: t.db, storage: {} as never, ctx: { me: SHOP, lang: 'vi' as const, clock } })
  const state = (me = LAN, clock = at(8, 0)) => customerState(t.db, { me, lang: 'vi', clock })
  const shown = async (me = LAN, date = MON) => {
    const s = await state(me)
    return (s.carts[date] ?? []).map((l) => ({ id: l.id, qty: l.qty, unitPrice: logic.currentPrice(s, l)! }))
  }
  const place = async (me = LAN, date = MON, buildingId = ABC, name = 'Tòa ABC') =>
    cart.placeOrder(deps(me), date, { id: buildingId, name }, '', await shown(me, date))

  it('AC57 A17 a shop account is refused by every cart action, with nothing written', async () => {
    const asShop = deps(SHOP, at(8, 0), true, 'shop')
    expect(await cart.addToCart(asShop, MON, fixed(SUON))).toEqual({ ok: false, error: 'notFound' })
    expect(await cart.setCartQty(asShop, MON, LAN, 2)).toEqual({ ok: false, error: 'notFound' })
    expect(await cart.placeOrder(asShop, MON, { id: ABC, name: 'Tòa ABC' }, '', [])).toEqual({ ok: false, error: 'notFound' })
    expect(await t.db.select().from(cartLines)).toEqual([])
  })

  it("AC17 Q14 with the server clock in UTC at 17:30 (00:30 the next day in Vietnam) the order is for Vietnam's day", async () => {
    // 17:30 UTC on Sunday 6 December is 00:30 on Monday 7 December in Vietnam.
    const { today, minutes } = clockAt(new Date('2026-12-06T17:30:00Z'), undefined, {})
    expect({ today, minutes }).toEqual({ today: MON, minutes: 30 })
    const d = deps(LAN, { today, minutes })
    expect((await cart.addToCart(d, MON, fixed(SUON))).ok).toBe(true)
    const s = await customerState(t.db, { me: LAN, lang: 'vi', clock: { today, minutes } })
    const r = await cart.placeOrder(
      d,
      MON,
      { id: ABC, name: 'Tòa ABC' },
      '',
      s.carts[MON]!.map((l) => ({ id: l.id, qty: l.qty, unitPrice: 45000 })),
    )
    expect(r.ok && r.placed?.code).toBe('LA1207001')
  })

  it('AC286 CT23 a refused "Add" says how many more the line takes in the cart held now', async () => {
    await cart.addToCart(deps(), MON, fixed(SUON, 97))
    expect(await cart.addToCart(deps(), MON, fixed(SUON, 5))).toEqual({ ok: false, error: 'tooManyPortions', left: 2 })
  })

  it('AC16 A18 an incomplete profile is refused before any write', async () => {
    expect(await cart.addToCart(deps(LAN, at(8, 0), false), MON, fixed(SUON))).toEqual({ ok: false, error: 'profileIncomplete' })
    expect(await cart.placeOrder(deps(LAN, at(8, 0), false), MON, { id: ABC, name: '' }, '', [])).toEqual({
      ok: false,
      error: 'profileIncomplete',
    })
    expect(await t.db.select().from(cartLines)).toEqual([])
  })

  it('AC17 AC21 Q14 Q15 two customers placing the same day get two codes; the cart of the other day stays', async () => {
    await cart.addToCart(deps(LAN), MON, fixed(SUON))
    await cart.addToCart(deps(LAN), TUE, fixed(BUNBO))
    await cart.addToCart(deps(MINH), TUE, plate([CAKHO, RAU_D]))
    const [a, b] = await Promise.all([place(LAN, TUE), place(MINH, TUE)])
    expect([a, b].map((r) => (r.ok ? r.placed?.code : r.error)).sort()).toEqual(['LA1208001', 'LA1208002'])
    expect((await t.db.select().from(orderCounters)).map((c) => c.last)).toEqual([2])
    expect(Object.keys((await state(LAN)).carts)).toEqual([MON])
    const lines = await t.db.select().from(orderLines)
    expect(lines.map((l) => l.unitPrice).sort()).toEqual([35000, 45000])
  })

  it('AC65 AC267 AC285 P4 CT1 CT22 a refused place keeps the price shown on the line whose price changed', async () => {
    await cart.addToCart(deps(), MON, fixed(SUON))
    await cart.addToCart(deps(), MON, fixed(BUNBO))
    await t.db.update(dishes).set({ price: 50000 }).where(eq(dishes.id, SUON))
    const seen = await shown()
    await t.db.update(dishes).set({ price: 50000 }).where(eq(dishes.id, BUNBO))
    expect(await cart.placeOrder(deps(), MON, { id: ABC, name: 'Tòa ABC' }, '', seen)).toEqual({ ok: false, error: 'priceChanged' })
    const s = await state()
    expect(s.carts[MON]!.map((l) => l.unitPrice)).toEqual([45000, 45000])
    expect(await t.db.select().from(orders)).toEqual([])
    const r = await place()
    expect(r.ok && r.placed).toEqual({ code: 'LA1207001', total: 100000 })
  })

  it('AC268 CT2 a cart changed on another device places nothing and writes nothing', async () => {
    await cart.addToCart(deps(), MON, fixed(SUON))
    const seen = await shown()
    const id = (await state()).carts[MON]![0].id
    await cart.setCartQty(deps(), MON, id, 3)
    expect(await cart.placeOrder(deps(), MON, { id: ABC, name: 'Tòa ABC' }, '', seen)).toEqual({ ok: false, error: 'cartChanged' })
    expect((await state()).carts[MON]![0]).toEqual(expect.objectContaining({ qty: 3, unitPrice: 45000 }))
  })

  it('AC274 CT10 a pending building picked in the cart and merged meanwhile places the order to the approved one', async () => {
    const lanAbc = '00000000-0000-4000-8000-00000000cc02'
    const minhAbc = '00000000-0000-4000-8000-00000000cc03'
    await t.db.update(buildings).set({ name: 'Tòa Khác' }).where(eq(buildings.id, ABC))
    await t.db.insert(buildings).values([
      { id: lanAbc, name: 'Tòa ABC', state: 'pending', proposedBy: LAN },
      { id: minhAbc, name: 'Tòa ABC', state: 'pending', proposedBy: MINH },
    ])
    await cart.addToCart(deps(), MON, fixed(SUON))
    const seen = await shown()
    expect(await bld.approveBuilding(shopDeps(), minhAbc, '', 690)).toEqual({ ok: true })
    const r = await cart.placeOrder(deps(), MON, { id: lanAbc, name: 'Tòa ABC' }, '', seen)
    expect(r.ok).toBe(true)
    expect((await t.db.select().from(orders))[0].buildingId).toBe(minhAbc)
  })

  it('AC275 CT11 an order to a building proposed at checkout leaves the default building as it is', async () => {
    const xyz = '00000000-0000-4000-8000-00000000cc04'
    await t.db.insert(buildings).values({ id: xyz, name: 'Tòa XYZ', state: 'pending', proposedBy: LAN })
    await cart.addToCart(deps(), TUE, fixed(SUON))
    expect((await place(LAN, TUE, xyz, 'Tòa XYZ')).ok).toBe(true)
    expect((await t.db.select().from(orders))[0].buildingId).toBe(xyz)
    expect((await t.db.select().from(profiles).where(eq(profiles.id, LAN)))[0].buildingId).toBe(ABC)
  })

  it('AC243 AC246 AC283 CT19 CT20 a merge moves the orders and raises their version; a Cancelled order does not count for "Nobody has picked it"', async () => {
    const lanAbc = '00000000-0000-4000-8000-00000000cc02'
    const minhAbc = '00000000-0000-4000-8000-00000000cc03'
    await t.db.update(buildings).set({ name: 'Tòa Khác' }).where(eq(buildings.id, ABC))
    await t.db.insert(buildings).values([
      { id: lanAbc, name: 'Tòa ABC', state: 'pending', proposedBy: LAN },
      { id: minhAbc, name: 'Tòa ABC', state: 'pending', proposedBy: MINH },
    ])
    await cart.addToCart(deps(), MON, fixed(SUON))
    await place(LAN, MON, lanAbc, 'Tòa ABC')
    const page = await bld.buildingsPage(shopDeps())
    expect(logic.nobodyPicked(page, lanAbc)).toBe(false)
    await t.db.update(orders).set({ status: 'cancelled' })
    expect(logic.nobodyPicked(await bld.buildingsPage(shopDeps()), lanAbc)).toBe(true)
    await t.db.update(orders).set({ status: 'placed' })
    await bld.approveBuilding(shopDeps(), minhAbc, '', 690)
    const [o] = await t.db.select().from(orders)
    expect(o.buildingId).toBe(minhAbc)
    expect(o.version).toBe(2)
  })

  it('AC63 P1 CT9 CT7 "Stop selling" is refused while an order of any day still to be delivered holds the dish; a Delivered one does not block', async () => {
    await cart.addToCart(deps(), TUE, plate([BUNBO, RAU_D]))
    await place(LAN, TUE)
    expect(await shop.setDishActive(shopDeps(), BUNBO, false)).toEqual({ ok: false, error: 'dishInActiveOrders' })
    expect((await t.db.select().from(dishes).where(eq(dishes.id, BUNBO)))[0].active).toBe(true)
    await t.db.update(orders).set({ status: 'delivered' })
    expect(await shop.setDishActive(shopDeps(), BUNBO, false)).toEqual({ ok: true })
  })

  const dishInput = (id: string, over: Record<string, unknown>) => ({
    id,
    name: 'x',
    description: '',
    nameEn: '',
    descriptionEn: '',
    fixed: true,
    price: '45000',
    component: true,
    groupId: G_MAN,
    surcharge: '0',
    drawing: null,
    photo: { kind: 'keep' as const },
    ...over,
  })

  it('AC272 AC287 CT6 CT7 CT24 clearing a kind an order still to be delivered holds is refused; moving the group is saved', async () => {
    await cart.addToCart(deps(), MON, fixed(BUNBO))
    await cart.addToCart(deps(), MON, plate([CAKHO, RAU_D]))
    await place()
    const noPrice = await shop.saveDish(shopDeps(), dishInput(BUNBO, { name: 'Bún bò Huế', fixed: false, price: '' }))
    expect(noPrice).toEqual({ ok: false, fields: { form: 'dishInActiveOrders' }, reloadGroups: false })
    const noGroup = await shop.saveDish(shopDeps(), dishInput(CAKHO, { name: 'Cá kho tộ', price: '40000', component: false }))
    expect(noGroup).toEqual({ ok: false, fields: { form: 'dishInActiveOrders' }, reloadGroups: false })
    expect((await shop.saveDish(shopDeps(), dishInput(CAKHO, { name: 'Cá kho tộ', price: '40000', groupId: G_RAU }))).ok).toBe(true)
    // Only a ready meal, and held: both messages (AC287).
    await t.db.update(dishes).set({ groupId: null }).where(eq(dishes.id, BUNBO))
    const both = await shop.saveDish(shopDeps(), dishInput(BUNBO, { name: 'Bún bò Huế', fixed: false, price: '', component: false }))
    expect(both).toEqual({ ok: false, fields: { kind: 'kindRequired', form: 'dishInActiveOrders' }, reloadGroups: false })
    // A Delivered order does not block (CT7).
    await t.db.update(orders).set({ status: 'delivered' })
    expect((await shop.saveDish(shopDeps(), dishInput(BUNBO, { name: 'Bún bò Huế', fixed: false, price: '' }))).ok).toBe(true)
  })

  it("AC273 CT8 a day's Save that takes off a dish that day's order holds saves nothing", async () => {
    await cart.addToCart(deps(), MON, fixed(BUNBO))
    await place()
    const r = await days.saveDay(
      { db: t.db, clock: at(8, 0) },
      { date: MON, fixed: [SUON], components: [CAKHO, RAU_D], cutoff: '10:00', confirmed: false },
    )
    expect(r).toEqual({ ok: false, fields: { form: 'dishInActiveOrders', held: [BUNBO] } })
    expect((await t.db.select().from(serviceDays).where(eq(serviceDays.date, MON)))[0].cutoff).toBeNull()
    // Tuesday has no order: Bún bò can go.
    expect(
      (await days.saveDay({ db: t.db, clock: at(8, 0) }, { date: TUE, fixed: [SUON], components: [], cutoff: '', confirmed: false })).ok,
    ).toBe(true)
  })

  it('AC79 Q3 at 10:00 a new default of 11:00 keeps today closed for ordering; tomorrow closes at 11:00', async () => {
    await cart.addToCart(deps(), MON, fixed(SUON))
    await cart.addToCart(deps(), TUE, fixed(SUON))
    const ten = at(10, 0)
    await t.db.update(shopSettings).set({ defaultCutoff: 570 })
    await t.db.update(serviceDays).set({ cutoff: null })
    const saved = await days.saveSettings(
      { db: t.db, clock: ten },
      { defaultCutoff: '11:00', bankBin: '970436', account: '0123456789', holder: 'COM LA', confirmed: true },
    )
    expect(saved.ok).toBe(true)
    const s = await state(LAN, ten)
    expect(logic.dayState(s, MON)).toBe('pastCutoff')
    expect(logic.cutoffOf(s, TUE)).toBe(660)
    const d = { ...deps(LAN, ten) }
    expect((await cart.placeOrder(d, MON, { id: ABC, name: '' }, '', await shown(LAN, MON))).ok).toBe(false)
  })

  it('AC279 AC289 CT15 CT26 lines of a day that has passed are deleted and not counted, today\'s stay; "Cart" counts portions', async () => {
    await cart.addToCart(deps(), MON, fixed(SUON, 2))
    await cart.addToCart(deps(), MON, plate([CAKHO, RAU_D]))
    await cart.addToCart(deps(), TUE, fixed(SUON))
    expect(cartCount(await state())).toBe(4)
    // The next day: Monday has passed, Tuesday is today.
    await cart.dropPastCarts(t.db, LAN, TUE)
    const left = await t.db.select().from(cartLines)
    expect(left.map((l) => l.date)).toEqual([TUE])
    expect(cartCount(await state(LAN, at(8, 0, TUE)))).toBe(1)
  })

  it('AC293 CT30 the 1000th order of a day gets a longer code', async () => {
    await t.db.insert(orderCounters).values({ date: MON, last: 999 })
    await cart.addToCart(deps(), MON, fixed(SUON))
    const r = await place()
    expect(r.ok && r.placed?.code).toBe('LA12071000')
  })
})
