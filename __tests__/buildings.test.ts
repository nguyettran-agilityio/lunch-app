// @vitest-environment node
// The shop's Buildings screen (S-S5, PR M2-3, CN-84, B76): the rules of `domain/logic.ts` on a
// State slice, and `server/buildings.ts` with load.ts and save.ts on PGlite. Test names give AC ids
// and scenario ids only (X7).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { vietnamNow } from '@/domain/time'
import * as logic from '@/domain/logic'
import type { Building, Clock, State } from '@/domain/types'
import { buildingTimes, buildings, profiles, serviceDays, shopSettings } from '@/server/db/schema'
import { createTestDb, type TestDb } from './helpers/db'

vi.mock('server-only', () => ({}))
const server = await import('@/server/buildings')
const { loadBuildingsState, loadBuildings } = await import('@/server/load')

const TODAY = '2026-11-27'
const at = (hh: number, mm: number, today = TODAY): Clock => ({ today, minutes: hh * 60 + mm })
const T = (hh: number, mm: number) => hh * 60 + mm

let n = 0
const uid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
const LAN = '00000000-0000-4000-8000-00000000aa01'
const MINH = '00000000-0000-4000-8000-00000000aa02'
const VY = '00000000-0000-4000-8000-00000000aa03'
const SHOP = '00000000-0000-4000-8000-00000000aa09'

// ---------- The rules, on a State slice ----------

function building(name: string, over: Partial<Building> = {}): Building {
  return { id: uid(), name, address: '', deliveryTime: null, past: [], state: 'approved', proposedBy: null, ...over }
}

function slice(bs: Building[], over: Partial<State> = {}): State {
  return {
    lang: 'vi',
    clock: at(10, 0),
    me: SHOP,
    settings: { defaultCutoff: T(9, 30), bank: { name: '', account: '', holder: '' }, basePrice: 0 },
    groups: [],
    dishes: [],
    days: [],
    buildings: bs,
    customers: [],
    orders: [],
    carts: {},
    refundReminderSeen: null,
    ...over,
  }
}

const must = (r: logic.Result): State => {
  if (!r.ok) throw new Error(r.error)
  return r.state
}

