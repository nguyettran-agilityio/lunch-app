// The shop's Buildings screen, S-S5 (PR M2-3, CN-84, B76), on the e2e server in the test sign-in
// mode, in Vietnamese, with the server in UTC (playwright.config.ts). Approved buildings show in
// every customer's list and a merge reaches every pending building of a name, so this file runs in
// its own project after the others (B76), its tests one after the other, with building names of its
// own ("Tòa E2E …"). Test names give AC ids and scenario ids only (X7).
import { expect, test, type Browser, type Page } from '@playwright/test'
import { messages } from '@/domain/i18n'
import { confirmedOnProfile, fieldError, fresh, proposeBuilding, saveProfile, setClock } from './helpers'

test.describe.configure({ mode: 'serial' })

const b = messages.vi.buildings
const f = messages.vi.shopSetup.field
const HOUR = 3600 * 1000

async function asShop(page: Page) {
  expect((await page.request.get('/test/sign-in?account=shop')).status()).toBe(200)
}

/** Taps a button that runs a Server Action and waits for its answer. */
async function tap(page: Page, button: ReturnType<Page['getByRole']>) {
  await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST'), button.click()])
  await page.waitForLoadState('networkidle')
}

/** A section of the page by its heading; "Chờ duyệt (3)" carries the number of pending buildings. */
const section = (page: Page, heading: string) => page.getByRole('heading', { name: new RegExp(`^${heading}( \\(\\d+\\))?$`) }).locator('..')
const addForm = (page: Page) => section(page, b.add)
const cards = (page: Page, name: string) => page.locator(`[data-building="${name}"]:visible`).locator('..')
/** The pending card proposed by the customer named "Khách <tag>". */
const by = (page: Page, tag: string) =>
  page
    .locator('[data-building]:visible')
    .filter({ hasText: b.proposedBy(`Khách ${tag}`) })
    .locator('..')

async function addBuilding(page: Page, name: string, address: string, time: string) {
  const form = addForm(page)
  await form.getByLabel(b.addName).fill(name)
  await form.getByLabel(b.addAddress).fill(address)
  await form.getByLabel(b.deliveryTime).fill(time)
  await tap(page, page.getByRole('button', { name: b.addSave }))
}

/** A new customer, confirmed, on the profile with a name typed and `building` proposed. */
async function proposer(browser: Browser, tag: string, building: string, save: boolean, address = '') {
  const page = await (await browser.newContext()).newPage()
  const a = fresh(tag)
  await confirmedOnProfile(page, a)
  await page.locator('#field-name:visible').fill(`Khách ${tag}`)
  await proposeBuilding(page, building, address)
  if (save) await saveProfile(page)
  return { page, ...a }
}

test('AC81 AC240 Q5 L1 the shop adds a building with no address; an empty name is refused', async ({ page }) => {
  await asShop(page)
  await page.goto('/shop/buildings')
  await addBuilding(page, 'Tòa E2E Một', '', '1145')
  const card = cards(page, 'Tòa E2E Một')
  await expect(section(page, b.approved).locator('[data-building="Tòa E2E Một"]')).toBeVisible()
  await expect(card.getByText(b.noAddress)).toBeVisible()
  await addForm(page).getByLabel(b.deliveryTime).fill('1200')
  await page.getByRole('button', { name: b.addSave }).click()
  await expect(addForm(page).locator('#building-new-name-error')).toHaveText(f.required)
})

test('AC241 L2 the name of an approved or pending building is refused', async ({ page, browser }) => {
  const minh = await proposer(browser, 'bd-mno', 'Tòa E2E MNO', true)
  await asShop(page)
  await page.goto('/shop/buildings')
  await addBuilding(page, ' tòa e2e một ', '1 Phố Huế', '1200')
  await expect(addForm(page).locator('#building-new-name-error')).toHaveText(f.buildingExists)
  await addBuilding(page, 'TÒA E2E MNO', '5 Lý Thường Kiệt', '1200')
  await expect(addForm(page).locator('#building-new-name-error')).toHaveText(f.buildingExists)
  await expect(page.locator('[data-building="Tòa E2E Một"]:visible')).toHaveCount(1)
  await minh.page.context().close()
})

