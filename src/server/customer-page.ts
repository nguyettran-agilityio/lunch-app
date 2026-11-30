// What the customer pages of PR M2-4 (`/`, `/day`, `/plate`, CN-85, B79) read first: the account
// signed in and the week as customers see it. Someone not signed in goes to sign in (proxy.ts sends
// them with the page to return to, CN-65); a shop account goes to /shop (CN-72). A customer whose
// profile is incomplete is not sent to the profile here, as on the home page of M1 (CN-85, AC131).
import 'server-only'
import { connection } from 'next/server'
import { redirect } from 'next/navigation'
import { formatPhone } from '@/domain/phone'
import type { Lang, State } from '@/domain/types'
import { now } from '@/server/clock'
import { getDb } from '@/server/db/client'
import { customerWeek } from '@/server/menu'
import { currentAccount, getLang } from '@/server/session'
import { getStorage } from '@/server/storage/provider'

export async function customerPage(): Promise<{ lang: Lang; greeting: string; state: State; photos: Record<string, string> }> {
  const [account, lang] = await Promise.all([currentAccount(), getLang()])
  if (!account) redirect('/sign-in')
  if (account.user.role === 'shop') redirect('/shop')
  await connection()
  const { today, minutes } = await now()
  const { state, photos } = await customerWeek({
    db: getDb(),
    storage: await getStorage(),
    ctx: { me: account.user.id, lang, clock: { today, minutes } },
  })
  // The name, else the phone number grouped 4-3-3, else the email (B61, CN-72, CN-85, AC259).
  const greeting = account.name ?? (account.phone ? formatPhone(account.phone) : account.user.email)
  return { lang, greeting, state, photos }
}
