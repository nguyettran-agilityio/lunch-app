// S-C6 Cart and checkout on real data, `/cart` (PR M3-1, CN-87, B83): one card per day with lines,
// today and the next 6 days, each line at its current price, and "Place order". Same checks as the
// home page; a customer whose profile is incomplete goes to the profile first and back here (BR-15,
// CN-87, AC16, AC278).
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { Loading } from '@/components/Loading'
import { RealShell } from '@/components/RealShell'
import { CustomerPage } from '@/screens/customer/CustomerPage'
import { customerPage } from '@/server/customer-page'

export default function Page() {
  return (
    <Suspense fallback={<Loading shape="cards" />}>
      <Cart />
    </Suspense>
  )
}

async function Cart() {
  const { lang, state, photos, complete, cartCount } = await customerPage()
  if (!complete) redirect('/profile?next=/cart')
  return (
    <RealShell lang={lang} signedIn cartCount={cartCount}>
      <CustomerPage state={state} photos={photos} complete={complete} screen="cart" />
    </RealShell>
  )
}
