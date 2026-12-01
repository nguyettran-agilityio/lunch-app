// The customer's week, day menu and plate builder on real data, S-C3 – S-C5 (PR M2-4, B79), on the
// e2e server in the test sign-in mode, with the server in UTC (playwright.config.ts). The dishes,
// groups, days and settings are shared by the whole shop, so this file runs in its own project after
// the others (B79), its tests one after the other, with dish and group names of its own ("TĐ …").
// Each test moves the clock of its browser contexts to a week of its own far ahead (B59), so no day
// menu left by another file shows in it. "Add" and the cart from PR M3-1 are tested in order.spec.ts. Test names give AC ids and scenario ids
// only (X7).
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { messages } from '@/domain/i18n'
import { addDays } from '@/domain/time'
import { confirmedOnProfile, fresh, proposeBuilding, saveProfile, setClock, setLang } from './helpers'

test.describe.configure({ mode: 'serial' })

const vi = messages.vi
const en = messages.en
const HOUR = 3600 * 1000

// Small real image the browser can draw and shrink (as in dishes.spec.ts).
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGNgYPj/n4GBgYGBgYGBAQAs/AX7wJtWuwAAAABJRU5ErkJggg==',
  'base64',
)

/** Sets this context's clock to hh:mm of Vietnam's today `shift` days later; returns that day. */
async function vietnamClock(context: BrowserContext, hh: number, mm: number, shift: number): Promise<string> {
  const today = addDays(new Date(Date.now() + 7 * HOUR).toISOString().slice(0, 10), shift)
  const target = Date.parse(`${today}T00:00:00Z`) - 7 * HOUR + (hh * 60 + mm) * 60 * 1000
  await setClock(context, Math.round((target - Date.now()) / 1000))
  return today
}

async function asShop(page: Page) {
  expect((await page.request.get('/test/sign-in?account=shop')).status()).toBe(200)
}

/** Taps a button that runs a Server Action and waits for its answer. */
async function tap(page: Page, name: string) {
  await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST'), page.getByRole('button', { name, exact: true }).click()])
  await page.waitForLoadState('networkidle')
}

/** Adds groups at the end of the Build-your-own rules screen and saves; the base price too when given. */
async function addGroups(page: Page, groups: [name: string, min: string, max: string, included: string, fee: string][], base?: string) {
  await page.goto('/shop/rules')
  if (base) await page.locator('#rules-base-price').fill(base)
  for (const [name, ...values] of groups) {
    await page.getByRole('button', { name: '+ Thêm nhóm' }).click()
    const row = page.locator('li[data-group-row]').last()
    await row.getByLabel('Tên nhóm', { exact: true }).fill(name)
    for (const [field, v] of ['Tối thiểu', 'Tối đa', 'Kèm sẵn', 'Phí thêm món'].map((f, i) => [f, values[i]]))
      await row.getByLabel(field, { exact: true }).fill(v)
  }
  await tap(page, 'Lưu')
  await expect(page.getByRole('status')).toContainText('Đã lưu')
}

type NewDish = { name: string; price?: string; group?: string; surcharge?: string; nameEn?: string; drawing?: string; photo?: boolean }

async function addDish(page: Page, d: NewDish) {
  await page.goto('/shop/dishes')
  await page.getByRole('button', { name: 'Thêm món' }).click()
  await page.locator('#dish-name').fill(d.name)
  if (d.nameEn) await page.locator('#dish-name-en').fill(d.nameEn)
  if (d.price) {
    await page.getByLabel('Phần ăn sẵn').check()
    await page.locator('#dish-price').fill(d.price)
  }
  if (d.group) {
    await page.getByLabel('Món của cơm tự chọn').check()
    await page.locator('#dish-group').selectOption({ label: d.group })
    await page.locator('#dish-surcharge').fill(d.surcharge ?? '0')
  }
  if (d.drawing) await page.locator('label', { has: page.getByRole('radio', { name: d.drawing, exact: true }) }).click()
  if (d.photo) {
    await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'PUT'),
      page.getByLabel('Tải ảnh lên').setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: PNG }),
    ])
    await expect(page.getByRole('button', { name: 'Lưu', exact: true })).toBeEnabled()
  }
  await tap(page, 'Lưu')
  await expect(page.locator(`[data-dish-card="${d.name}"]`)).toBeVisible()
}

