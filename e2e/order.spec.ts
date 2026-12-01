// Carts and placing an order, S-C4 – S-C6 (PR M3-1, CN-87, B83), on the e2e server in the test
// sign-in mode, with the server in UTC (playwright.config.ts). The dishes, groups, days and settings
// are shared by the whole shop, so this file runs in its own project after the others, its tests one
// after the other, with dish and group names of its own ("TO …"), in a week of its own far ahead
// (B59). The rules behind each case also run in Vitest (__tests__/cart.test.ts). Test names give AC
// ids and scenario ids only (X7).
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { messages } from '@/domain/i18n'
import { addDays } from '@/domain/time'
import { completeProfile, confirmedOnProfile, fresh, proposeBuilding, saveProfile, setClock } from './helpers'

test.describe.configure({ mode: 'serial' })

const vi = messages.vi
const HOUR = 3600 * 1000
// A week of this file's own: no menu left by another file shows in it.
const SHIFT = 200

/** Sets this context's clock to hh:mm of Vietnam's today `shift` days later; returns that day. */
async function vietnamClock(context: BrowserContext, hh: number, mm: number, shift = SHIFT): Promise<string> {
  const today = addDays(new Date(Date.now() + 7 * HOUR).toISOString().slice(0, 10), shift)
  const target = Date.parse(`${today}T00:00:00Z`) - 7 * HOUR + (hh * 60 + mm) * 60 * 1000
  await setClock(context, Math.round((target - Date.now()) / 1000))
  return today
}

const D0 = addDays(new Date(Date.now() + 7 * HOUR).toISOString().slice(0, 10), SHIFT)
const D1 = addDays(D0, 1)
const code = (date: string) => new RegExp(`LA${date.slice(5, 7)}${date.slice(8, 10)}\\d{3}`)

async function shopPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext()
  await vietnamClock(context, 8, 0)
  const page = await context.newPage()
  expect((await page.request.get('/test/sign-in?account=shop')).status()).toBe(200)
  return page
}

/** Taps a button that runs a Server Action and waits for its answer. */
async function tap(page: Page, name: string | RegExp, scope = page.locator('main')) {
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'POST'),
    scope.getByRole('button', { name, exact: true }).first().click(),
  ])
  await page.waitForLoadState('networkidle')
}

async function addDish(page: Page, d: { name: string; price?: string; group?: string; surcharge?: string }) {
  await page.goto('/shop/dishes')
  await page.getByRole('button', { name: 'Thêm món' }).click()
  await page.locator('#dish-name').fill(d.name)
  if (d.price) {
    await page.getByLabel('Phần ăn sẵn').check()
    await page.locator('#dish-price').fill(d.price)
  }
  if (d.group) {
    await page.getByLabel('Món của cơm tự chọn').check()
    await page.locator('#dish-group').selectOption({ label: d.group })
    await page.locator('#dish-surcharge').fill(d.surcharge ?? '0')
  }
  await tap(page, 'Lưu')
  await expect(page.locator(`[data-dish-card="${d.name}"]`)).toBeVisible()
}

async function setPrice(page: Page, name: string, price: string) {
  await page.goto('/shop/dishes')
  await page.getByRole('button', { name: `Sửa ${name}` }).click()
  await page.locator('#dish-price').fill(price)
  await tap(page, 'Lưu')
  await expect(page.locator('#dish-price')).toHaveCount(0)
}

async function openDay(page: Page, date: string) {
  await page.goto('/shop/days')
  await page.locator(`[data-day-card="${date}"]`).getByRole('button').first().click()
  await expect(page.locator('#day-cutoff')).toBeVisible()
}

/** A customer with a complete profile and a building of their own (pending), at 08:00 of D0. */
async function customer(browser: Browser, tag: string, options: { timezoneId?: string } = {}) {
  const context = await browser.newContext(options)
  await vietnamClock(context, 8, 0)
  const page = await context.newPage()
  const a = fresh(tag)
  await confirmedOnProfile(page, a)
  await page.locator('#field-name:visible').fill(`Khách ${tag}`)
  await proposeBuilding(page, `Tòa ${tag}`)
  await saveProfile(page)
  return { page, context, ...a }
}

