// The shop home (B61): a greeting, the real shop screens of M2-1 to M2-3 (Dishes, Build-your-own rules, Days, Settings, Buildings) and
// the link to the prototype. A customer who opens it is sent to / (CN-68), by proxy.ts and here.
import Link from 'next/link'
import { Suspense } from 'react'
import { Loading } from '@/components/Loading'
import { RealShell } from '@/components/RealShell'
import { messages } from '@/domain/i18n'
import { shopUser } from '@/server/shop-page'
import { getLang } from '@/server/session'

export default function Page() {
  return (
    <Suspense fallback={<Loading shape="shop-home" />}>
      <ShopHome />
    </Suspense>
  )
}

async function ShopHome() {
  const [, lang] = await Promise.all([shopUser('/shop'), getLang()])
  const m = messages[lang].real
  const s = messages[lang].shopSetup
  const link = 'inline-flex min-h-11 items-center rounded-xl px-4 font-semibold'
  return (
    <RealShell lang={lang} signedIn shop home="/shop">
      <section className="parcel max-w-xl bg-card p-5 ring-1 ring-steel/70 sm:p-6">
        <h1 className="font-display text-[28px] leading-tight font-extrabold tracking-tight">{m.shopHello}</h1>
        <p className="mt-2 text-[15px] text-muted">{m.shopIntro}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/shop/dishes" className={`${link} bg-leaf text-on-leaf hover:bg-leaf-dark`}>
            {s.navDishes}
          </Link>
          <Link href="/shop/rules" className={`${link} bg-leaf text-on-leaf hover:bg-leaf-dark`}>
            {s.navRules}
          </Link>
          <Link href="/shop/days" className={`${link} bg-leaf text-on-leaf hover:bg-leaf-dark`}>
            {s.navDays}
          </Link>
          <Link href="/shop/settings" className={`${link} bg-leaf text-on-leaf hover:bg-leaf-dark`}>
            {s.navSettings}
          </Link>
          <Link href="/shop/buildings" className={`${link} bg-leaf text-on-leaf hover:bg-leaf-dark`}>
            {s.navBuildings}
          </Link>
          <Link href="/proto/shop" className={`${link} text-leaf ring-1 ring-leaf hover:bg-leaf-soft`}>
            {m.openPrototype}
          </Link>
        </div>
      </section>
    </RealShell>
  )
}