async function editDish(page: Page, name: string, change: () => Promise<void>, button = 'Lưu') {
  await page.goto('/shop/dishes')
  await page.getByRole('button', { name: `Sửa ${name}` }).click()
  await change()
  await tap(page, button)
}

async function sellAgain(page: Page, name: string) {
  await page.goto('/shop/dishes')
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'POST'),
    page.getByRole('button', { name: `${vi.shopSetup.sellAgain} ${name}` }).click(),
  ])
  await page.waitForLoadState('networkidle')
}

/** Sets one day's menu on the Days screen: ready meals, build-your-own dishes and its own cutoff. */
async function setDay(page: Page, date: string, fixed: string[], components: string[], cutoff = '') {
  const s = vi.shopSetup
  await page.goto('/shop/days')
  await page.locator(`[data-day-card="${date}"]`).getByRole('button').first().click()
  await expect(page.locator('#day-cutoff')).toBeVisible()
  for (const name of fixed) await page.locator(`[data-day-dish="${name}"]`).getByLabel(s.fixed).check()
  for (const name of components) await page.locator(`[data-day-dish="${name}"]`).getByLabel(s.component).check()
  await page.locator('#day-cutoff').fill(cutoff)
  await tap(page, 'Lưu')
  await expect(page.getByRole('status')).toContainText('Đã lưu')
}

/** A customer whose profile is complete with the building `building` (pending until approved). */
async function customer(browser: Browser, tag: string, building: string, clock: [number, number, number]) {
  const context = await browser.newContext()
  await vietnamClock(context, ...clock)
  const page = await context.newPage()
  const a = fresh(tag)
  await confirmedOnProfile(page, a)
  await page.locator('#field-name:visible').fill(`Khách ${tag}`)
  await proposeBuilding(page, building)
  await saveProfile(page)
  return { page, context, ...a }
}

const weekDay = (page: Page, date: string) => page.locator(`[data-week-day="${date}"]:visible`)
/** The ready meals of the day menu shown, once the page has rendered (its heading is there). */
async function meals(page: Page) {
  await expect(page.locator('main h1:visible')).toBeVisible()
  return page.locator('[data-day-meal]:visible').evaluateAll((els) => els.map((e) => e.getAttribute('data-day-meal')))
}
const price = (page: Page) => page.locator('[data-plate-price]:visible')
const pick = (page: Page, name: string) => page.locator('main').getByRole('button', { name: new RegExp(`^${name}`) })
const group = (page: Page, name: string) => page.locator(`[data-plate-group="${name}"]:visible`)

test('setup: the groups the customer tests use', async ({ page }) => {
  await asShop(page)
  // The base price too, so the file also runs on its own (the rules screen requires it).
  await addGroups(
    page,
    [
      ['TĐ Mặn', '1', '2', '1', '10.000'],
      ['TĐ Rau', '0', '1', '1', '0'],
      ['TĐ Canh', '0', '1', '1', '0'],
    ],
    '35.000',
  )
})