const meal = (page: Page, name: string) => page.locator(`[data-day-meal="${name}"]:visible`)
const pick = (page: Page, name: string) => page.locator('main').getByRole('button', { name: new RegExp(`^${name}`) })
const cartDay = (page: Page, date: string) => page.locator(`[data-cart-day="${date}"]:visible`)

async function addMeal(page: Page, date: string, name: string) {
  await page.goto(`/day?d=${date}`)
  await tap(page, vi.day.add, meal(page, name))
}

/** The number on "Cart" in the header menu, "0" when it shows none (AC289). */
async function headerCount(page: Page): Promise<string> {
  const summary = page.locator('summary:visible', { hasText: vi.real.accountMenu })
  await summary.click()
  await expect(page.locator('[data-nav-cart]:visible')).toBeVisible()
  const badge = page.locator('[data-cart-count]:visible')
  const n = (await badge.count()) ? await badge.innerText() : '0'
  await summary.click()
  return n
}

test('setup: the groups, dishes and two days this file uses', async ({ browser }) => {
  const page = await shopPage(browser)
  // The groups of other files: minimum 0, so a plate here needs only this file's groups.
  await page.goto('/shop/rules')
  await page.locator('#rules-base-price').fill('35000')
  for (const row of await page.locator('li[data-group-row]').all()) await row.getByLabel('Tối thiểu', { exact: true }).fill('0')
  for (const [name, min, max, included, fee] of [
    ['TO Mặn', '1', '2', '1', '10000'],
    ['TO Rau', '1', '1', '1', '0'],
  ]) {
    await page.getByRole('button', { name: '+ Thêm nhóm' }).click()
    const row = page.locator('li[data-group-row]').last()
    await row.getByLabel('Tên nhóm', { exact: true }).fill(name)
    for (const [field, v] of [
      ['Tối thiểu', min],
      ['Tối đa', max],
      ['Kèm sẵn', included],
      ['Phí thêm món', fee],
    ])
      await row.getByLabel(field, { exact: true }).fill(v)
  }
  await tap(page, 'Lưu')
  await expect(page.getByRole('status')).toContainText('Đã lưu')
  await addDish(page, { name: 'TO Sườn', price: '45000' })
  await addDish(page, { name: 'TO Bún bò', price: '45000' })
  await addDish(page, { name: 'TO Cá kho', group: 'TO Mặn' })
  await addDish(page, { name: 'TO Trứng', group: 'TO Mặn', surcharge: '5000' })
  await addDish(page, { name: 'TO Rau muống', group: 'TO Rau' })
  // Only in the cart of the AC60 test, never in an order, so the shop can take it off the menu.
  await addDish(page, { name: 'TO Đậu', group: 'TO Mặn' })
  for (const [date, fixed, components] of [
    [D0, ['TO Sườn', 'TO Bún bò'], ['TO Cá kho', 'TO Trứng', 'TO Rau muống', 'TO Đậu']],
    [D1, ['TO Sườn'], []],
  ] as const) {
    await openDay(page, date)
    for (const name of fixed) await page.locator(`[data-day-dish="${name}"]`).getByLabel(vi.shopSetup.fixed).check()
    for (const name of components) await page.locator(`[data-day-dish="${name}"]`).getByLabel(vi.shopSetup.component).check()
    await page.locator('#day-cutoff').fill('23:00')
    await tap(page, 'Lưu')
    await expect(page.getByRole('status')).toContainText('Đã lưu')
  }
  await page.context().close()
})

