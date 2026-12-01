'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { EmptyArt, LineArt } from '@/components/art'
import { DayLabel, LineText } from '@/components/parts'
import { Button, Card, LinkButton, Notice, PageTitle, QtyStepper, TextInput, cx } from '@/components/ui'
import {
  MAX_PORTIONS,
  NOTE_MAX,
  blocks,
  currentPrice,
  cutoffOf,
  dayState,
  findBuilding,
  findCustomer,
  lineState,
  week,
  type ErrorCode,
} from '@/domain/logic'
import { hhmm } from '@/domain/time'
import type { DateStr, Line } from '@/domain/types'
import { useActions, useApp } from '@/screens/app'
import { BuildingPicker } from './BuildingPicker'

/**
 * S-C6 Cart and checkout: one cart per service day, today and the next 6 days only (BR-10, BR-11a,
 * BR-12, CN-87); each line at its current price with "Price changed from X", or "No longer on sale
 * today" / "This plate no longer fits the rules", which block placing (BR-11b, AC59, AC60, AC78).
 */
export function CartScreen() {
  const { s, m, money } = useApp()
  // The order just placed, shown until the payment screen of M3-2 (CN-87, AC277).
  const [placed, setPlaced] = useState<{ code: string; total: number } | null>(null)
  const days = week(s)
  const dates = Object.keys(s.carts)
    .filter((d) => days.includes(d) && (s.carts[d] ?? []).length > 0)
    .sort()

  return (
    <>
      <PageTitle title={m.cart.title} intro={m.cart.intro} />
      {placed && (
        <div role="status" className="mb-5" data-placed>
          <Notice tone="leaf">{m.cart.placed(placed.code, money(placed.total))}</Notice>
        </div>
      )}
      {dates.length === 0 ? (
        <Card className="flex flex-col items-start">
          <EmptyArt kind="cart" className="mb-2 w-48 text-ink" />
          <p className="mb-4 text-[15px]">{m.cart.empty}</p>
          <LinkButton href="/">{m.cart.goWeek}</LinkButton>
        </Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {dates.map((d) => (
            <DayCart key={d} date={d} onPlaced={setPlaced} />
          ))}
        </div>
      )}
    </>
  )
}

function DayCart({ date, onPlaced }: { date: DateStr; onPlaced: (p: { code: string; total: number }) => void }) {
  const { s, m, money, href, placedNotice } = useApp()
  const { setCartQty, placeOrder, pending } = useActions()
  const router = useRouter()
  const me = findCustomer(s, s.me)
  // The default building, unless it is not one the customer may pick (BR-12, BR-16).
  const [buildingId, setBuildingId] = useState(me && findBuilding(s, me.buildingId) ? me.buildingId : '')
  const [note, setNote] = useState('')
  const [error, setError] = useState<ErrorCode | null>(null)
  const lines = s.carts[date] ?? []
  const state = dayState(s, date)
  const shownPrice = (l: Line) => currentPrice(s, l) ?? l.unitPrice
  const blocked = lines.some((l) => blocks(lineState(s, date, l)))
  const total = lines.reduce((sum, l) => sum + shownPrice(l) * l.qty, 0)
  const noteTooLong = [...note.normalize('NFC').trim()].length > NOTE_MAX

  const place = async () => {
    setError(null)
    if (noteTooLong) return setError('noteTooLong')
    const shown = lines.map((l) => ({ id: l.id, qty: l.qty, unitPrice: shownPrice(l) }))
    const r = await placeOrder(date, buildingId, note, shown)
    if (!r.ok) return setError(r.error)
    if (placedNotice) {
      if (r.placed) onPlaced(r.placed)
      return
    }
    router.push(href(`/pay?id=${r.id}`))
  }

  return (
    <Card data-cart-day={date}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-xl font-bold">
          <DayLabel date={date} long />
        </h2>
        <span className="text-sm text-muted">{m.day.cutoffAt(hhmm(cutoffOf(s, date)))}</span>
      </div>
      {state !== 'open' && (
        <div className="mb-3">
          <Notice tone="chili">{state === 'pastCutoff' ? m.errors.pastCutoff : m.errors.dayNotOpen}</Notice>
        </div>
      )}
      <ul className="divide-y divide-tray">
        {lines.map((l) => {
          const st = lineState(s, date, l)
          const price = shownPrice(l)
          return (
            <li key={l.id} className="flex items-start gap-3 py-3" data-cart-line={l.id}>
              <LineArt
                dishId={l.kind === 'fixed' ? l.dishId : undefined}
                picks={l.kind === 'plate' ? l.picks : undefined}
                className="size-16 shrink-0"
              />
              <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <div className="min-w-0 basis-44 text-[15px] sm:flex-1">
                  <LineText line={l} />
                  <p className="text-sm text-muted">
                    {money(price)} × {l.qty} = <span className="font-semibold text-ink">{money(price * l.qty)}</span>
                  </p>
                  {st === 'priceChanged' && (
                    <p className="text-sm font-semibold text-turmeric-ink" data-line-note>
                      {m.cart.priceChangedFrom(money(l.unitPrice))}
                    </p>
                  )}
                  {blocks(st) && (
                    <p className="text-sm font-semibold text-chili" data-line-note>
                      {st === 'notOnSale' ? m.errors.notOnSale : m.errors.plateNotFitting}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <QtyStepper
                    value={l.qty}
                    min={1}
                    max={MAX_PORTIONS}
                    plusDisabled={blocks(st)}
                    disabled={pending}
                    onChange={(v) => setCartQty(date, l.id, v)}
                  />
                  <Button variant="ghost" disabled={pending} onClick={() => setCartQty(date, l.id, 0)}>
                    {m.cart.remove}
                  </Button>
                </div>
              </div>
            </li>
          )
        })}
      </ul>
      <LinkButton href={`/day?d=${date}`} variant="ghost" className="mt-1 -ml-3">
        + {m.cart.addMore}
      </LinkButton>

      <div className="mt-4 flex flex-col gap-3 border-t border-tray pt-4">
        <BuildingPicker id={`b-${date}`} value={buildingId} onChange={setBuildingId} />
        <div className="flex flex-col gap-1">
          <TextInput
            id={`note-${date}`}
            label={m.cart.note}
            placeholder={m.cart.notePlaceholder}
            value={note}
            aria-invalid={error === 'noteTooLong' ? true : undefined}
            onChange={(e) => {
              setNote(e.target.value)
              if (error === 'noteTooLong') setError(null)
            }}
          />
          {error === 'noteTooLong' && <p className="text-[13px] font-medium text-chili">{m.errors.noteTooLong}</p>}
        </div>
      </div>

      <div className="mt-5 flex items-center justify-between gap-3">
        <p>
          <span className="text-sm text-muted">{m.cart.total} </span>
          <span className="font-display text-[26px] font-extrabold tracking-tight" data-cart-total>
            {money(total)}
          </span>
        </p>
        <Button onClick={place} disabled={pending || state !== 'open' || blocked}>
          {m.cart.place}
        </Button>
      </div>
      {error && error !== 'noteTooLong' && (
        <p role="alert" className={cx('mt-3 text-sm font-medium text-chili')}>
          {m.errors[error]}
        </p>
      )}
    </Card>
  )
}
