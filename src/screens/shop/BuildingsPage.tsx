'use client'

// The real Buildings screen, S-S5 (BR-16 – BR-18, CN-61, CN-84, PR M2-3): the prototype's screen on
// a real provider (plan.md section 1.2, B2), as the profile does: the State slice of `load.ts`, with
// "Add building", "Approve" and "Save time" as Server Actions; the page refreshes after each.
// No "Decline" until M4.
import { useMemo, useTransition, type ReactNode } from 'react'
import { messages, money } from '@/domain/i18n'
import type { State } from '@/domain/types'
import { addBuildingAction, approveBuildingAction, setDeliveryTimeAction } from '@/server/actions/shop'
import { ActionsContext, AppContext, type ActionResult, type Actions, type AppValue } from '@/screens/app'
import { BuildingsScreen } from './RefundsBuildingsScreens'

const unsupported = (async (): Promise<ActionResult> => ({ ok: false, error: 'notFound' })) as never

function BuildingsProvider({ state, children }: { state: State; children: ReactNode }) {
  const [pending, start] = useTransition()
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
      photoOf: () => null,
      ordering: false,
      greeting: null,
    }),
    [state],
  )
  const actions = useMemo<Actions & { pending: boolean }>(() => {
    const run = (call: () => Promise<ActionResult>) => new Promise<ActionResult>((resolve) => start(async () => resolve(await call())))
    // Only the building actions are on this page.
    return {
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
      declineBuilding: unsupported,
      setShopDay: unsupported,
      setLang: unsupported,
      addBuilding: (name, address, time) => run(() => addBuildingAction(name, address, time)),
      approveBuilding: (id, address, time) => run(() => approveBuildingAction(id, address, time)),
      setDeliveryTime: (id, time) => run(() => setDeliveryTimeAction(id, time)),
      pending,
    }
  }, [pending])
  return (
    <AppContext.Provider value={app}>
      <ActionsContext.Provider value={actions}>{children}</ActionsContext.Provider>
    </AppContext.Provider>
  )
}

export function BuildingsPage({ state }: { state: State }) {
  return (
    <BuildingsProvider state={state}>
      <div className="max-w-4xl">
        <BuildingsScreen decline={false} />
      </div>
    </BuildingsProvider>
  )
}