test('AC18 AC29 AC58 AC252 Q19 D14 R1 UI-1 UI-2 U1 the "Done when" of M2: the shop sets up, the customer sees the week, a day, a plate and English', async ({
  page,
  context,
  browser,
}) => {
  // The shop's part, at 08:00 of a week of its own.
  const today = await vietnamClock(context, 8, 0, 300)
  await asShop(page)
  await page.goto('/shop/rules')
  await page.locator('#rules-base-price').fill('35.000')
  // Save is dimmed when the base price is already 35.000 (BR-31b).
  if (await page.getByRole('button', { name: 'Lưu', exact: true }).isEnabled()) {
    await tap(page, 'Lưu')
    await expect(page.getByRole('status')).toContainText('Đã lưu')
  }
  // Six dishes: a photo, a drawing, neither; three build-your-own ones, one of them also a ready meal.
  await addDish(page, { name: 'TĐ Cơm gà', price: '40.000', photo: true })
  await addDish(page, { name: 'TĐ Bún bò', price: '45.000', drawing: 'Bún bò', nameEn: 'TD Hue beef noodles' })
  await addDish(page, { name: 'TĐ Ấp chả', price: '30.000', group: 'TĐ Mặn' })
  await addDish(page, { name: 'TĐ Trứng', group: 'TĐ Mặn', surcharge: '5.000' })
  await addDish(page, { name: 'TĐ Rau muống', group: 'TĐ Rau' })
  await addDish(page, { name: 'TĐ Canh bí', group: 'TĐ Canh' })
  // The default cutoff and the bank.
  await page.goto('/shop/settings')
  await page.locator('#settings-cutoff').fill('11:00')
  await page.locator('#settings-bank').fill('vietcombank')
  await page.getByRole('option', { name: /^Vietcombank/ }).click()
  await page.locator('#settings-account').fill('0123456789')
  await page.locator('#settings-holder').fill('Quán Cơm Lá')
  await tap(page, 'Lưu')
  await expect(page.getByRole('status')).toContainText('Đã lưu')
  // Two days with a menu, one with a cutoff of its own.
  const later = addDays(today, 2)
  await setDay(page, today, ['TĐ Cơm gà', 'TĐ Bún bò', 'TĐ Ấp chả'], ['TĐ Ấp chả', 'TĐ Trứng', 'TĐ Rau muống', 'TĐ Canh bí'])
  await setDay(page, later, ['TĐ Bún bò'], [], '10:30')
  // Account A proposes a building; the shop approves it with a delivery time.
  const a = await customer(browser, 'td-a', 'Tòa TĐ', [8, 0, 300])
  await page.goto('/shop/buildings')
  const card = page.locator('[data-building="Tòa TĐ"]:visible').locator('..')
  await card.getByLabel(vi.buildings.deliveryTime).fill('11:45')
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'POST'),
    card.getByRole('button', { name: vi.buildings.approve }).click(),
  ])
  await page.waitForLoadState('networkidle')
  await expect(page.locator('[data-building="Tòa TĐ"]:visible').locator('..').getByText(vi.buildings.timeIs('11:45'))).toBeVisible()

  // The customer's part: the week, in Vietnamese by default (AC18).
  const c = a.page
  await c.goto('/')
  await expect(c.locator('html')).toHaveAttribute('lang', 'vi')
  await expect(c.getByRole('heading', { level: 1 })).toHaveText(vi.real.hello('Khách td-a'))
  // From PR M3-1 ordering is on: no "comes in a later version" line (CN-87, AC277).
  await expect(c.getByText(vi.real.laterVersion)).toHaveCount(0)
  // The header menu: "This week", "Cart" (PR M3-1, AC289), "Profile", then "Sign out".
  await c.getByText(vi.real.accountMenu, { exact: true }).click()
  const menu = c.locator('details[open]')
  await expect(menu.getByRole('link', { name: vi.real.navWeek })).toHaveAttribute('href', '/')
  await expect(menu.getByRole('link', { name: vi.real.navCart })).toHaveAttribute('href', '/cart')
  await expect(menu.getByRole('link', { name: vi.real.navProfile })).toHaveAttribute('href', '/profile')
  await expect(menu.getByRole('button', { name: vi.real.signOut })).toBeVisible()
  await c.getByText(vi.real.accountMenu, { exact: true }).click()
  await expect(weekDay(c, today)).toContainText(vi.week.open('11:00'))
  await expect(weekDay(c, later)).toContainText(vi.week.open('10:30'))
  for (const d of [1, 3, 4, 5, 6]) await expect(weekDay(c, addDays(today, d))).toContainText(vi.week.noMenu)
  // A day: the photo, the drawing and the plain rice bowl (AC58, UI-1), A–Z, with "Add" from PR M3-1.
  await weekDay(c, today).click()
  await expect(c).toHaveURL(new RegExp(`/day\\?d=${today}$`))
  expect(await meals(c)).toEqual(['TĐ Ấp chả', 'TĐ Bún bò', 'TĐ Cơm gà'])
  await expect(c.locator('[data-day-meal="TĐ Cơm gà"] img[data-photo]')).toBeVisible()
  await expect(c.locator('[data-day-meal="TĐ Bún bò"] svg[data-dish="d-bunbo"]')).toBeVisible()
  await expect(c.locator('[data-day-meal="TĐ Ấp chả"] svg[data-dish=""]')).toBeVisible()
  await expect(c.getByRole('button', { name: vi.day.add, exact: true })).toHaveCount(3)
  // A plate whose price changes with each pick (BR-8, UI-2).
  await c.getByRole('link', { name: vi.day.buildCta }).click()
  await expect(c).toHaveURL(new RegExp(`/plate\\?d=${today}$`))
  await expect(price(c)).toHaveText('35.000 ₫')
  await pick(c, 'TĐ Ấp chả').click()
  await expect(price(c)).toHaveText('35.000 ₫')
  await pick(c, 'TĐ Trứng').click()
  // 35,000 + Trứng's 5,000 + one dish past "included 1", 10,000.
  await expect(price(c)).toHaveText('50.000 ₫')
  await pick(c, 'TĐ Ấp chả').click()
  await expect(price(c)).toHaveText('40.000 ₫')
  await expect(c.getByRole('button', { name: vi.plate.add })).toBeVisible()
  // English with the VI/EN switch: the app's text changes, a dish with an English name shows it, one
  // without keeps its name, and the choice is remembered after a reload (AC18, AC29).
  await c.goto(`/day?d=${today}`)
  await expect(c.getByRole('heading', { name: vi.day.fixedTitle })).toBeVisible()
  await Promise.all([c.waitForResponse((r) => r.request().method() === 'POST'), c.getByRole('button', { name: 'en', exact: true }).click()])
  await expect(c.getByRole('heading', { name: en.day.fixedTitle })).toBeVisible()
  await c.reload()
  await expect(c.getByRole('heading', { name: en.day.fixedTitle })).toBeVisible()
  // "Đ" sorts as "D" with a mark, so A–Z by the name shown: Ấp, Cơm, Hue.
  expect(await meals(c)).toEqual(['TĐ Ấp chả', 'TĐ Cơm gà', 'TD Hue beef noodles'])
  await c.goto('/')
  await expect(c.getByRole('heading', { level: 1 })).toHaveText(en.real.hello('Khách td-a'))
  await expect(c.getByText(en.real.laterVersion)).toHaveCount(0)
  await a.context.close()
})

