// The loading frame of every page and the dimmed "Save" of an unchanged form (CN-86, BR-31a,
// BR-31b), on the e2e server in the test sign-in mode, in Vietnamese. The settings, the rules, the
// days and the buildings are shared by the whole shop: this file runs last, in its own project, its
// tests one after the other (playwright.config.ts). It makes its own dishes and building, named
// "Giao diện …". Test names give AC ids and scenario ids only (X7).
import { expect, test, type Browser, type Page } from '@playwright/test'
import { messages } from '@/domain/i18n'
import { addDays, weekday } from '@/domain/time'
import { confirmedAccount, confirmedOnProfile, fresh } from './helpers'

test.describe.configure({ mode: 'serial' })

const m = messages.vi
const s = m.shopSetup
const HOUR = 3600 * 1000

async function asShop(page: Page) {
  expect((await page.request.get('/test/sign-in?account=shop')).status()).toBe(200)
}

/** Taps a button that runs a Server Action and waits for its answer. */
async function tap(page: Page, button: ReturnType<Page['getByRole']>) {
  await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST'), button.click()])
  await page.waitForLoadState('networkidle')
}

const save = (page: Page, name = s.save) => page.getByRole('button', { name, exact: true })

/** The day `shift` days after today in Vietnam. */
const vietnamDay = (shift: number) => addDays(new Date(Date.now() + 7 * HOUR).toISOString().slice(0, 10), shift)
const dayLabel = (date: string) => s.dayLabel(m.weekdaysLong[weekday(date)], `${Number(date.slice(8, 10))}/${Number(date.slice(5, 7))}`)

/** A browser with JavaScript off: a page stays as its first part arrives, so the loading frame stays shown (AC261). */
async function frozen(browser: Browser, as: 'shop' | 'customer') {
  const context = await browser.newContext({ javaScriptEnabled: false })
  expect((await context.request.get(`/test/sign-in?account=${as}`)).status()).toBe(200)
  return context.newPage()
}

async function expectFrame(page: Page, path: string, shape: string) {
  await page.goto(path)
  // The header shows at once, with the app's name (BR-31a).
  await expect(page.locator('header:visible').getByText(m.appName, { exact: true })).toBeVisible()
  // The content is a light grey frame shaped like that screen.
  await expect(page.locator(`[data-loading="${shape}"]`)).toBeVisible()
}

test('AC261 I1 every customer page shows the header and a loading frame at once', async ({ browser }) => {
  const page = await frozen(browser, 'customer')
  const day = vietnamDay(1)
  await expectFrame(page, '/', 'week')
  await expectFrame(page, `/day?d=${day}`, 'day')
  await expectFrame(page, `/plate?d=${day}`, 'plate')
  await expectFrame(page, '/profile', 'form')
  // The pages open to visitors not signed in.
  const visitor = await (await browser.newContext({ javaScriptEnabled: false })).newPage()
  await expectFrame(visitor, '/sign-in', 'form')
  await expectFrame(visitor, '/sign-up', 'form')
  await expectFrame(visitor, '/forgot-password', 'form')
  await expectFrame(visitor, '/auth/expired', 'form')
  await expectFrame(visitor, '/auth/reset', 'form')
})

test('AC261 I1 every shop page shows the header and a loading frame at once', async ({ browser }) => {
  const page = await frozen(browser, 'shop')
  await expectFrame(page, '/shop', 'shop-home')
  await expectFrame(page, '/shop/dishes', 'cards')
  await expectFrame(page, '/shop/rules', 'form')
  await expectFrame(page, '/shop/days', 'list')
  await expectFrame(page, '/shop/settings', 'form')
  await expectFrame(page, '/shop/buildings', 'cards')
})

test('AC262 AC263 I2 I3 Settings: Save is dimmed until a field changes, again when it is back, and after saving; a refused Save can be tapped again', async ({
  page,
}) => {
  await asShop(page)
  await page.goto('/shop/settings')
  const account = page.locator('#settings-account')
  // Setup: every field filled and the account number 0123456789 saved.
  await page.locator('#settings-bank').click()
  await page.locator('#settings-bank').fill('Vietcombank')
  await page.locator('#settings-bank').press('Enter')
  await page.locator('#settings-holder').fill('NGUYEN VAN GIAO DIEN')
  await account.fill('0123456789')
  await tap(page, save(page))
  await expect(page.getByRole('status')).toContainText(s.saved)

  await page.reload()
  await expect(account).toHaveValue('0123456789')
  await expect(save(page)).toBeDisabled()
  await account.fill('0123456780')
  await expect(save(page)).toBeEnabled()
  await account.fill('0123456789')
  await expect(save(page)).toBeDisabled()
  await account.fill('0123456780')
  await tap(page, save(page))
  await expect(page.getByRole('status')).toContainText(s.saved)
  await expect(save(page)).toBeDisabled()

  // AC263: a refused Save stays tappable and shows the message again.
  await account.fill('12ab')
  await tap(page, save(page))
  await expect(page.locator('#settings-account-error')).toBeVisible()
  await expect(save(page)).toBeEnabled()
  await tap(page, save(page))
  await expect(page.locator('#settings-account-error')).toBeVisible()
  await page.reload()
  await expect(account).toHaveValue('0123456780')
})