test("AC3 AC17 AC21 AC277 AC289 D1 D2 Q14 Q15 UI-3 CT13 CT26 a ready meal and a plate in one day's cart, another day kept, placed with its code; the browser in another time zone", async ({
  browser,
}) => {
  // The browser in New York: the days and cutoffs are still Vietnam's (AC17).
  const c = await customer(browser, 'to-a', { timezoneId: 'America/New_York' })
  const p = c.page
  // The week shows Vietnam's days and the cutoff typed by the shop (Q14).
  await p.goto('/')
  await expect(p.locator(`[data-week-day="${D0}"]:visible`)).toContainText(vi.week.open('23:00'))
  await addMeal(p, D1, 'TO Sườn')
  // The quantity field of the menu: 2 portions in one "Add" (AC286).
  await p.goto(`/day?d=${D0}`)
  await meal(p, 'TO Sườn').getByRole('button', { name: vi.common.qtyPlus }).click()
  await tap(p, vi.day.add, meal(p, 'TO Sườn'))
  await expect(meal(p, 'TO Sườn')).toContainText(vi.day.addedMore('TO Sườn', 2, 2))
  // Back to 1 with "−" in the cart.
  await p.goto('/cart')
  await tap(p, vi.common.qtyMinus, cartDay(p, D0))
  await expect(cartDay(p, D0).locator('[data-cart-line]')).toContainText('× 1')
  // The plate: 35,000, then 50,000 with Trứng (5,000 + one main past "included 1"); 0 mains cannot be added (AC3).
  await p.goto(`/plate?d=${D0}`)
  await pick(p, 'TO Rau muống').click()
  await expect(p.getByRole('button', { name: vi.plate.add })).toBeDisabled()
  await pick(p, 'TO Cá kho').click()
  await expect(p.locator('[data-plate-price]:visible')).toHaveText('35.000 ₫')
  await pick(p, 'TO Trứng').click()
  await expect(p.locator('[data-plate-price]:visible')).toHaveText('50.000 ₫')
  await tap(p, vi.plate.add)
  await expect(p).toHaveURL(new RegExp(`/day\\?d=${D0}$`))
  // "Cart" counts portions of every cart (AC289).
  expect(await headerCount(p)).toBe('3')
  await p.goto('/cart')
  await expect(cartDay(p, D0).locator('[data-cart-line]')).toHaveCount(2)
  // Each line has a picture (UI-3).
  await expect(cartDay(p, D0).locator('[data-cart-line] svg').first()).toBeVisible()
  await expect(cartDay(p, D0).locator('[data-cart-total]')).toHaveText('95.000 ₫')
  for (const width of [375, 1280]) {
    await p.setViewportSize({ width, height: 900 })
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  }
  await cartDay(p, D0).getByLabel(vi.cart.note).fill('Tầng 3')
  await tap(p, vi.cart.place, cartDay(p, D0))
  await expect(p.locator('[data-placed]:visible')).toContainText(code(D0))
  await expect(p.locator('[data-placed]:visible')).toContainText('95.000 ₫')
  // Tuesday's cart is still there (AC21); "Cart" now counts 1.
  await expect(cartDay(p, D1)).toBeVisible()
  await expect(cartDay(p, D0)).toHaveCount(0)
  expect(await headerCount(p)).toBe('1')
  await p.goto('/')
  await expect(p.getByText(vi.real.laterVersion)).toHaveCount(0)
  await c.context.close()
})

test('AC59 AC65 AC267 R2 P4 CT1 a price changed shows "Price changed from"; one changed after the cart was shown places nothing', async ({
  browser,
}) => {
  const shop = await shopPage(browser)
  const c = await customer(browser, 'to-b')
  const p = c.page
  await addMeal(p, D0, 'TO Sườn')
  await setPrice(shop, 'TO Sườn', '50000')
  await p.goto('/cart')
  const line = cartDay(p, D0).locator('[data-cart-line]')
  await expect(line).toContainText('50.000 ₫')
  await expect(line.locator('[data-line-note]')).toHaveText(vi.cart.priceChangedFrom('45.000 ₫'))
  // The cart is on the screen at 50,000; the shop sets 55,000; the tap places nothing (AC65).
  await setPrice(shop, 'TO Sườn', '55000')
  await tap(p, vi.cart.place, cartDay(p, D0))
  await expect(cartDay(p, D0).getByRole('alert')).toHaveText(vi.errors.priceChanged)
  await expect(line).toContainText('55.000 ₫')
  await expect(line.locator('[data-line-note]')).toHaveText(vi.cart.priceChangedFrom('50.000 ₫'))
  await tap(p, vi.cart.place, cartDay(p, D0))
  await expect(p.locator('[data-placed]:visible')).toContainText('55.000 ₫')
  await setPrice(shop, 'TO Sườn', '45000')
  await shop.context().close()
  await c.context.close()
})