test("AC196 AC222 AC234 AC238 AC239 H2 J1 J13 J17 J18 the customers' part: dishes changed on the Dishes screen", async ({
  page,
  context,
}) => {
  const today = await vietnamClock(context, 8, 0, 320)
  const thu = addDays(today, 1)
  await asShop(page)
  await addDish(page, { name: 'TĐ Sườn ram', price: '45.000', group: 'TĐ Mặn' })
  await addDish(page, { name: 'TĐ Trứng chiên', price: '30.000', group: 'TĐ Mặn' })
  await addDish(page, { name: 'TĐ Bún bò Huế', price: '45.000' })
  await setDay(page, thu, ['TĐ Sườn ram', 'TĐ Bún bò Huế'], ['TĐ Sườn ram', 'TĐ Trứng chiên'])
  await setDay(page, today, ['TĐ Bún bò Huế'], [])
  // The customer (the seeded one) on the same clock.
  const c = await context.browser()!.newContext()
  await vietnamClock(c, 8, 0, 320)
  const cp = await c.newPage()
  expect((await cp.request.get('/test/sign-in?account=customer')).status()).toBe(200)
  const showDay = async () => {
    await cp.goto(`/day?d=${thu}`)
    await expect(cp.locator('h1')).toBeVisible()
  }
  const plate = async () => {
    await cp.goto(`/plate?d=${thu}`)
    await expect(price(cp)).toBeVisible()
  }
  await showDay()
  expect(await meals(cp)).toEqual(['TĐ Bún bò Huế', 'TĐ Sườn ram'])

  // "Stop selling" on Bún bò: customers do not see it on any day; today has only it, so "no menu yet" (AC196, AC238).
  await editDish(page, 'TĐ Bún bò Huế', async () => {}, vi.shopSetup.stopSelling)
  await showDay()
  expect(await meals(cp)).toEqual(['TĐ Sườn ram'])
  await cp.goto('/')
  await expect(weekDay(cp, today)).toContainText(vi.week.noMenu)
  // "Stop selling" on Sườn ram, on the menu in both kinds: nothing of it shows (AC239).
  await editDish(page, 'TĐ Sườn ram', async () => {}, vi.shopSetup.stopSelling)
  await showDay()
  await expect(cp.locator('[data-day-meal]')).toHaveCount(0)
  await plate()
  await expect(pick(cp, 'TĐ Sườn ram')).toHaveCount(0)
  // "Sell again": both back, Sườn ram in both kinds (AC196, AC222, AC239).
  await sellAgain(page, 'TĐ Sườn ram')
  await sellAgain(page, 'TĐ Bún bò Huế')
  await showDay()
  expect(await meals(cp)).toEqual(['TĐ Bún bò Huế', 'TĐ Sườn ram'])
  await plate()
  await expect(group(cp, 'TĐ Mặn').getByRole('button', { name: /^TĐ Sườn ram/ })).toBeVisible()
  await cp.goto('/')
  await expect(weekDay(cp, today)).toContainText(vi.week.open('11:00'))

  // Sườn ram no longer a ready meal; Trứng chiên moved to "TĐ Rau" (AC222).
  await editDish(page, 'TĐ Sườn ram', async () => {
    await page.getByLabel('Phần ăn sẵn').uncheck()
  })
  await editDish(page, 'TĐ Trứng chiên', async () => {
    await page.locator('#dish-group').selectOption({ label: 'TĐ Rau' })
  })
  await showDay()
  expect(await meals(cp)).toEqual(['TĐ Bún bò Huế'])
  await plate()
  await expect(group(cp, 'TĐ Mặn').getByRole('button', { name: /^TĐ Sườn ram/ })).toBeVisible()
  await expect(group(cp, 'TĐ Rau').getByRole('button', { name: /^TĐ Trứng chiên/ })).toBeVisible()
  await expect(group(cp, 'TĐ Mặn').getByRole('button', { name: /^TĐ Trứng chiên/ })).toHaveCount(0)
  // Trứng chiên no longer a build-your-own dish (it stays a ready meal, not on Thursday's menu as one): gone from the plate builder (AC234).
  await editDish(page, 'TĐ Trứng chiên', async () => {
    await page.getByLabel('Món của cơm tự chọn').uncheck()
  })
  await plate()
  await expect(pick(cp, 'TĐ Trứng chiên')).toHaveCount(0)
  await showDay()
  expect(await meals(cp)).toEqual(['TĐ Bún bò Huế'])
  await c.close()
})

