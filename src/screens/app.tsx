'use client'

// The one interface screens use for data and actions (plan.md section 1.2, B2, B23).
// A provider fills it: the prototype provider (src/proto/ProtoProvider.tsx) from localStorage today,
// the real provider from the server later. Screens never read a store directly.
import { createContext, useContext } from 'react'
import type { ErrorCode, ShownLine } from '@/domain/logic'
import type { Messages } from '@/domain/i18n'
import type {
  Building,
  Clock,
  DateStr,
  EditDraft,
  Lang,
  Line,
  NewLine,
  Order,
  PlateLine,
  RefundMethod,
  RefundReason,
  RefundTo,
  State,
} from '@/domain/types'

/**
 * `building`: the approved building "Propose this building" picked, as the list shows it (CN-84, AC242).
 * `placed`: the code and total of the order "Place order" made, for the notice of the cart until the
 * payment screen of M3-2 (CN-87, AC277).
 */
export type ActionResult =
  | { ok: true; id?: string; order?: Order; building?: Building; placed?: { code: string; total: number } }
  /** `left`: for `tooManyPortions`, how many more portions the server's cart takes (CN-87, AC286). */
  | { ok: false; error: ErrorCode; left?: number }
type Act<A extends unknown[]> = (...args: A) => Promise<ActionResult>

/** Named actions with the arguments of the logic.ts functions, without the state and id generator. Each returns a Promise (B23). */
export type Actions = {
  addToCart: Act<[date: DateStr, line: NewLine]>
  setCartQty: Act<[date: DateStr, lineId: string, qty: number]>
  proposeBuilding: Act<[name: string, address: string]>
  /** `shown`: the cart's lines, quantities and prices as the customer sees them (BR-11b, AC65, AC268). */
  placeOrder: Act<[date: DateStr, buildingId: string, note: string, shown?: ShownLine[]]>
  reportTransfer: Act<[id: string]>
  cancelOrder: Act<[id: string]>
  /** Saves the edit in progress; the result carries the order after the edit. */
  editOrder: Act<[id: string, lines: Line[], buildingId: string, note: string]>
  startEdit: Act<[id: string]>
  setDraft: Act<[id: string, draft: EditDraft]>
  discardEdit: Act<[id: string]>
  addPlateToDraft: Act<[id: string, plate: Omit<PlateLine, 'id'>]>
  setRefundTo: Act<[id: string, to: RefundTo]>
  confirmOrder: Act<[id: string]>
  confirmPayment: Act<[id: string, reportId?: string]>
  reportNotReceived: Act<[id: string, reportId: string]>
  rejectOrder: Act<[id: string, reason?: RefundReason]>
  keepOrder: Act<[id: string]>
  startPreparing: Act<[ids: string[]]>
  markDelivering: Act<[ids: string[]]>
  markDelivered: Act<[ids: string[], note?: string]>
  markRefunded: Act<[orderId: string, refundId: string, method?: RefundMethod]>
  giveCashBack: Act<[id: string]>
  seeRefundReminder: Act<[]>
  addBuilding: Act<[name: string, address: string, deliveryTime: number]>
  approveBuilding: Act<[id: string, address: string, deliveryTime: number]>
  setDeliveryTime: Act<[id: string, deliveryTime: number]>
  declineBuilding: Act<[id: string]>
  setShopDay: Act<[date: DateStr]>
  setLang: Act<[lang: Lang]>
}

export type AppValue = {
  s: State
  m: Messages
  money: (v: number) => string
  now: Clock
  /** Day the shop screens show (B35). */
  shopDay: DateStr
  /** Edits in progress, by order id (CN-29, B35). */
  drafts: Record<string, EditDraft>
  /** A path of the app with the provider's base path in front: '/proto' in the prototype (B34). */
  href: (path: string) => string
  /** A path as the screens know it, with the base path taken off (for matching the current page). */
  route: (pathname: string) => string
  /** The signed address of a dish's photo, or null (BR-6a, B71); the prototype has none. */
  photoOf: (dishId: string) => string | null
  /** Whether "Add", the quantity field and the cart show: true in the prototype, false in the real app until M3 (CN-85, B79). */
  ordering: boolean
  /** The greeting line above the week, "Xin chào, Lan" (CN-85, AC252, AC259); null in the prototype. */
  greeting: string | null
  /**
   * False when the customer's profile is incomplete: "Add" goes to the profile first and back to the
   * page (BR-15, CN-87, AC16, AC278). The prototype has no profile and leaves it out.
   */
  profileComplete?: boolean
  /** The real app until M3-2: "Place order" shows the placed notice in the cart instead of the payment screen (CN-87, AC277). */
  placedNotice?: boolean
}

export const AppContext = createContext<AppValue | null>(null)
export const ActionsContext = createContext<(Actions & { pending: boolean }) | null>(null)

export function useApp(): AppValue {
  const v = useContext(AppContext)
  if (!v) throw new Error('No app data: render inside a provider')
  return v
}

/** The actions, and `pending` while one runs: screens disable their action buttons then (B32). */
export function useActions(): Actions & { pending: boolean } {
  const v = useContext(ActionsContext)
  if (!v) throw new Error('No app actions: render inside a provider')
  return v
}
