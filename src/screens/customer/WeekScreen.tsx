'use client'

import Link from 'next/link'
import { DayLabel } from '@/components/parts'
import { Badge, PageTitle, cx } from '@/components/ui'
import { byShownName, cutoffOf, dayState, dishName, findDay, week } from '@/domain/logic'
import { hhmm } from '@/domain/time'
import { useApp } from '@/screens/app'

/**
 * S-C3 Week view: today + next 6 days with their state (BR-3). In the real app (CN-85, AC252) the
 * greeting line and "Ordering in the real app comes in a later version" come first, and the
 * greeting is the page's heading, as on the home page of M1 (AC131, AC135).
 */
export function WeekScreen() {
  const { s, m, href, greeting, ordering } = useApp()
  return (
    <>
      {greeting !== null && (
        <div className="mb-4">
          <h1 className="text-lg font-semibold">{m.real.hello(greeting)}</h1>
          {!ordering && <p className="mt-1 text-[15px] text-muted">{m.real.laterVersion}</p>}
        </div>
      )}
      {greeting === null && !ordering && <p className="mb-4 text-[15px] text-muted">{m.real.laterVersion}</p>}
      {greeting !== null ? (
        <header className="mb-5 max-w-2xl">
          <h2 className="font-display text-[28px] leading-[1.1] font-extrabold tracking-tight sm:text-[34px]">{m.week.title}</h2>
          <p className="mt-1.5 text-[15px] text-muted">{m.week.intro}</p>
        </header>
      ) : (
        <PageTitle title={m.week.title} intro={m.week.intro} />
      )}
      <ol className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {week(s).map((date) => {
          const state = dayState(s, date)
          const day = findDay(s, date)
          // A–Z by the name shown (CN-85, AC256).
          const menuNames = day?.menu ? byShownName(s, [...new Set([...day.menu.fixed, ...day.menu.components])]) : []
          const cart = (s.carts[date] ?? []).reduce((n, l) => n + l.qty, 0)
          const mine = s.orders.filter((o) => o.date === date && o.customerId === s.me).length
          const clickable = state === 'open' || state === 'pastCutoff'
          const body = (
            <div className="flex gap-4">
              <div
                className={cx(
                  'flex w-16 shrink-0 flex-col items-center justify-center rounded-2xl py-2',
                  state === 'open' ? 'bg-leaf text-on-leaf' : 'bg-tray text-muted',
                )}
              >
                <span className="text-[13px] font-semibold">{m.weekdays[new Date(`${date}T00:00:00Z`).getUTCDay()]}</span>
                <span className="font-display text-[28px] leading-none font-extrabold">{date.slice(8, 10)}</span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">
                    <DayLabel date={date} long />
                  </span>
                  {state === 'open' && <Badge tone="leaf">{m.week.open(hhmm(cutoffOf(s, date)))}</Badge>}
                  {state === 'pastCutoff' && <Badge tone="chili">{m.week.pastCutoff}</Badge>}
                  {state === 'closed' && <Badge tone="steel">{m.week.closed}</Badge>}
                  {state === 'noMenu' && <Badge tone="steel">{m.week.noMenu}</Badge>}
                </div>
                {menuNames.length > 0 && (
                  <p className="mt-1 truncate text-[15px] text-muted">
                    {menuNames
                      .slice(0, 4)
                      .map((id) => dishName(s, id))
                      .join(', ')}
                    {menuNames.length > 4 && '…'}
                  </p>
                )}
                {(cart > 0 || mine > 0) && (
                  <p className="mt-1.5 flex flex-wrap gap-2 text-sm font-semibold">
                    {cart > 0 && <span className="text-chili">{m.week.inCart(cart)}</span>}
                    {mine > 0 && <span className="text-leaf">{m.week.myOrders(mine)}</span>}
                  </p>
                )}
              </div>
            </div>
          )
          return (
            <li key={date}>
              {clickable ? (
                <Link
                  href={href(`/day?d=${date}`)}
                  data-week-day={date}
                  className="parcel block bg-card p-3 ring-1 ring-steel/70 transition-shadow hover:ring-2 hover:ring-leaf"
                >
                  {body}
                </Link>
              ) : (
                <div data-week-day={date} className="parcel bg-card/60 p-3 ring-1 ring-steel/50">
                  {body}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </>
  )
}
