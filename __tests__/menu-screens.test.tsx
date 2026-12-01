// The customer's week, day menu and plate builder with the real provider of PR M2-4
// (`screens/customer/CustomerPage.tsx`, B79): no "Add" until M3, the hidden parts, the A–Z order, the
// groups of the build-your-own card, a group with no dish that day and a day past its cutoff.
// Test names give AC ids and scenario ids only (X7).
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { plateValid } from '../src/domain/logic'
import type { Dish, DishGroup, ServiceDay, State } from '../src/domain/types'

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), push: vi.fn() }))

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: nav.push, back: vi.fn() }),
  useSearchParams: () => nav.params,
}))
// The real provider's Server Actions (PR M3-1); each test sets what they answer.
const actions = vi.hoisted(() => ({
  addToCartAction: vi.fn(),
  setCartQtyAction: vi.fn(),
  removeCartLineAction: vi.fn(),
  placeOrderAction: vi.fn(),
}))
vi.mock('../src/server/actions/customer', () => actions)
vi.mock('../src/server/actions/profile', () => ({ proposeBuildingAction: vi.fn() }))

const { CustomerPage } = await import('../src/screens/customer/CustomerPage')

const TODAY = '2026-11-30'
const TUE = '2026-12-01'

const group = (id: string, name: string, position: number, over: Partial<DishGroup> = {}): DishGroup => ({
  id,
  name,
  min: 1,
  max: 2,
  included: 1,
  extraFee: 10000,
  position,
  ...over,
})
const dish = (id: string, name: string, over: Partial<Dish> = {}): Dish => ({
  id,
  name,
  description: '',
  price: null,
  groupId: null,
  surcharge: 0,
  photoPath: null,
  drawing: null,
  active: true,
  ...over,
})

const GROUPS = [group('man', 'Món mặn', 0), group('rau', 'Rau', 1, { max: 1, extraFee: 0 })]
const DISHES = [
  dish('bunbo', 'Bún bò Huế', { price: 45000, nameEn: 'Hue beef noodle soup', photoPath: 'dishes/bunbo.jpg' }),
  dish('ga', 'Cơm gà', { price: 40000, drawing: 'd-comga' }),
  dish('trung', 'Trứng chiên', { groupId: 'man', surcharge: 5000 }),
  dish('cakho', 'Cá kho tộ', { groupId: 'man', photoPath: 'dishes/cakho.jpg' }),
  dish('raumuong', 'Rau muống xào', { groupId: 'rau' }),
]

function state(days: ServiceDay[], over: Partial<State> = {}): State {
  return {
    lang: 'vi',
    clock: { today: TODAY, minutes: 8 * 60 },
    me: 'lan',
    settings: { defaultCutoff: 570, bank: { name: '', account: '', holder: '' }, basePrice: 35000 },
    groups: GROUPS,
    dishes: DISHES,
    days,
    buildings: [],
    customers: [],
    orders: [],
    carts: {},
    refundReminderSeen: null,
    ...over,
  }
}

const day = (date: string, fixed: string[], components: string[], cutoff = 570): ServiceDay => ({
  date,
  menu: { fixed, components },
  cutoff,
  closed: false,
})

const PHOTOS = { bunbo: '/read/bunbo.jpg', cakho: '/read/cakho.jpg' }

function show(screenName: 'week' | 'day' | 'plate', s: State, d = TODAY, greeting: string | null = null) {
  nav.params = new URLSearchParams({ d })
  return render(<CustomerPage state={s} photos={PHOTOS} greeting={greeting} screen={screenName} />)
}

afterEach(cleanup)