test('AC264 I4 I7 the profile: Save is dimmed while nothing changed and after saving; a profile not complete yet can be tapped', async ({
  page,
  browser,
}) => {
  await confirmedAccount(page, fresh('save'))
  await page.goto('/profile')
  const name = page.locator('#field-name:visible')
  const button = save(page, m.profile.save)
  await expect(name).toHaveValue('Khách Thử')
  await expect(button).toBeDisabled()
  await name.fill('Khách Thử Hai')
  await expect(button).toBeEnabled()
  await name.fill('Khách Thử')
  await expect(button).toBeDisabled()
  await name.fill('Khách Thử Hai')
  await tap(page, button)
  await expect(page.getByRole('status')).toContainText(m.profile.saved)
  await expect(button).toBeDisabled()

  // I7: a profile not complete yet has nothing saved to compare with: Save shows "Required".
  const other = await (await browser.newContext()).newPage()
  await confirmedOnProfile(other, fresh('save-new'))
  const otherSave = save(other, m.profile.save)
  await expect(otherSave).toBeEnabled()
  await tap(other, otherSave)
  await expect(other.locator('#field-name-error:visible')).toBeVisible()
})

test('AC265 AC266 I5 I6 I7 the dish form, the rules, a day and a building: Save is dimmed while nothing changed', async ({ page }) => {
  await asShop(page)

  // I7: a new dish has nothing saved: Save shows the messages.
  await page.goto('/shop/dishes')
  await page.getByRole('button', { name: s.addDish }).click()
  await expect(save(page)).toBeEnabled()
  await tap(page, save(page))
  await expect(page.locator('#dish-name-error')).toBeVisible()
  await page.locator('#dish-name').fill('Giao diện Bún bò')
  await page.getByLabel(s.fixed).check()
  await page.locator('#dish-price').fill('45000')
  await tap(page, save(page))
  await expect(page.locator('[data-dish-card="Giao diện Bún bò"]')).toBeVisible()

  // AC266: the dish form.
  await page.getByRole('button', { name: `${s.edit} Giao diện Bún bò` }).click()
  const price = page.locator('#dish-price')
  await expect(save(page)).toBeDisabled()
  await price.fill('50.000')
  await expect(save(page)).toBeEnabled()
  await price.fill('45.000')
  await expect(save(page)).toBeDisabled()
  await price.fill('50.000')
  await tap(page, save(page))
  await expect(page.getByRole('status')).toContainText(s.saved)
  await expect(price).toBeHidden()

  // AC266: the rules.
  await page.goto('/shop/rules')
  const base = page.locator('#rules-base-price')
  const saved = await base.inputValue()
  await expect(save(page)).toBeDisabled()
  await base.fill('40.000')
  await expect(save(page)).toBeEnabled()
  await base.fill(saved)
  await expect(save(page)).toBeDisabled()
  await base.fill('40.000')
  await tap(page, save(page))
  await expect(page.getByRole('status')).toContainText(s.saved)
  await expect(save(page)).toBeDisabled()
  await base.fill(saved)
  await tap(page, save(page))

  // AC265: a day, three days ahead (open, before its cutoff).
  const date = vietnamDay(3)
  await page.goto('/shop/days')
  await page
    .locator(`[data-day-card="${date}"]`)
    .getByRole('button', { name: s.openDay(dayLabel(date)) })
    .click()
  const tick = page.locator('[data-day-dish="Giao diện Bún bò"]').getByLabel(s.fixed)
  await expect(save(page)).toBeDisabled()
  await tick.check()
  await expect(save(page)).toBeEnabled()
  await tick.uncheck()
  await expect(save(page)).toBeDisabled()
  await tick.check()
  await tap(page, save(page))
  await expect(page.getByRole('status')).toContainText(s.saved)
  await expect(save(page)).toBeDisabled()

  // AC266: an approved building's delivery time.
  const b = m.buildings
  await page.goto('/shop/buildings')
  const add = page.getByRole('heading', { name: b.add }).locator('..')
  await add.getByLabel(b.addName).fill('Tòa Giao diện')
  await add.getByLabel(b.deliveryTime).fill('11:30')
  await tap(page, page.getByRole('button', { name: b.addSave }))
  const card = page.locator('[data-building="Tòa Giao diện"]:visible').locator('..')
  const time = card.getByLabel(b.deliveryTime)
  const saveTime = card.getByRole('button', { name: b.save })
  await expect(time).toHaveValue('')
  await expect(saveTime).toBeDisabled()
  await time.fill('12:00')
  await expect(saveTime).toBeEnabled()
  await time.fill('')
  await expect(saveTime).toBeDisabled()
  await time.fill('12:00')
  await tap(page, saveTime)
  await expect(card.locator('[data-time]')).toContainText('12:00')
  await expect(saveTime).toBeDisabled()
})