test('AC242 L3 a customer proposing the name of an approved building gets it selected', async ({ page, browser }) => {
  const lan = await proposer(browser, 'bd-abc', ' tòa e2e một ', false, '34 Hai Bà Trưng')
  await expect(lan.page.locator('#field-buildingId:visible option:checked')).toHaveText(/^Tòa E2E Một · 11:45$/)
  await lan.page.context().close()
  // No new building, and the approved one keeps its (empty) address.
  await asShop(page)
  await page.goto('/shop/buildings')
  await expect(page.locator('[data-building]:visible', { hasText: /e2e một/i })).toHaveCount(1)
  await expect(cards(page, 'Tòa E2E Một').getByText(b.noAddress)).toBeVisible()
})

test('AC244 AC249 L5 L10 approving: the address of the card, "1145" typed as 11:45; a wrong or empty time is refused', async ({
  page,
  browser,
}) => {
  const minh = await proposer(browser, 'bd-hai', 'Tòa E2E Hai', true)
  await asShop(page)
  await page.goto('/shop/buildings')
  const card = cards(page, 'Tòa E2E Hai')
  await expect(card.getByText(b.proposedBy('Khách bd-hai'))).toBeVisible()
  const time = card.getByLabel(b.deliveryTime)
  await expect(time).toHaveValue('')
  await card.getByRole('button', { name: b.approve }).click()
  await expect(card.getByText(f.required)).toBeVisible()
  await time.fill('25:00')
  await card.getByRole('button', { name: b.approve }).click()
  await expect(card.getByText(f.badDeliveryTime)).toBeVisible()
  await time.fill('1145')
  await expect(time).toHaveValue('11:45')
  await card.getByLabel(b.addAddress).fill('5 Lý Thường Kiệt')
  await tap(page, card.getByRole('button', { name: b.approve }))
  const approved = section(page, b.approved).locator('[data-building="Tòa E2E Hai"]').locator('..')
  await expect(approved.getByText('5 Lý Thường Kiệt')).toBeVisible()
  await expect(approved.getByText(b.timeIs('11:45'))).toBeVisible()
  // The customer's list has it without "(waiting for the shop)" (Done when of M2).
  await minh.page.goto('/profile')
  await expect(minh.page.locator('#field-buildingId:visible option:checked')).toHaveText(/^Tòa E2E Hai/)
  await expect(minh.page.locator('#field-buildingId:visible option:checked')).not.toHaveText(/chờ|waiting/)
  await minh.page.context().close()
})

test("AC249 L10 a pending card takes the customer's newest address when the page loads again, until the shop types in it", async ({
  page,
  browser,
}) => {
  const minh = await proposer(browser, 'bd-bon', 'Tòa E2E Bốn', true)
  const vy = await proposer(browser, 'bd-nam', 'Tòa E2E Năm', true)
  await asShop(page)
  await page.goto('/shop/buildings')
  const minhCard = by(page, 'bd-bon')
  const vyCard = by(page, 'bd-nam')
  await expect(minhCard.getByLabel(b.addAddress)).toHaveValue('')
  await vyCard.getByLabel(b.addAddress).fill('Tầng 3')
  // Both customers propose their name again with an address (CN-79).
  await minh.page.goto('/profile')
  await proposeBuilding(minh.page, 'Tòa E2E Bốn', '5 Lý Thường Kiệt')
  await vy.page.goto('/profile')
  await proposeBuilding(vy.page, 'Tòa E2E Năm', '7 Hàng Bài')
  // Any write of the shop loads the page again.
  await addBuilding(page, 'Tòa E2E Sáu', '', '1300')
  await expect(minhCard.getByLabel(b.addAddress)).toHaveValue('5 Lý Thường Kiệt')
  await expect(vyCard.getByLabel(b.addAddress)).toHaveValue('Tầng 3')
  for (const c of [minh, vy]) await c.page.context().close()
})