describe('the rules of S-S5 (domain/logic.ts)', () => {
  it('AC240 L1 an empty address is kept empty; an empty name is refused', () => {
    const s = must(logic.addBuilding(slice([]), ' Tòa XYZ ', '  ', T(11, 30), uid))
    expect(s.buildings).toEqual([expect.objectContaining({ name: 'Tòa XYZ', address: '', state: 'approved', deliveryTime: T(11, 30) })])
    expect(logic.addBuilding(slice([]), '   ', '', T(11, 30), uid)).toEqual({ ok: false, error: 'buildingMissing' })
  })

  it('AC241 L2 the name of an approved or pending building is refused, NFD and case included; a declined one is not', () => {
    const s = slice([
      building('Tòa ABC'),
      building('Tòa MNO', { state: 'pending', proposedBy: MINH }),
      building('Tòa QRS', { state: 'declined' }),
    ])
    expect(logic.addBuilding(s, ' tòa abc ', '', T(11, 30), uid)).toEqual({ ok: false, error: 'buildingExists' })
    expect(logic.addBuilding(s, 'TÒA MNO', '', T(11, 30), uid)).toEqual({ ok: false, error: 'buildingExists' })
    expect(logic.addBuilding(s, 'Tòa ABC'.normalize('NFD'), '', T(11, 30), uid)).toEqual({ ok: false, error: 'buildingExists' })
    expect(logic.addBuilding(s, 'Tòa QRS', '', T(11, 30), uid).ok).toBe(true)
  })

  it('AC242 L3 proposing the name of an approved building picks it, creating nothing and changing no address', () => {
    const abc = building('Tòa ABC', { address: '12 Lê Lợi' })
    const s = slice([abc], { me: LAN })
    const r = logic.proposeBuilding(s, ' tòa abc ', '34 Hai Bà Trưng', uid)
    expect(r).toMatchObject({ ok: true, id: abc.id })
    expect(must(r).buildings).toEqual([abc])
  })

  it('AC243 L4 "nobody picked" for a pending building with no customer default and no order', () => {
    const abc = building('Tòa ABC', { state: 'pending', proposedBy: LAN })
    const mno = building('Tòa MNO', { state: 'pending', proposedBy: MINH })
    const s = slice([abc, mno], { customers: [{ id: MINH, name: 'Minh', phone: '', buildingId: mno.id }] })
    expect(logic.nobodyPicked(s, abc.id)).toBe(true)
    expect(logic.nobodyPicked(s, mno.id)).toBe(false)
    expect(must(logic.approveBuilding(s, abc.id, '', T(11, 30))).buildings.find((b) => b.id === abc.id)).toMatchObject({
      state: 'approved',
      deliveryTime: T(11, 30),
    })
  })

  it("AC245 L6 a change past today's cutoff keeps today's time; a second change keeps the time at the cutoff", () => {
    const abc = building('Tòa ABC', { deliveryTime: T(11, 30) })
    const s1 = must(logic.setDeliveryTime(slice([abc], { clock: at(10, 0) }), abc.id, T(12, 0)))
    const b1 = s1.buildings[0]
    expect(logic.timeChangedToday(s1, b1)).toEqual({ today: T(11, 30), next: T(12, 0) })
    expect(logic.deliveryTimeOn(b1, TODAY)).toBe(T(11, 30))
    expect(logic.deliveryTimeOn(b1, '2026-11-28')).toBe(T(12, 0))
    const s2 = must(logic.setDeliveryTime(s1, abc.id, T(12, 30)))
    expect(logic.timeChangedToday(s2, s2.buildings[0])).toEqual({ today: T(11, 30), next: T(12, 30) })
    expect(s2.buildings[0].past).toHaveLength(1)
    // Tomorrow, the card shows the new time only.
    expect(logic.timeChangedToday({ ...s2, clock: at(8, 0, '2026-11-28') }, s2.buildings[0])).toBeNull()
  })

  it('AC245 before the cutoff the change applies today; changed before, then after the cutoff', () => {
    const abc = building('Tòa ABC', { deliveryTime: T(11, 30) })
    const before = must(logic.setDeliveryTime(slice([abc], { clock: at(9, 0) }), abc.id, T(12, 0)))
    expect(logic.timeChangedToday(before, before.buildings[0])).toBeNull()
    const after = must(logic.setDeliveryTime({ ...before, clock: at(10, 0) }, abc.id, T(12, 30)))
    expect(logic.timeChangedToday(after, after.buildings[0])).toEqual({ today: T(12, 0), next: T(12, 30) })
  })

  it('AC246 L7 approving merges every pending building of the same name, defaults and orders included; a declined one stays', () => {
    const lan = building('Tòa ABC', { state: 'pending', proposedBy: LAN })
    const minh = building('tòa abc', { state: 'pending', proposedBy: MINH })
    const vy = building(' Tòa ABC ', { state: 'pending', proposedBy: VY })
    const old = building('Tòa ABC', { state: 'declined' })
    const s = slice([lan, minh, vy, old], {
      customers: [
        { id: LAN, name: 'Lan', phone: '', buildingId: lan.id },
        { id: MINH, name: 'Minh', phone: '', buildingId: minh.id },
      ],
    })
    const after = must(logic.approveBuilding(s, lan.id, '', T(11, 30)))
    expect(after.buildings.map((b) => b.id)).toEqual([lan.id, old.id])
    expect(after.customers.map((c) => c.buildingId)).toEqual([lan.id, lan.id])
  })

  it('AC247 AC248 L8 L9 a declined building is listed until an approved one has its name', () => {
    const old = building('Tòa ABC', { state: 'declined', address: '12 Lê Lợi' })
    const s = slice([old])
    expect(logic.declinedToList(s)).toEqual([old])
    expect(logic.declinedToList(must(logic.addBuilding(s, 'Tòa ABC', '', T(11, 30), uid)))).toEqual([])
    const proposed = must(logic.proposeBuilding({ ...s, me: MINH }, 'Tòa ABC', '', uid))
    const minh = proposed.buildings.find((b) => b.state === 'pending')!
    expect(logic.declinedToList(must(logic.approveBuilding(proposed, minh.id, '', T(11, 30))))).toEqual([])
  })

  it('AC249 L10 approving takes the address of the card, also an empty one', () => {
    const mno = building('Tòa MNO', { state: 'pending', proposedBy: MINH })
    const pqr = building('Tòa PQR', { state: 'pending', proposedBy: VY, address: '7 Hàng Bài' })
    const s = must(
      logic.approveBuilding(must(logic.approveBuilding(slice([mno, pqr]), mno.id, ' 5 Lý Thường Kiệt ', T(11, 45))), pqr.id, '', T(12, 0)),
    )
    expect(s.buildings.map((b) => [b.address, b.deliveryTime])).toEqual([
      ['5 Lý Thường Kiệt', T(11, 45)],
      ['', T(12, 0)],
    ])
  })

  it('AC251 L12 approving twice works as a time change; a building merged meanwhile is gone', () => {
    const abc = building('Tòa ABC', { state: 'pending', proposedBy: LAN })
    const once = must(logic.approveBuilding(slice([abc], { clock: at(9, 0) }), abc.id, '', T(11, 30)))
    const twice = must(logic.approveBuilding(once, abc.id, 'ignored', T(12, 0)))
    expect(twice.buildings[0]).toMatchObject({ deliveryTime: T(12, 0), address: '' })
    expect(logic.approveBuilding(once, uid(), '', T(11, 30))).toEqual({ ok: false, error: 'buildingGone' })
    expect(logic.setDeliveryTime(once, uid(), T(11, 30))).toEqual({ ok: false, error: 'buildingGone' })
  })

  it('BR-18 only an approved building has its time changed; approving next to an approved one of that name is refused (B78)', () => {
    const pending = building('Tòa ABC', { state: 'pending', proposedBy: LAN })
    const declined = building('Tòa QRS', { state: 'declined' })
    const s = slice([pending, declined, building('tòa abc')])
    expect(logic.setDeliveryTime(s, pending.id, T(11, 30))).toEqual({ ok: false, error: 'buildingGone' })
    expect(logic.setDeliveryTime(s, declined.id, T(11, 30))).toEqual({ ok: false, error: 'buildingGone' })
    expect(logic.approveBuilding(s, pending.id, '', T(11, 30))).toEqual({ ok: false, error: 'buildingExists' })
  })
})

