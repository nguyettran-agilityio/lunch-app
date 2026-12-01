'use client'

// The customer's week, day menu, plate builder and cart on real data, S-C3 – S-C6 (PR M2-4, PR M3-1,
// CN-85, CN-87, B79, B83): the prototype's screens on a small real provider (plan.md section 1.2,
// B2), as the Buildings screen does (B77): the State slice of `server/menu.ts`, each photo's signed
// address, and the cart's Server Actions. The other actions come with their milestones.
import { useRouter } from 'next/navigation'
import { useMemo, useState, type ReactNode } from 'react'
import { messages, money } from '@/domain/i18n'
import { findBuilding } from '@/domain/logic'
import type { State } from '@/domain/types'
import { addToCartAction, placeOrderAction, removeCartLineAction, setCartQtyAction } from '@/server/actions/customer'
import { proposeBuildingAction } from '@/server/actions/profile'
import { ActionsContext, AppContext, type ActionResult, type Actions, type AppValue } from '@/screens/app'
import { CartScreen } from './CartScreen'
import { DayScreen } from './DayScreen'
import { PlateScreen } from './PlateScreen'
import { WeekScreen } from './WeekScreen'

const unsupported = (async (): Promise<ActionResult> => ({ ok: false, error: 'notFound' })) as never

export type CustomerScreen = 'week' | 'day' | 'plate' | 'cart'

export function CustomerPage({
  state,
  photos,
  greeting = null,
  complete = true,
  screen,
}: {
  state: State
  photos: Record<string, string>
  /** The greeting line of `/` (CN-85); only the week shows it. */
  greeting?: string | null
  /** Whether the profile is complete: "Add" first goes to the profile when it is not (BR-15, CN-87). */
  complete?: boolean
  screen: CustomerScreen
}) {
  const [running, setRunning] = useState(0)
  const router = useRouter()
  // The names of the buildings proposed here, until the page has loaded again with them (AC274, AC275).
  const [proposed, setProposed] = useState<Record<string, string>>({})
  const actions = useMemo(() => {
    // Every action button of the screen is disabled while one runs (B32).
    const run =
      <A extends unknown[]>(fn: (...args: A) => Promise<ActionResult>) =>
      async (...args: A): Promise<ActionResult> => {
        setRunning((n) => n + 1)
        try {
          return await fn(...args)
        } finally {
          setRunning((n) => n - 1)
        }
      }
    const real: Partial<Actions> = {
      addToCart: run((date, line) => addToCartAction(date, line)),
      // A quantity of 0 removes the line.
      setCartQty: run((date, lineId, qty) => (qty <= 0 ? removeCartLineAction(date, lineId) : setCartQtyAction(date, lineId, qty))),
      // The building's name goes with its id, for a pending building merged meanwhile (CN-87, AC274, B83).
      // Also right after a building was proposed, before the page has loaded again.
      placeOrder: run((date, buildingId, note, shown = []) =>
        placeOrderAction(date, { id: buildingId, name: findBuilding(state, buildingId)?.name ?? proposed[buildingId] ?? '' }, note, shown),
      ),
      // The page loads again, so the cart's building list has the building just proposed and
      // "Place order" sends its name (BR-12, BR-16, AC274, AC275).
      proposeBuilding: run(async (name, address) => {
        const r = await proposeBuildingAction(name, address)
        if (r.ok && r.id) {
          const id = r.id
          setProposed((p) => ({ ...p, [id]: r.building?.name ?? name.trim() }))
          router.refresh()
        }
        return r
      }),
    }
    return real
  }, [state, proposed, router])

  const value = useMemo(
    () =>
      new Proxy(actions as Actions, {
        get: (target, key) => (key === 'pending' ? running > 0 : (target[key as keyof Actions] ?? unsupported)),
      }) as Actions & { pending: boolean },
    [actions, running],
  )

  const app = useMemo<AppValue>(
    () => ({
      s: state,
      m: messages[state.lang],
      money: (v) => money(v, state.lang),
      now: state.clock,
      shopDay: state.clock.today,
      drafts: {},
      href: (p) => p,
      route: (p) => p,
      photoOf: (id) => photos[id] ?? null,
      ordering: true,
      greeting,
      profileComplete: complete,
      placedNotice: true,
    }),
    [state, photos, greeting, complete],
  )
  return (
    <AppContext.Provider value={app}>
      <ActionsContext.Provider value={value}>{screens[screen]}</ActionsContext.Provider>
    </AppContext.Provider>
  )
}

const screens: Record<CustomerScreen, ReactNode> = {
  week: <WeekScreen />,
  day: <DayScreen />,
  plate: <PlateScreen />,
  cart: <CartScreen />,
}
