// S-C4 Day menu on real data, `/day?d=<date>` (PR M2-4, CN-85, B79): the day's ready meals and the
// "Build your own rice plate" card, with "Add" from PR M3-1 (CN-87). Same checks as the home page.
import { Suspense } from 'react'
import { Loading } from '@/components/Loading'
import { RealShell } from '@/components/RealShell'
import { CustomerPage } from '@/screens/customer/CustomerPage'
import { customerPage } from '@/server/customer-page'

export default function Page() {
  return (
    <Suspense fallback={<Loading shape="day" />}>
      <Day />
    </Suspense>
  )
}

async function Day() {
  const { lang, state, photos, complete, cartCount } = await customerPage()
  return (
    <RealShell lang={lang} signedIn cartCount={cartCount}>
      <CustomerPage state={state} photos={photos} complete={complete} screen="day" />
    </RealShell>
  )
}