// ---------- server/buildings.ts on PGlite ----------

let t: TestDb
beforeEach(async () => {
  t = await createTestDb()
  await t.db.insert(profiles).values([
    { id: LAN, email: 'lan@example.test', method: 'password', name: 'Lan', lang: 'vi' },
    { id: MINH, email: 'minh@example.test', method: 'password', name: null, lang: 'vi' },
    { id: VY, email: 'vy@example.test', method: 'password', name: 'Vy', lang: 'vi' },
  ])
})
afterEach(async () => {
  await t.close()
})

const deps = (clock: Clock = at(10, 0)) => ({ db: t.db, ctx: { me: SHOP, lang: 'vi' as const, clock } })

describe('server/buildings.ts (S-S5) on PGlite', () => {
  it('AC240 AC241 add, then the same name refused; nothing written on a refusal', async () => {
    expect(await server.addBuilding(deps(), ' Tòa XYZ ', '', T(11, 30))).toMatchObject({ ok: true })
    expect(await server.addBuilding(deps(), 'tòa xyz', '1 Phố Huế', T(11, 45))).toEqual({ ok: false, error: 'buildingExists' })
    expect(await server.addBuilding(deps(), ' ', '', T(11, 45))).toEqual({ ok: false, error: 'buildingMissing' })
    const rows = await t.db.select().from(buildings)
    expect(rows).toEqual([
      expect.objectContaining({ name: 'Tòa XYZ', address: '', state: 'approved', deliveryTime: T(11, 30), proposedBy: null }),
    ])
  })

  it('AC241 two adds of the same name at once: one is refused (one lock, B76)', async () => {
    const r = await Promise.all([
      server.addBuilding(deps(), 'Tòa XYZ', '', T(11, 30)),
      server.addBuilding(deps(), 'TÒA XYZ', '', T(11, 45)),
    ])
    expect(r.map((x) => x.ok).sort()).toEqual([false, true])
    expect(await t.db.select().from(buildings)).toHaveLength(1)
  })

  it('AC243 AC246 L4 L7 the page slice: proposers by name or email, the note; approving merges and moves the defaults', async () => {
    const [lanB, minhB, vyB] = [uid(), uid(), uid()]
    await t.db.insert(buildings).values([
      { id: lanB, name: 'Tòa ABC', state: 'pending', proposedBy: LAN },
      { id: minhB, name: 'tòa abc', state: 'pending', proposedBy: MINH },
      { id: vyB, name: ' Tòa ABC ', state: 'pending', proposedBy: VY },
    ])
    await t.db.update(profiles).set({ buildingId: lanB }).where(eq(profiles.id, LAN))
    await t.db.update(profiles).set({ buildingId: minhB }).where(eq(profiles.id, MINH))
    const s = await loadBuildingsState(t.db, deps().ctx)
    expect(logic.findCustomer(s, MINH)?.name).toBe('minh@example.test')
    expect([lanB, minhB, vyB].map((id) => logic.nobodyPicked(s, id))).toEqual([false, false, true])

    expect(await server.approveBuilding(deps(), lanB, '12 Lê Lợi', T(11, 30))).toMatchObject({ ok: true })
    const rows = await t.db.select().from(buildings)
    expect(rows).toEqual([expect.objectContaining({ id: lanB, state: 'approved', address: '12 Lê Lợi', deliveryTime: T(11, 30) })])
    const people = await t.db.select({ id: profiles.id, b: profiles.buildingId }).from(profiles)
    expect(Object.fromEntries(people.map((p) => [p.id, p.b]))).toEqual({ [LAN]: lanB, [MINH]: lanB, [VY]: null })
    // Vy's profile lists only the approved one now.
    expect((await loadBuildings(t.db, VY)).map((b) => b.id)).toEqual([lanB])
  })

  it('AC245 L6 a change past the cutoff writes one building_times row; a second change keeps it', async () => {
    const id = uid()
    await t.db.insert(buildings).values({ id, name: 'Tòa ABC', state: 'approved', deliveryTime: T(11, 30) })
    expect(await server.setDeliveryTime(deps(at(10, 0)), id, T(12, 0))).toMatchObject({ ok: true })
    expect(await server.setDeliveryTime(deps(at(10, 30)), id, T(12, 30))).toMatchObject({ ok: true })
    expect(await t.db.select().from(buildingTimes)).toEqual([{ buildingId: id, until: TODAY, time: T(11, 30) }])
    const s = await loadBuildingsState(t.db, deps().ctx)
    expect(logic.timeChangedToday(s, s.buildings[0])).toEqual({ today: T(11, 30), next: T(12, 30) })
  })

  it("AC245 today's own cutoff and the saved default count; the server clock in UTC near midnight in Vietnam", async () => {
    const id = uid()
    await t.db.insert(buildings).values({ id, name: 'Tòa ABC', state: 'approved', deliveryTime: T(11, 30) })
    await t.db.insert(shopSettings).values({ id: true, defaultCutoff: T(8, 0) })
    await t.db.insert(serviceDays).values({ date: TODAY, cutoff: T(10, 30) })
    // 10:00 is before today's own 10:30: the new time applies today.
    expect(await server.setDeliveryTime(deps(at(10, 0)), id, T(12, 0))).toMatchObject({ ok: true })
    const s = await loadBuildingsState(t.db, deps().ctx)
    expect(logic.timeChangedToday(s, s.buildings[0])).toBeNull()
    // 17:30 UTC on 27/11 is 00:30 on 28/11 in Vietnam: a new day, before the 08:00 default.
    const night = vietnamNow(new Date('2026-11-27T17:30:00Z'))
    expect(night).toEqual({ today: '2026-11-28', minutes: 30 })
    expect(await server.setDeliveryTime(deps(night), id, T(12, 15))).toMatchObject({ ok: true })
    const s2 = await loadBuildingsState(t.db, { ...deps().ctx, clock: night })
    expect(logic.timeChangedToday(s2, s2.buildings[0])).toBeNull()
    expect(logic.deliveryTimeOn(s2.buildings[0], TODAY)).toBe(T(12, 0))
  })

  it('AC251 L12 approving a building merged meanwhile answers "gone" and writes nothing', async () => {
    const [a, b] = [uid(), uid()]
    await t.db.insert(buildings).values([
      { id: a, name: 'Tòa ABC', state: 'pending', proposedBy: LAN },
      { id: b, name: 'Tòa ABC', state: 'pending', proposedBy: MINH },
    ])
    expect(await server.approveBuilding(deps(), a, '', T(11, 30))).toMatchObject({ ok: true })
    expect(await server.approveBuilding(deps(), b, '', T(12, 0))).toEqual({ ok: false, error: 'buildingGone' })
    expect(await server.setDeliveryTime(deps(), b, T(12, 0))).toEqual({ ok: false, error: 'buildingGone' })
    expect(await t.db.select({ t: buildings.deliveryTime }).from(buildings)).toEqual([{ t: T(11, 30) }])
  })
})