test('AC243 AC246 AC251 L4 L7 L12 approving merges the pending buildings of the same name; a card merged meanwhile is gone', async ({
  page,
  browser,
}) => {
  const lan = await proposer(browser, 'bd-ba1', 'Tòa E2E Ba', true)
  const minh = await proposer(browser, 'bd-ba2', 'tòa e2e ba', true)
  const vy = await proposer(browser, 'bd-ba3', ' Tòa E2E Ba ', false)
  // Minh's profile is open with his pending Tòa ABC before the approval (AC251).
  await minh.page.goto('/profile')
  await expect(minh.page.locator('#field-name:visible')).toHaveValue('Khách bd-ba2')
  await asShop(page)
  await page.goto('/shop/buildings')
  const pending = section(page, b.pending)
  await expect(pending.locator('[data-building]', { hasText: /e2e ba/i })).toHaveCount(3)
  // Only Vy, who left without Save, has the note (AC243).
  // Vy has no name saved yet, so she is shown by her email (B76).
  const vyCard = page
    .locator('[data-building]:visible')
    .filter({ hasText: b.proposedBy(vy.email) })
    .locator('..')
  await expect(vyCard.getByText(b.nobodyPicked)).toBeVisible()
  await expect(by(page, 'bd-ba2').getByText(b.nobodyPicked)).toHaveCount(0)
  // A second device with the page open before the approval.
  const other = await page.context().newPage()
  await other.goto('/shop/buildings')
  const lanCard = by(page, 'bd-ba1')
  await expect(lanCard.getByText(b.nobodyPicked)).toHaveCount(0)
  await lanCard.getByLabel(b.deliveryTime).fill('1130')
  await tap(page, lanCard.getByRole('button', { name: b.approve }))
  await expect(section(page, b.pending).locator('[data-building]', { hasText: /e2e ba/i })).toHaveCount(0)
  await expect(section(page, b.approved).locator('[data-building="Tòa E2E Ba"]')).toHaveCount(1)
  // Minh's default moved to the approved one (AC251).
  const minhProfile = await (await minh.page.request.get(`/test/profile?email=${encodeURIComponent(minh.email)}`)).json()
  const lanProfile = await (await lan.page.request.get(`/test/profile?email=${encodeURIComponent(lan.email)}`)).json()
  expect(minhProfile.buildingId).toBe(lanProfile.buildingId)
  // Minh, still on his profile, changes his name and saves: "Required", the new list, nothing saved (AC251, CN-86).
  await minh.page.locator('#field-name:visible').fill('Minh Trần')
  await saveProfile(minh.page)
  await expect(fieldError(minh.page, 'buildingId')).toHaveText(/Bắt buộc/)
  await expect(minh.page.locator('#field-buildingId:visible option', { hasText: /e2e ba/i })).toHaveText([/^Tòa E2E Ba · 11:30$/])
  const minhAfter = await (await minh.page.request.get(`/test/profile?email=${encodeURIComponent(minh.email)}`)).json()
  expect(minhAfter.name).toBe(minhProfile.name)
  // Then the other device approves Minh's card, merged meanwhile (AC251).
  const minhCard = by(other, 'bd-ba2')
  await minhCard.getByLabel(b.deliveryTime).fill('1200')
  await tap(other, minhCard.getByRole('button', { name: b.approve }))
  await expect(other.getByRole('alert').filter({ hasText: messages.vi.errors.buildingGone })).toBeVisible()
  await expect(by(other, 'bd-ba2')).toHaveCount(0)
  // Vy, still on the profile with her merged building, gets "Required" too.
  await saveProfile(vy.page)
  await expect(fieldError(vy.page, 'buildingId')).toHaveText(/Bắt buộc/)
  await expect(vy.page.locator('#field-buildingId:visible option', { hasText: /e2e ba/i })).toHaveText([/^Tòa E2E Ba · 11:30$/])
  for (const c of [lan, minh, vy]) await c.page.context().close()
})

