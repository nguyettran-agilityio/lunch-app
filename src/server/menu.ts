// The customer's week, day menu and plate builder on real data, S-C3 – S-C5 (PR M2-4, CN-83, CN-85,
// B79), with the database and the storage passed in, so the tests run them on PGlite. PR M3-1 adds
// the customer's carts and buildings (CN-87); the cart's writes are in `server/cart.ts`.
import 'server-only'
import { asc, eq } from 'drizzle-orm'
import { customerDays, defaultCutoffOf, shopWeek } from '@/domain/days'
import type { Clock, Lang, State } from '@/domain/types'
import type { AnyDb } from '@/server/db/client'
import { dishGroups, profiles } from '@/server/db/schema'
import { loadBasePrice, loadBuildings, loadCarts, loadDays, loadDishes, loadSettings, toGroup } from '@/server/load'
import { PHOTO_URL_SECONDS } from '@/server/shop'
import type { StorageProvider } from '@/server/storage/provider'

export type MenuDeps = { db: AnyDb; storage: StorageProvider; ctx: { me: string; lang: Lang; clock: Clock } }

/**
 * The State slice of the customer screens: the groups in their order, the dishes, the base price
 * (0 while never saved: there is then no group, so no build-your-own dish, CN-85, AC255), the
 * default cutoff and today and the next 6 days as customers see them; and the signed address,
 * valid 1 hour, of the photo of each dish on those menus, by dish id (B71).
 */
export async function customerWeek(deps: MenuDeps): Promise<{ state: State; photos: Record<string, string> }> {
  const state = await customerState(deps.db, deps.ctx)
  // The photos of the dishes on the week's menus and of the dishes in the carts (BR-6a, PR M3-1).
  const onMenu = new Set(state.days.flatMap((d) => (d.menu ? [...d.menu.fixed, ...d.menu.components] : [])))
  for (const l of Object.values(state.carts).flat()) for (const id of l.kind === 'fixed' ? [l.dishId] : l.picks) onMenu.add(id)
  const shown = state.dishes.filter((d) => onMenu.has(d.id))
  const paths = shown.map((d) => d.photoPath).filter((p): p is string => !!p)
  const urls = paths.length > 0 ? await deps.storage.readUrls(paths, PHOTO_URL_SECONDS) : new Map<string, string>()
  const photos: Record<string, string> = {}
  for (const d of shown) {
    const url = d.photoPath ? urls.get(d.photoPath) : undefined
    if (url) photos[d.id] = url
  }
  return { state, photos }
}

/**
 * What the customer's rules work on (PR M2-4, PR M3-1): the menus as customers see them, the
 * customer's carts of the 7 days (a line of a day that has passed is not loaded, CN-87, AC279), the
 * buildings the customer may pick and the customer's default building (BR-12, BR-16).
 */
export async function customerState(db: AnyDb, ctx: MenuDeps['ctx']): Promise<State> {
  const week = shopWeek(ctx.clock.today)
  const [groups, dishes, basePrice, settings, rows, carts, buildings, [me]] = await Promise.all([
    db.select().from(dishGroups).orderBy(asc(dishGroups.position)),
    loadDishes(db),
    loadBasePrice(db),
    loadSettings(db),
    loadDays(db, week),
    loadCarts(db, ctx.me),
    loadBuildings(db, ctx.me),
    db
      .select({ name: profiles.name, phone: profiles.phone, buildingId: profiles.buildingId })
      .from(profiles)
      .where(eq(profiles.id, ctx.me)),
  ])
  const defaultCutoff = defaultCutoffOf(settings.defaultCutoff)
  return {
    lang: ctx.lang,
    clock: ctx.clock,
    me: ctx.me,
    settings: { defaultCutoff, bank: { name: '', account: '', holder: '' }, basePrice: basePrice ?? 0 },
    groups: groups.map(toGroup),
    dishes,
    days: customerDays(rows, dishes, defaultCutoff),
    buildings,
    customers: me ? [{ id: ctx.me, name: me.name ?? '', phone: me.phone ?? '', buildingId: me.buildingId ?? '' }] : [],
    orders: [],
    carts: Object.fromEntries(Object.entries(carts).filter(([date]) => week.includes(date))),
    refundReminderSeen: null,
  }
}
