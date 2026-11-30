// S-C4 Day menu on real data, `/day?d=<date>` (PR M2-4, CN-85, B79): the day's ready meals and the
// "Build your own rice plate" card, with no "Add" until M3. Same checks as the home page.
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
  const { lang, state, photos } = await customerPage()
  return (
    <RealShell lang={lang} signedIn>
      <CustomerPage state={state} photos={photos} screen="day" />
    </RealShell>
  )
}
