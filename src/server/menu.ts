// The customer's week, day menu and plate builder on real data, S-C3 – S-C5 (PR M2-4, CN-83, CN-85,
// B79), with the database and the storage passed in, so the tests run them on PGlite. No write: "Add"
// and the cart come in M3.
import 'server-only'
import { asc } from 'drizzle-orm'
import { customerDays, defaultCutoffOf, shopWeek } from '@/domain/days'
import type { Clock, Lang, State } from '@/domain/types'
import type { AnyDb } from '@/server/db/client'
import { dishGroups } from '@/server/db/schema'
import { loadBasePrice, loadDays, loadDishes, loadSettings, toGroup } from '@/server/load'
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
  const { db, ctx } = deps
  const week = shopWeek(ctx.clock.today)
  const [groups, dishes, basePrice, settings, rows] = await Promise.all([
    db.select().from(dishGroups).orderBy(asc(dishGroups.position)),
    loadDishes(db),
    loadBasePrice(db),
    loadSettings(db),
    loadDays(db, week),
  ])
  const defaultCutoff = defaultCutoffOf(settings.defaultCutoff)
  const days = customerDays(rows, dishes, defaultCutoff)
  const onMenu = new Set(days.flatMap((d) => (d.menu ? [...d.menu.fixed, ...d.menu.components] : [])))
  const shown = dishes.filter((d) => onMenu.has(d.id))
  const paths = shown.map((d) => d.photoPath).filter((p): p is string => !!p)
  const urls = paths.length > 0 ? await deps.storage.readUrls(paths, PHOTO_URL_SECONDS) : new Map<string, string>()
  const photos: Record<string, string> = {}
  for (const d of shown) {
    const url = d.photoPath ? urls.get(d.photoPath) : undefined
    if (url) photos[d.id] = url
  }
  const state: State = {
    lang: ctx.lang,
    clock: ctx.clock,
    me: ctx.me,
    settings: { defaultCutoff, bank: { name: '', account: '', holder: '' }, basePrice: basePrice ?? 0 },
    groups: groups.map(toGroup),
    dishes,
    days,
    buildings: [],
    customers: [],
    orders: [],
    carts: {},
    refundReminderSeen: null,
  }
  return { state, photos }
}