test('AC253 AC254 AC256 AC257 AC258 U2 U3 U5 U6 U7 the parts of a day, A–Z, a group with no dish, the groups on the card, past the cutoff', async ({
  page,
  context,
}) => {
  const today = await vietnamClock(context, 8, 0, 340)
  const tue = addDays(today, 1)
  const wed = addDays(today, 2)
  await asShop(page)
  await addDish(page, { name: 'TĐ Phở gà', price: '40.000', nameEn: 'Chicken pho' })
  await addDish(page, { name: 'TĐ Bánh mì', price: '25.000' })
  await addDish(page, { name: 'TĐ Cá kho tộ', group: 'TĐ Mặn' })
  await setDay(page, tue, ['TĐ Phở gà', 'TĐ Bánh mì'], [])
  await setDay(page, wed, [], ['TĐ Rau muống', 'TĐ Trứng', 'TĐ Cá kho tộ'])
  await setDay(page, today, [], ['TĐ Rau muống'])
  const c = await context.browser()!.newContext()
  await vietnamClock(c, 8, 0, 340)
  const cp = await c.newPage()
  expect((await cp.request.get('/test/sign-in?account=customer')).status()).toBe(200)

  // Tuesday: ready meals only, A–Z by the name shown in each language (AC253).
  await cp.goto(`/day?d=${tue}`)
  expect(await meals(cp)).toEqual(['TĐ Bánh mì', 'TĐ Phở gà'])
  await expect(cp.locator('[data-build-card]')).toHaveCount(0)
  await setLang(c, 'en')
  await cp.goto(`/day?d=${tue}`)
  expect(await meals(cp)).toEqual(['Chicken pho', 'TĐ Bánh mì'])
  await setLang(c, 'vi')
  // Wednesday: build-your-own dishes only, A–Z on the card and in each group, the groups named on the card (AC253, AC256, AC257).
  await cp.goto(`/day?d=${wed}`)
  await expect(cp.getByRole('heading', { name: vi.day.fixedTitle })).toHaveCount(0)
  const buildCard = cp.locator('[data-build-card]:visible')
  await expect(buildCard).toContainText('TĐ Cá kho tộ, TĐ Rau muống, TĐ Trứng')
  await expect(buildCard).toContainText(/bạn chọn .*TĐ Mặn, TĐ Rau, TĐ Canh/)
  await cp.goto(`/plate?d=${wed}`)
  await expect(group(cp, 'TĐ Mặn').getByRole('button').first()).toBeVisible()
  const man = await group(cp, 'TĐ Mặn')
    .getByRole('button')
    .evaluateAll((els) => els.map((e) => e.querySelector('span')?.textContent))
  expect(man).toEqual(['TĐ Cá kho tộ', 'TĐ Trứng'])
  // Tuesday has no build-your-own dish: its plate builder goes to the day menu (B79).
  await cp.goto(`/plate?d=${tue}`)
  await expect(cp).toHaveURL(new RegExp(`/day\\?d=${tue}$`))
  // Today: "TĐ Mặn" has no dish; the plate is not valid (AC254).
  await cp.goto(`/plate?d=${today}`)
  await expect(group(cp, 'TĐ Mặn')).toContainText(vi.plate.noneToday)
  await pick(cp, 'TĐ Rau muống').click()
  await expect(cp.getByText(vi.plate.tooFew('TĐ Mặn', 1), { exact: false })).toBeVisible()
  // At 11:30, past today's 11:00: the notice, every dish disabled, the base price (AC258).
  await vietnamClock(c, 11, 30, 340)
  await cp.goto(`/plate?d=${today}`)
  await expect(cp.getByText(vi.day.notOpen)).toBeVisible()
  await expect(pick(cp, 'TĐ Rau muống')).toBeDisabled()
  await expect(price(cp)).toHaveText('35.000 ₫')
  await c.close()
})

