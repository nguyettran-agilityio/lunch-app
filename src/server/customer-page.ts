// What the customer pages (`/`, `/day`, `/plate`, `/cart`, PR M2-4 and PR M3-1, CN-85, CN-87, B79,
// B83) read first: the account signed in, the week as customers see it with the customer's carts,
// and the number of portions in the carts for "Cart" in the header (AC289). Someone not signed in
// goes to sign in (proxy.ts sends them with the page to return to, CN-65); a shop account goes to
// /shop (CN-72). A customer whose profile is incomplete still sees the week, the menus and the plate
// builder (CN-85, AC131); "Add" and the cart send them to the profile first (CN-87, AC278).
import 'server-only'
import { connection } from 'next/server'
import { redirect } from 'next/navigation'
import { formatPhone } from '@/domain/phone'
import type { Lang, State } from '@/domain/types'
import { dropPastCarts } from '@/server/cart'
import { now } from '@/server/clock'
import { getDb } from '@/server/db/client'
import { customerWeek } from '@/server/menu'
import { currentAccount, getLang } from '@/server/session'
import { getStorage } from '@/server/storage/provider'

export type CustomerPageData = {
  lang: Lang
  greeting: string
  state: State
  photos: Record<string, string>
  complete: boolean
  cartCount: number
}

/** The total portions of every cart of the 7 days (CN-87, AC289). */
export const cartCount = (s: State): number => Object.values(s.carts).reduce((n, lines) => n + lines.reduce((k, l) => k + l.qty, 0), 0)

export async function customerPage(): Promise<CustomerPageData> {
  const [account, lang] = await Promise.all([currentAccount(), getLang()])
  if (!account) redirect('/sign-in')
  if (account.user.role === 'shop') redirect('/shop')
  await connection()
  const { today, minutes } = await now()
  // The lines of days that have passed are deleted, not shown (CN-87, AC279, B83).
  await dropPastCarts(getDb(), account.user.id, today)
  const { state, photos } = await customerWeek({
    db: getDb(),
    storage: await getStorage(),
    ctx: { me: account.user.id, lang, clock: { today, minutes } },
  })
  // The name, else the phone number grouped 4-3-3, else the email (B61, CN-72, CN-85, AC259).
  const greeting = account.name ?? (account.phone ? formatPhone(account.phone) : account.user.email)
  return { lang, greeting, state, photos, complete: account.complete, cartCount: cartCount(state) }
}
