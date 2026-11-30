// The shop's Buildings screen, S-S5 (BR-16 – BR-18, CN-61, CN-84, B76): for a shop account; someone
// not signed in is sent to sign in and back here (AC201), a customer to / (CN-68). Every building,
// the customers who proposed them or have them as default, and today's cutoff in Vietnam time from
// the server clock, for "Today 11:30 · from tomorrow 12:00" (AC245).
import { connection } from 'next/server'
import { Suspense } from 'react'
import { Loading } from '@/components/Loading'
import { RealShell } from '@/components/RealShell'
import { BuildingsPage } from '@/screens/shop/BuildingsPage'
import { buildingsPage } from '@/server/buildings'
import { now } from '@/server/clock'
import { getDb } from '@/server/db/client'
import { getLang } from '@/server/session'
import { shopUser } from '@/server/shop-page'

export default function Page() {
  return (
    <Suspense fallback={<Loading shape="cards" />}>
      <Buildings />
    </Suspense>
  )
}

async function Buildings() {
  const [user, lang] = await Promise.all([shopUser('/shop/buildings'), getLang()])
  await connection()
  const { today, minutes } = await now()
  const state = await buildingsPage({ db: getDb(), ctx: { me: user.id, lang, clock: { today, minutes } } })
  return (
    <RealShell lang={lang} signedIn shop home="/shop">
      <BuildingsPage state={state} />
    </RealShell>
  )
}