test('AC60 AC280 R3 CT16 dishes taken off the menu mark their lines, which block placing and cannot be raised, until removed', async ({
  browser,
}) => {
  const shop = await shopPage(browser)
  const c = await customer(browser, 'to-c')
  const p = c.page
  await addMeal(p, D0, 'TO Bún bò')
  await addMeal(p, D0, 'TO Sườn')
  await p.goto(`/plate?d=${D0}`)
  await pick(p, 'TO Đậu').click()
  await pick(p, 'TO Rau muống').click()
  await tap(p, vi.plate.add)
  // The shop takes Bún bò off the day's menu and stops selling Đậu, a dish of the plate (R3); no order holds them.
  await openDay(shop, D0)
  await shop.locator('[data-day-dish="TO Bún bò"]').getByLabel(vi.shopSetup.fixed).uncheck()
  await tap(shop, 'Lưu')
  await expect(shop.getByRole('status')).toContainText('Đã lưu')
  await shop.goto('/shop/dishes')
  await shop.getByRole('button', { name: 'Sửa TO Đậu' }).click()
  await tap(shop, vi.shopSetup.stopSelling)
  await expect(shop.getByRole('button', { name: `${vi.shopSetup.sellAgain} TO Đậu` })).toBeVisible()
  await p.goto('/cart')
  const notes = cartDay(p, D0).locator('[data-line-note]')
  await expect(notes).toHaveText([vi.errors.notOnSale, vi.errors.notOnSale])
  await expect(cartDay(p, D0).getByRole('button', { name: vi.cart.place })).toBeDisabled()
  const bunbo = cartDay(p, D0).locator('[data-cart-line]').first()
  await expect(bunbo.getByRole('button', { name: vi.common.qtyPlus })).toBeDisabled()
  // Remove the two marked lines; Sườn stays.
  for (let i = 0; i < 2; i++)
    await tap(
      p,
      vi.cart.remove,
      cartDay(p, D0)
        .locator('[data-cart-line]', { has: p.locator('[data-line-note]') })
        .first(),
    )
  await expect(cartDay(p, D0).locator('[data-cart-line]')).toHaveCount(1)
  await expect(cartDay(p, D0).getByRole('button', { name: vi.cart.place })).toBeEnabled()
  await shop.context().close()
  await c.context.close()
})

test('AC63 P1 "Stop selling" a dish an order still to be delivered holds is refused, with the reason', async ({ browser }) => {
  const shop = await shopPage(browser)
  await shop.goto('/shop/dishes')
  await shop.getByRole('button', { name: 'Sửa TO Sườn' }).click()
  await tap(shop, vi.shopSetup.stopSelling)
  await expect(shop.locator('[data-dish-form-error]')).toHaveText(vi.errors.dishInActiveOrders)
  await shop.goto('/shop/dishes')
  // Still sold: no "Sell again" on its card.
  await expect(shop.getByRole('button', { name: `${vi.shopSetup.sellAgain} TO Sườn` })).toHaveCount(0)
  await shop.context().close()
})

test('AC57 A17 a shop account has no cart and no way to order', async ({ page }) => {
  expect((await page.request.get('/test/sign-in?account=shop')).status()).toBe(200)
  await page.goto('/cart')
  await expect(page).toHaveURL(/\/shop$/)
  await page.goto(`/day?d=${D0}`)
  await expect(page).toHaveURL(/\/shop$/)
})

test('AC16 AC278 AC290 A18 CT14 CT27 an incomplete profile goes to the profile on "Add" and on the cart, then back, the plate\'s dishes kept', async ({
  browser,
}) => {
  const context = await browser.newContext()
  await vietnamClock(context, 8, 0)
  const p = await context.newPage()
  await confirmedOnProfile(p, fresh('to-d'))
  const profileThen = (next: string) => (u: URL) => u.pathname === '/profile' && u.searchParams.get('next') === next
  await p.goto('/cart')
  await expect(p).toHaveURL(profileThen('/cart'))
  await p.goto(`/day?d=${D0}`)
  await meal(p, 'TO Sườn').getByRole('button', { name: vi.day.add, exact: true }).click()
  await expect(p).toHaveURL(profileThen(`/day?d=${D0}`))
  await p.goto(`/plate?d=${D0}`)
  await pick(p, 'TO Cá kho').click()
  await pick(p, 'TO Rau muống').click()
  await p.getByRole('button', { name: vi.plate.add }).click()
  await expect(p).toHaveURL(/\/profile\?next=/)
  await completeProfile(p, 'Khách to-d', 'Tòa to-d')
  await expect(p).toHaveURL(new RegExp(`/plate\\?d=${D0}&picks=`))
  await expect(pick(p, 'TO Cá kho')).toHaveAttribute('aria-pressed', 'true')
  await expect(pick(p, 'TO Rau muống')).toHaveAttribute('aria-pressed', 'true')
  // Nothing was added on the way (AC278).
  expect(await headerCount(p)).toBe('0')
  await context.close()
})