test('AC247 AC248 L8 L9 a declined building is listed until the shop adds its name', async ({ page, browser }) => {
  const lan = await proposer(browser, 'bd-old', 'Tòa E2E Tạm', true)
  const seeded = await (await lan.page.request.post('/test/buildings', { data: { email: lan.email, name: 'Tòa E2E Cũ' } })).json()
  expect(seeded.id).toBeTruthy()
  await asShop(page)
  await page.goto('/shop/buildings')
  const declined = section(page, b.declined)
  await expect(declined.getByText(/^Tòa E2E Cũ/)).toBeVisible()
  await addBuilding(page, 'Tòa E2E Cũ', '', '1200')
  await expect(section(page, b.approved).locator('[data-building="Tòa E2E Cũ"]')).toBeVisible()
  await expect(section(page, b.declined).getByText('Tòa E2E Cũ', { exact: true })).toHaveCount(0)
  // Lan's declined default is not merged: the notice stays, and the approved one is in her list.
  await lan.page.goto('/profile')
  await expect(lan.page.getByText(messages.vi.profile.declined('Tòa E2E Cũ'))).toBeVisible()
  await expect(lan.page.locator('#field-buildingId:visible')).toHaveValue('')
  await expect(lan.page.locator('#field-buildingId:visible option', { hasText: 'Tòa E2E Cũ' })).toHaveCount(1)
  // The other way: a customer proposes the declined name again (CN-78) and the shop approves it.
  await lan.page.request.post('/test/buildings', { data: { email: lan.email, name: 'Tòa E2E Cũ Hai' } })
  const minh = await proposer(browser, 'bd-new', 'Tòa E2E Cũ Hai', true)
  await page.goto('/shop/buildings')
  await expect(section(page, b.declined).getByText('Tòa E2E Cũ Hai', { exact: true })).toBeVisible()
  const card = by(page, 'bd-new')
  await card.getByLabel(b.deliveryTime).fill('1200')
  await tap(page, card.getByRole('button', { name: b.approve }))
  await expect(section(page, b.approved).locator('[data-building="Tòa E2E Cũ Hai"]')).toBeVisible()
  await expect(section(page, b.declined).getByText('Tòa E2E Cũ Hai', { exact: true })).toHaveCount(0)
  // Not merged either: Lan still has the declined notice.
  await lan.page.goto('/profile')
  await expect(lan.page.getByText(messages.vi.profile.declined('Tòa E2E Cũ Hai'))).toBeVisible()
  await expect(lan.page.locator('#field-buildingId:visible')).toHaveValue('')
  await expect(lan.page.locator('#field-buildingId:visible option', { hasText: 'Tòa E2E Cũ Hai' })).toHaveCount(1)
  for (const c of [lan, minh]) await c.page.context().close()
})

test('AC245 AC250 L6 L11 a time changed past the cutoff: "Today … · from tomorrow …", sorted by the new time', async ({
  page,
  context,
}) => {
  // 23:58 in Vietnam: past today's cutoff, whatever the days tests left.
  const today = new Date(Date.now() + 7 * HOUR).toISOString().slice(0, 10)
  const target = Date.parse(`${today}T23:58:00Z`) - 7 * HOUR
  await setClock(context, Math.round((target - Date.now()) / 1000))
  await asShop(page)
  await page.goto('/shop/buildings')
  const card = cards(page, 'Tòa E2E Một')
  await card.getByLabel(b.deliveryTime).fill('2300')
  await tap(page, card.getByRole('button', { name: b.save }))
  await expect(card.getByText(b.todayThenTomorrow('11:45', '23:00'))).toBeVisible()
  const names = await section(page, b.approved)
    .locator('[data-building]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-building')))
  expect(names.at(-1)).toBe('Tòa E2E Một')
})
