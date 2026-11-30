'use client'

// The customer's week, day menu and plate builder on real data, S-C3 – S-C5 (PR M2-4, CN-85, B79):
// the prototype's screens on a small real provider (plan.md section 1.2, B2), as the Buildings screen
// does (B77): the State slice of `server/menu.ts`, each photo's signed address, and no action until
// M3, so "Add", the quantity field and the cart card are hidden (`ordering` false).
import { useMemo, type ReactNode } from 'react'
import { messages, money } from '@/domain/i18n'
import type { State } from '@/domain/types'
import { ActionsContext, AppContext, type ActionResult, type Actions, type AppValue } from '@/screens/app'
import { DayScreen } from './DayScreen'
import { PlateScreen } from './PlateScreen'
import { WeekScreen } from './WeekScreen'

const unsupported = (async (): Promise<ActionResult> => ({ ok: false, error: 'notFound' })) as never

const ACTIONS: Actions & { pending: boolean } = {
  addToCart: unsupported,
  setCartQty: unsupported,
  proposeBuilding: unsupported,
  placeOrder: unsupported,
  reportTransfer: unsupported,
  cancelOrder: unsupported,
  editOrder: unsupported,
  startEdit: unsupported,
  setDraft: unsupported,
  discardEdit: unsupported,
  addPlateToDraft: unsupported,
  setRefundTo: unsupported,
  confirmOrder: unsupported,
  confirmPayment: unsupported,
  reportNotReceived: unsupported,
  rejectOrder: unsupported,
  keepOrder: unsupported,
  startPreparing: unsupported,
  markDelivering: unsupported,
  markDelivered: unsupported,
  markRefunded: unsupported,
  giveCashBack: unsupported,
  seeRefundReminder: unsupported,
  addBuilding: unsupported,
  approveBuilding: unsupported,
  setDeliveryTime: unsupported,
  declineBuilding: unsupported,
  setShopDay: unsupported,
  setLang: unsupported,
  pending: false,
}

export type CustomerScreen = 'week' | 'day' | 'plate'

export function CustomerPage({
  state,
  photos,
  greeting = null,
  screen,
}: {
  state: State
  photos: Record<string, string>
  /** The greeting line of `/` (CN-85); only the week shows it. */
  greeting?: string | null
  screen: CustomerScreen
}) {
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
      ordering: false,
      greeting,
    }),
    [state, photos, greeting],
  )
  return (
    <AppContext.Provider value={app}>
      <ActionsContext.Provider value={ACTIONS}>{screens[screen]}</ActionsContext.Provider>
    </AppContext.Provider>
  )
}

const screens: Record<CustomerScreen, ReactNode> = {
  week: <WeekScreen />,
  day: <DayScreen />,
  plate: <PlateScreen />,
}
