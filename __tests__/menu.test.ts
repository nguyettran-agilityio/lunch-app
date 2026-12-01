// @vitest-environment node
// The customer's week, day menu and plate builder on real data (S-C3 – S-C5, PR M2-4, B79): the
// rules of `domain/days.ts` and `domain/logic.ts` the three screens use, and `server/menu.ts` with
// load.ts on PGlite. Test names give AC ids and scenario ids only (X7).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { customerDays, type DayRow } from '@/domain/days'
import { byShownName, cutoffOf, dayState } from '@/domain/logic'
import { vietnamNow } from '@/domain/time'
import type { Dish, State } from '@/domain/types'
import { dayMenu, dishGroups, dishes, serviceDays, shopSettings } from '@/server/db/schema'
import type { StorageProvider } from '@/server/storage/provider'
import { createTestDb, type TestDb } from './helpers/db'

vi.mock('server-only', () => ({}))
const server = await import('@/server/menu')

const MAN = 'g-man'
// A customer id: since PR M3-1 the week loads the customer's carts, whose column is a uuid.
const ME = '00000000-0000-4000-8000-000000000001'
const RAU = 'g-rau'

function dish(id: string, name: string, over: Partial<Dish> = {}): Dish {
  return { id, name, description: '', price: null, groupId: null, surcharge: 0, photoPath: null, drawing: null, active: true, ...over }
}

const row = (date: string, menu: DayRow['menu'], over: Partial<DayRow> = {}): DayRow => ({
  date,
  cutoff: null,
  lockedCutoff: null,
  closed: false,
  menu,
  ...over,
})

describe('the days customers see', () => {
  const suon = dish('suon', 'Cơm sườn ram', { price: 45000, groupId: MAN })
  const trung = dish('trung', 'Trứng chiên', { groupId: RAU })
  const bunbo = dish('bunbo', 'Bún bò Huế', { price: 45000, active: false })

  it('AC222 AC234 J1 J13 a dish shows only in the kinds still true; one moved shows in its new group; one not sold is hidden', () => {
    const noFixed = { ...suon, price: null }
    const noGroup = { ...trung, groupId: null, price: 30000 }
    const [thu] = customerDays(
      [
        row('2026-12-03', [
          { dishId: 'suon', kind: 'fixed' },
          { dishId: 'trung', kind: 'component' },
          { dishId: 'bunbo', kind: 'fixed' },
        ]),
      ],
      [noFixed, trung, bunbo],
      570,
    )
    // Cơm sườn ram is no longer a ready meal, Bún bò is not sold: only Trứng chiên, in its (new) group.
    expect(thu.menu).toEqual({ fixed: [], components: ['trung'] })
    const [mon] = customerDays([row('2026-12-07', [{ dishId: 'trung', kind: 'component' }])], [noGroup], 570)
    expect(mon.menu).toBeNull()
  })

  it('AC239 J18 a dish not sold is seen in both kinds only after "Sell again"', () => {
    const rows = [
      row('2026-12-03', [
        { dishId: 'suon', kind: 'fixed' },
        { dishId: 'suon', kind: 'component' },
      ]),
    ]
    expect(customerDays(rows, [{ ...suon, active: false }], 570)[0].menu).toBeNull()
    expect(customerDays(rows, [suon], 570)[0].menu).toEqual({ fixed: ['suon'], components: ['suon'] })
  })

  it('AC238 J17 AC196 H2 a day whose only dish is not sold is "no menu yet"', () => {
    const [today] = customerDays([row('2026-11-27', [{ dishId: 'bunbo', kind: 'fixed' }], { cutoff: 540 })], [bunbo], 570)
    expect(today.menu).toBeNull()
    const s = { clock: { today: '2026-11-27', minutes: 600 }, days: [today], settings: { defaultCutoff: 570 } } as unknown as State
    expect(dayState(s, '2026-11-27')).toBe('noMenu')
  })

  it('AC252 U1 the cutoff in force: the own one, else the default kept once past it, else the default', () => {
    const menu = [{ dishId: 'suon', kind: 'fixed' as const }]
    const days = customerDays(
      [row('2026-11-27', menu, { lockedCutoff: 570 }), row('2026-11-28', menu, { cutoff: 660 }), row('2026-11-29', menu)],
      [suon],
      600,
    )
    const s = { clock: { today: '2026-11-27', minutes: 580 }, days, settings: { defaultCutoff: 600 } } as unknown as State
    expect(days.map((d) => cutoffOf(s, d.date))).toEqual([570, 660, 600])
    // Today kept 09:30 when the default became 10:00 after it: past its cutoff at 09:40.
    expect(dayState(s, '2026-11-27')).toBe('pastCutoff')
  })

  it('AC253 AC256 U2 U5 dishes A–Z by the name shown, in Vietnamese and in English', () => {
    const list = [
      dish('bunbo', 'Bún bò Huế', { nameEn: 'Hue beef noodle soup' }),
      dish('ga', 'Cơm gà'),
      dish('trung', 'Trứng chiên'),
      dish('cakho', 'Cá kho tộ'),
    ]
    const s = (lang: 'vi' | 'en') => ({ lang, dishes: list }) as unknown as State
    expect(byShownName(s('vi'), ['trung', 'ga', 'cakho', 'bunbo'])).toEqual(['bunbo', 'cakho', 'ga', 'trung'])
    expect(byShownName(s('en'), ['trung', 'ga', 'cakho', 'bunbo'])).toEqual(['cakho', 'ga', 'bunbo', 'trung'])
  })
})

