// S-C5 Plate builder on real data, `/plate?d=<date>` (PR M2-4, CN-85, B79): the groups, the day's
// build-your-own dishes and the live plate price, with "Add" from PR M3-1 (CN-87). A day with no
// build-your-own dish goes to its day menu (B79, K4). Same checks as the home page.
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { Loading } from '@/components/Loading'
import { RealShell } from '@/components/RealShell'
import { findDay } from '@/domain/logic'
import { CustomerPage } from '@/screens/customer/CustomerPage'
import { customerPage } from '@/server/customer-page'

export default function Page({ searchParams }: PageProps<'/plate'>) {
  return (
    <Suspense fallback={<Loading shape="plate" />}>
      <Plate searchParams={searchParams} />
    </Suspense>
  )
}

async function Plate({ searchParams }: { searchParams: PageProps<'/plate'>['searchParams'] }) {
  const [{ lang, state, photos, complete, cartCount }, params] = await Promise.all([customerPage(), searchParams])
  const date = typeof params.d === 'string' ? params.d : ''
  if ((findDay(state, date)?.menu?.components.length ?? 0) === 0) redirect(`/day?d=${encodeURIComponent(date)}`)
  return (
    <RealShell lang={lang} signedIn cartCount={cartCount}>
      <CustomerPage state={state} photos={photos} complete={complete} screen="plate" />
    </RealShell>
  )
}