test('AC276 CT12 the note and the building typed in the cart are not kept when the customer leaves the cart', async ({ browser }) => {
  const c = await customer(browser, 'to-e')
  const p = c.page
  await addMeal(p, D1, 'TO Sườn')
  await p.goto('/cart')
  const building = cartDay(p, D1).locator('select')
  const own = await building.inputValue()
  // Another building of the list, then the note.
  const other = await building
    .locator('option')
    .evaluateAll((os, v) => os.map((o) => (o as HTMLOptionElement).value).find((x) => x && x !== v), own)
  await building.selectOption(other!)
  await cartDay(p, D1).getByLabel(vi.cart.note).fill('Tầng 3')
  await cartDay(p, D1)
    .getByRole('link', { name: `+ ${vi.cart.addMore}` })
    .click()
  await expect(p).toHaveURL(new RegExp(`/day\\?d=${D1}$`))
  await p.goto('/cart')
  await expect(cartDay(p, D1).getByLabel(vi.cart.note)).toHaveValue('')
  await expect(cartDay(p, D1).locator('select')).toHaveValue(own)
  await c.context.close()
})

test('AC275 CT11 a building proposed in the cart is picked for that order and the order is placed', async ({ browser }) => {
  const c = await customer(browser, 'to-f')
  const p = c.page
  await addMeal(p, D1, 'TO Sườn')
  await p.goto('/cart')
  const card = cartDay(p, D1)
  await card.getByRole('button', { name: vi.cart.propose }).click()
  await card.getByLabel(vi.cart.proposeName).fill('Tòa XYZ to-f')
  await tap(p, vi.cart.proposeSave, card)
  await expect(card.locator('select option:checked')).toHaveText(`Tòa XYZ to-f (${vi.cart.pending})`)
  await tap(p, vi.cart.place, card)
  await expect(p.locator('[data-placed]:visible')).toContainText(code(D1))
  // The default building is still the one of the profile.
  await p.goto('/profile')
  await expect(p.locator('#field-buildingId:visible option:checked')).toHaveText(/Tòa to-f/)
  // Proposed in another day's cart, then left without placing: the shop has it to approve.
  await addMeal(p, D0, 'TO Sườn')
  await p.goto('/cart')
  const other = cartDay(p, D0)
  await other.getByRole('button', { name: vi.cart.propose }).click()
  await other.getByLabel(vi.cart.proposeName).fill('Tòa MNO to-f')
  await tap(p, vi.cart.proposeSave, other)
  await p.goto('/')
  const shop = await shopPage(browser)
  await shop.goto('/shop/buildings')
  await expect(shop.locator('main').getByText('Tòa MNO to-f', { exact: true })).toBeVisible()
  await shop.context().close()
  await c.context.close()
})

test('AC278 CT14 after saving the profile the customer is back on the day menu, or on the cart', async ({ browser }) => {
  for (const [from, tag] of [
    [`/day?d=${D0}`, 'to-g'],
    ['/cart', 'to-h'],
  ] as const) {
    const context = await browser.newContext()
    await vietnamClock(context, 8, 0)
    const p = await context.newPage()
    await confirmedOnProfile(p, fresh(tag))
    if (from === '/cart') await p.goto('/cart')
    else {
      await p.goto(from)
      await meal(p, 'TO Sườn').getByRole('button', { name: vi.day.add, exact: true }).click()
    }
    await expect(p).toHaveURL(/\/profile\?next=/)
    await completeProfile(p, `Khách ${tag}`, `Tòa ${tag}`)
    await expect(p).toHaveURL((u) => `${u.pathname}${u.search}` === from)
    await context.close()
  }
})