describe("the customer's week on the database", () => {
  let t: TestDb
  const storage: StorageProvider = {
    uploadUrl: async (p) => `/upload/${p}`,
    info: async () => null,
    readUrls: async (paths) => new Map(paths.map((p) => [p, `/read/${p}`])),
    remove: async () => {},
  }

  beforeEach(async () => {
    t = await createTestDb()
  })

  afterEach(async () => {
    await t.close()
  })

  it('AC255 U4 with the rules screen never saved: base price 0, no group, and the ready meal on today’s menu', async () => {
    const [b] = await t.db.insert(dishes).values({ name: 'Bún bò Huế', nameKey: 'bún bò huế', price: 45000 }).returning()
    await t.db.insert(serviceDays).values({ date: '2026-11-27' })
    await t.db.insert(dayMenu).values({ date: '2026-11-27', dishId: b.id, kind: 'fixed' })
    const { state } = await server.customerWeek({
      db: t.db,
      storage,
      ctx: { me: ME, lang: 'vi', clock: { today: '2026-11-27', minutes: 480 } },
    })
    expect(state.settings.basePrice).toBe(0)
    expect(state.settings.defaultCutoff).toBe(570)
    expect(state.groups).toEqual([])
    expect(state.days).toEqual([{ date: '2026-11-27', menu: { fixed: [b.id], components: [] }, cutoff: 570, closed: false }])
  })

  it('AC58 R1 AC257 U6 the photo addresses of the dishes on the menus only, and the groups in their order', async () => {
    await t.db.insert(shopSettings).values({ basePrice: 35000, defaultCutoff: 600 })
    const [rau, man] = await t.db
      .insert(dishGroups)
      .values([
        { name: 'Rau', nameKey: 'rau', min: 1, max: 1, included: 1, extraFee: 0, position: 1 },
        { name: 'Món mặn', nameKey: 'món mặn', min: 1, max: 2, included: 1, extraFee: 10000, position: 0 },
      ])
      .returning()
    const [cakho, other] = await t.db
      .insert(dishes)
      .values([
        { name: 'Cá kho tộ', nameKey: 'cá kho tộ', groupId: man.id, photoPath: 'dishes/a.jpg' },
        { name: 'Ấp chả', nameKey: 'ấp chả', price: 30000, photoPath: 'dishes/b.jpg' },
        { name: 'Rau muống', nameKey: 'rau muống', groupId: rau.id },
      ])
      .returning()
    await t.db.insert(serviceDays).values({ date: '2026-11-28' })
    await t.db.insert(dayMenu).values({ date: '2026-11-28', dishId: cakho.id, kind: 'component' })
    const { state, photos } = await server.customerWeek({
      db: t.db,
      storage,
      ctx: { me: ME, lang: 'vi', clock: { today: '2026-11-27', minutes: 480 } },
    })
    expect(photos).toEqual({ [cakho.id]: '/read/dishes/a.jpg' })
    expect(photos[other.id]).toBeUndefined()
    expect(state.groups.map((g) => g.name)).toEqual(['Món mặn', 'Rau'])
    expect(state.settings.basePrice).toBe(35000)
    expect(state.days[0].cutoff).toBe(600)
  })

  it('AC252 U1 at 00:30 in Vietnam with the server in UTC (17:30 the day before), the week starts on Vietnam’s day', async () => {
    const [b] = await t.db.insert(dishes).values({ name: 'Bún bò Huế', nameKey: 'bún bò huế', price: 45000 }).returning()
    await t.db.insert(serviceDays).values([{ date: '2026-11-27' }, { date: '2026-12-04' }])
    await t.db.insert(dayMenu).values([
      { date: '2026-11-27', dishId: b.id, kind: 'fixed' },
      { date: '2026-12-04', dishId: b.id, kind: 'fixed' },
    ])
    const clock = vietnamNow(new Date('2026-11-27T17:30:00Z'))
    expect(clock.today).toBe('2026-11-28')
    const { state } = await server.customerWeek({
      db: t.db,
      storage,
      ctx: { me: ME, lang: 'vi', clock: { today: clock.today, minutes: clock.minutes } },
    })
    // 27/11 is past in Vietnam; 4/12 is the 7th day.
    expect(state.days.map((d) => d.date)).toEqual(['2026-12-04'])
  })
})