test('AC252 U1 a shop account on a page open to everyone has no customer links in its header menu', async ({ page }) => {
  await asShop(page)
  for (const url of ['/forgot-password', '/auth/expired?type=signup']) {
    await page.goto(url)
    await page.locator('summary:visible', { hasText: vi.real.accountMenu }).click()
    await expect(page.locator('details[open]:visible').getByRole('button', { name: vi.real.signOut })).toBeVisible()
    await expect(page.getByRole('link', { name: vi.real.navWeek })).toHaveCount(0)
    await expect(page.getByRole('link', { name: vi.real.navProfile })).toHaveCount(0)
  }
})

// The layout test (AC19, BR-31, E5) for the day menu and the plate builder, on a day that has both
// kinds of dish (the week of the "Done when" test), which e2e/layout.spec.ts cannot count on.
for (const lang of ['vi', 'en'] as const)
  for (const width of [375, 1280])
    test(`E5 /day and /plate have no horizontal scroll in ${lang} at ${width} px`, async ({ page, context }) => {
      await page.setViewportSize({ width, height: 900 })
      const today = await vietnamClock(context, 8, 0, 300)
      // Signing in copies the account's language to the browser, so the language is set after it.
      expect((await page.request.get('/test/sign-in?account=customer')).status()).toBe(200)
      await setLang(context, lang)
      for (const url of [`/day?d=${today}`, `/plate?d=${today}`]) {
        await page.goto(url)
        await expect(page).toHaveURL(new RegExp(`${url.replace('?', '\\?')}$`))
        await expect(page.locator('main h1:visible')).toBeVisible()
        await expect(page.locator('html')).toHaveAttribute('lang', lang)
        // A real menu, not a "not open" page: ready meals and the build-your-own card, or the groups.
        if (url.startsWith('/day')) {
          await expect(page.locator('[data-day-meal]:visible').first()).toBeVisible()
          await expect(page.locator('[data-build-card]:visible')).toBeVisible()
        } else await expect(page.locator('[data-plate-group]:visible').first()).toBeVisible()
        await page.waitForLoadState('networkidle')
        const { scrollWidth, clientWidth } = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }))
        expect(scrollWidth, `${url} is ${scrollWidth - clientWidth} px too wide`).toBeLessThanOrEqual(clientWidth)
      }
    })

test('AC259 U8 a customer with a phone number and no name is greeted by the number above the week', async ({ page }) => {
  const a = fresh('td-hoa')
  await confirmedOnProfile(page, a)
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    vi.real.hello(`${a.phone.slice(0, 4)} ${a.phone.slice(4, 7)} ${a.phone.slice(7)}`),
  )
  await expect(page.getByText(vi.real.laterVersion)).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 2, name: vi.week.title })).toBeVisible()
})