describe('the real customer screens', () => {
  // AC252 described the week before M3; from PR M3-1 the line "comes in a later version" goes and
  // "Add", the quantity field and the cart card show (CN-87, AC277).
  test('AC252 AC277 U1 CT13 the week: the greeting line, then the week, without "comes in a later version"; "Add" and the cart card on the day menu and the plate builder', () => {
    const s = state([day(TODAY, ['bunbo', 'ga'], ['trung', 'cakho', 'raumuong'])])
    show('week', s, TODAY, 'Lan')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Xin chào, Lan')
    expect(screen.queryByText('Đặt cơm trên app thật sẽ có ở bản sau.')).toBeNull()
    expect(
      screen.getByRole('heading', { level: 1 }).compareDocumentPosition(screen.getByRole('heading', { level: 2, name: 'Hôm nay ăn gì?' })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(screen.getByText('Nhận đơn đến 09:30')).toBeTruthy()
    cleanup()
    show('day', { ...s, carts: { [TODAY]: [{ id: 'l1', kind: 'fixed', dishId: 'bunbo', qty: 1, unitPrice: 45000 }] } })
    expect(screen.getAllByRole('button', { name: 'Thêm' })).toHaveLength(2)
    expect(screen.getByText('Xem giỏ')).toBeTruthy()
    cleanup()
    show('plate', s)
    expect(screen.getByRole('button', { name: 'Thêm đĩa vào giỏ' })).toBeTruthy()
    expect(screen.getByText('Số đĩa')).toBeTruthy()
  })

  test('AC253 U2 a day of ready meals only has no build-your-own card; A–Z by the name shown in each language; a day of build-your-own dishes only has no "Ready meals"', () => {
    const s = state([day(TUE, ['ga', 'bunbo'], []), day('2026-12-02', [], ['trung'])])
    const names = () => [...document.querySelectorAll('[data-day-meal]')].map((li) => li.getAttribute('data-day-meal'))
    show('day', s, TUE)
    expect(document.querySelector('[data-build-card]')).toBeNull()
    expect(names()).toEqual(['Bún bò Huế', 'Cơm gà'])
    cleanup()
    show('day', { ...s, lang: 'en' }, TUE)
    expect(names()).toEqual(['Cơm gà', 'Hue beef noodle soup'])
    cleanup()
    show('day', s, '2026-12-02')
    expect(screen.queryByText('Phần ăn sẵn')).toBeNull()
    expect(document.querySelector('[data-build-card]')).not.toBeNull()
  })

  test('AC255 U4 with no base price saved there is no group and no build-your-own dish: the ready meal at 45,000 and no build-your-own card', () => {
    const s = state([day(TODAY, ['bunbo'], [])], {
      groups: [],
      settings: { defaultCutoff: 570, bank: { name: '', account: '', holder: '' }, basePrice: 0 },
    })
    show('day', s)
    expect(screen.getByText('Bún bò Huế')).toBeTruthy()
    expect(screen.getByText('45.000 ₫')).toBeTruthy()
    expect(document.querySelector('[data-build-card]')).toBeNull()
  })

  test('AC256 U5 A–Z everywhere: the week card, the build-your-own card and each group', () => {
    const s = state([day(TODAY, [], ['trung', 'raumuong', 'cakho'])])
    show('week', s, TODAY, 'Lan')
    expect(document.querySelector(`[data-week-day="${TODAY}"]`)?.textContent).toContain('Cá kho tộ, Rau muống xào, Trứng chiên')
    cleanup()
    show('day', s)
    expect(document.querySelector('[data-build-card]')?.textContent).toContain('Cá kho tộ, Rau muống xào, Trứng chiên')
    cleanup()
    show('plate', s)
    const man = document.querySelector('[data-plate-group="Món mặn"]') as HTMLElement
    expect(
      within(man)
        .getAllByRole('button')
        .map((b) => b.textContent?.replace(/[+\d.₫\s]+$/, '').trim()),
    ).toEqual(['Cá kho tộ', 'Trứng chiên'])
  })

  test('AC257 U6 the build-your-own card names the shop’s groups in their order', () => {
    show('day', state([day(TODAY, ['bunbo'], ['trung'])]))
    expect(document.querySelector('[data-build-card]')?.textContent).toContain(
      'Một đĩa cơm cho 1 người, từ 35.000 ₫: giá đã gồm cơm trắng, bạn chọn Món mặn, Rau.',
    )
  })

  test('AC254 U3 a group with no dish that day still shows; the plate is not valid; the price follows the picks', () => {
    // Rau muống xào with a surcharge of 3,000, so the price shows that it is added.
    const dishes = DISHES.map((d) => (d.id === 'raumuong' ? { ...d, surcharge: 3000 } : d))
    show('plate', state([day(TODAY, [], ['raumuong'])], { dishes }))
    const man = document.querySelector('[data-plate-group="Món mặn"]') as HTMLElement
    expect(within(man).getByText('Hôm nay không có món trong nhóm này')).toBeTruthy()
    const price = () => document.querySelector('[data-plate-price]')?.textContent
    expect(price()).toBe('35.000 ₫')
    fireEvent.click(screen.getByRole('button', { name: /Rau muống xào/ }))
    expect(price()).toBe('38.000 ₫')
    expect(screen.getByText('Món mặn: chọn ít nhất 1')).toBeTruthy()
  })

  test('AC260 U9 a group of minimum 0 with no dish that day shows its note and leaves the plate valid at 35,000', () => {
    const groups = [group('man', 'Món mặn', 0), group('canh', 'Canh', 1, { min: 0, max: 1 })]
    const s = state([day(TODAY, [], ['cakho'])], { groups })
    // The rule itself (BR-9): valid with Cá kho tộ, not valid with nothing picked.
    expect(plateValid(s, TODAY, ['cakho'])).toBe(true)
    expect(plateValid(s, TODAY, [])).toBe(false)
    show('plate', s)
    const canh = document.querySelector('[data-plate-group="Canh"]') as HTMLElement
    expect(within(canh).getByText('Hôm nay không có món trong nhóm này')).toBeTruthy()
    expect(screen.getByText('Món mặn: chọn ít nhất 1')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Cá kho tộ/ }))
    expect(screen.queryByText(/chọn ít nhất/)).toBeNull()
    expect(document.querySelector('[data-plate-price]')?.textContent).toBe('35.000 ₫')
  })

  test('AC58 R1 a dish’s photo on the day menu, on its plate builder button and cut round on the plate', () => {
    const s = state([day(TODAY, ['bunbo', 'ga'], ['cakho', 'trung'])])
    show('day', s)
    expect(document.querySelector('img[data-photo]')?.getAttribute('src')).toBe('/read/bunbo.jpg')
    expect(document.querySelector('svg[data-dish="d-comga"]')).not.toBeNull()
    cleanup()
    show('plate', s)
    fireEvent.click(screen.getByRole('button', { name: /Cá kho tộ/ }))
    fireEvent.click(screen.getByRole('button', { name: /Trứng chiên/ }))
    expect(
      screen
        .getByRole('button', { name: /Cá kho tộ/ })
        .querySelector('img')
        ?.getAttribute('src'),
    ).toBe('/read/cakho.jpg')
    expect(document.querySelector('[data-pick-photo] image')?.getAttribute('href')).toBe('/read/cakho.jpg')
    // 35,000 + Trứng chiên's 5,000 + one dish past "included 1" in Món mặn, 10,000 (BR-8).
    expect(screen.getAllByText('50.000 ₫').length).toBeGreaterThan(0)
  })

  test('AC258 U7 a day past its cutoff: the notice, every dish disabled, the base price', () => {
    show('plate', state([day(TODAY, [], ['cakho', 'raumuong'])], { clock: { today: TODAY, minutes: 600 } }))
    expect(screen.getByText('Ngày này không nhận đơn.')).toBeTruthy()
    for (const b of screen.getAllByRole('button')) expect((b as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getAllByText('35.000 ₫').length).toBeGreaterThan(0)
  })
})
