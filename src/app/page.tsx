// The customer home, S-C3 Week view on real data (PR M2-4, CN-85, AC252): the greeting line by the
// name, else the phone number grouped 4-3-3, else the email (B61, CN-72, AC131, AC135, AC259), then
// today and the next 6 days in Vietnam time ("Ordering in the real app comes in a later version"
// went in PR M3-1, CN-87, AC277). A visitor not signed in is sent to sign in (CN-65), a shop account to /shop (CN-72).
import { Suspense } from 'react'
import { Loading } from '@/components/Loading'
import { RealShell } from '@/components/RealShell'
import { CustomerPage } from '@/screens/customer/CustomerPage'
import { customerPage } from '@/server/customer-page'

export default function Page() {
  return (
    <Suspense fallback={<Loading shape="week" />}>
      <Home />
    </Suspense>
  )
}

async function Home() {
  const { lang, greeting, state, photos, complete, cartCount } = await customerPage()
  return (
    <RealShell lang={lang} signedIn cartCount={cartCount}>
      <CustomerPage state={state} photos={photos} greeting={greeting} complete={complete} screen="week" />
    </RealShell>
  )
}
