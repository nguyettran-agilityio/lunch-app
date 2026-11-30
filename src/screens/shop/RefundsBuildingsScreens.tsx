'use client'

import Link from 'next/link'
import { useState } from 'react'
import { DayLabel, RefundToView, refundTime } from '@/components/parts'
import { Badge, Button, Card, ConfirmButton, Notice, PageTitle } from '@/components/ui'
import { formatCutoff, maskCutoff, parseCutoff } from '@/domain/days'
import type { SetupError } from '@/domain/dishes'
import {
  declinePreview,
  declinedToList,
  findCustomer,
  isActive,
  matchesSearch,
  newestFirst,
  nobodyPicked,
  refundList,
  timeChangedToday,
} from '@/domain/logic'
import type { Building } from '@/domain/types'
import { useActions, useApp } from '@/screens/app'
import { MarkRefundedButtons, OrderSearch } from './common'
import { SetupField } from './setup'

/** S-S10 Refunds: Needs refund with amount, reason, customer phone; mark Refunded (BR-21). */
export function RefundsScreen() {
  const { s, m, money, href } = useApp()
  const [query, setQuery] = useState('')
  // Every day, newest order first, filtered by the search box (CN-56).
  const all = newestFirst(
    s,
    refundList(s).filter((x) => matchesSearch(s, x.order, query)),
    (x) => x.order,
  )
  const open = all.filter((x) => x.refund.refundedAt === null)
  const anyPending = refundList(s).some((x) => x.refund.refundedAt === null)
  const done = all.filter((x) => x.refund.refundedAt !== null)

  return (
    <>
      <PageTitle title={m.refunds.title} intro={m.refunds.intro} />
      <OrderSearch value={query} onChange={setQuery} />
      {/* A search with no result says so; "nothing to refund" only when no refund is pending at all (CN-57). */}
      {query.trim() !== '' && all.length === 0 ? (
        <Card>
          <p>{m.shop.noMatch}</p>
        </Card>
      ) : (
        !anyPending && (
          <Card>
            <p>{m.refunds.empty}</p>
          </Card>
        )
      )}
      {open.length > 0 && <h2 className="mb-2 text-lg font-bold">{m.refunds.pendingSection}</h2>}
      <ul className="grid gap-3 lg:grid-cols-2">
        {open.map(({ order, refund }) => {
          const c = findCustomer(s, order.customerId)
          return (
            <li key={refund.id} className="rounded-xl bg-card p-4 ring-1 ring-chili/30">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-2xl font-bold text-chili">{money(refund.amount)}</span>
                <Link
                  href={href(`/shop/order?id=${order.id}`)}
                  className="text-sm font-bold tracking-wide text-leaf underline underline-offset-2"
                >
                  {order.code}
                </Link>
              </div>
              <p className="font-semibold">
                {c?.name} · {c?.phone}
              </p>
              <p className="mb-3 text-sm text-muted">
                {m.reason[refund.reason]} · <DayLabel date={order.date} />
              </p>
              {/* Where to send it, as entered by the customer; the shop can mark it refunded either way (CN-33). */}
              <div className="mb-3">
                {order.refundTo ? (
                  <RefundToView to={order.refundTo} />
                ) : (
                  <p className="text-sm font-semibold text-turmeric-ink">{m.refunds.noDestination}</p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <MarkRefundedButtons order={order} refundId={refund.id} />
                <Link
                  href={href(`/shop/order?id=${order.id}`)}
                  className="inline-flex min-h-11 items-center rounded-lg px-4 text-[15px] font-semibold text-leaf hover:bg-leaf-soft"
                >
                  {m.refunds.openOrder}
                </Link>
              </div>
            </li>
          )
        })}
      </ul>
      {done.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-lg font-bold">{m.refunds.done}</h2>
          <ul className="divide-y divide-tray rounded-xl bg-card px-4 ring-1 ring-steel/70">
            {done.map(({ order, refund }) => (
              <li key={refund.id} className="flex flex-wrap justify-between gap-2 py-3 text-[15px]">
                <span>
                  <Link href={href(`/shop/order?id=${order.id}`)} className="font-semibold text-leaf underline underline-offset-2">
                    {order.code}
                  </Link>{' '}
                  · {findCustomer(s, order.customerId)?.name} · {m.reason[refund.reason]}
                </span>
                <span className="font-semibold">
                  {m.refunds.by(money(refund.amount), m.refunds.method[refund.method ?? 'transfer'])}{' '}
                  <span className="font-normal text-muted">{m.refunds.at(refundTime(refund.refundedAt!))}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

const byName = new Intl.Collator('vi')

/** A delivery time typed as the cutoff field (CN-83, CN-84): "1130" shows "11:30" while typed; required. */
function readTime(raw: string): { value: number } | { error: SetupError } {
  const r = parseCutoff(raw)
  return 'value' in r ? r : { error: r.error === 'required' ? 'required' : 'badDeliveryTime' }
}

/**
 * S-S5 Buildings (BR-16 – BR-18, CN-61, CN-84): "Add building"; the pending buildings A–Z, each with
 * its address and delivery time to approve; the approved ones by delivery time, the new one when a
 * card shows two (AC250), then name; the declined ones A–Z, only to look at. Shared by the
 * prototype and the real screen, which has no "Decline" until M4 (`decline` false).
 */
export function BuildingsScreen({ decline = true }: { decline?: boolean }) {
  const { s, m } = useApp()
  const [gone, setGone] = useState(false)
  const pending = s.buildings.filter((b) => b.state === 'pending').sort((a, b) => byName.compare(a.name, b.name))
  const approved = s.buildings
    .filter((b) => b.state === 'approved')
    .sort((a, b) => (a.deliveryTime ?? 0) - (b.deliveryTime ?? 0) || byName.compare(a.name, b.name))
  const declined = declinedToList(s).sort((a, b) => byName.compare(a.name, b.name))
  // Shown after a refused tap, until the next tap (B77).
  const onGone = setGone

  return (
    <>
      <PageTitle title={m.buildings.title} intro={m.buildings.timeNote} />
      {gone && (
        <div role="alert" className="mb-4">
          <Notice tone="chili">{m.errors.buildingGone}</Notice>
        </div>
      )}
      <AddBuilding onGone={onGone} />
      {pending.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-2 text-lg font-bold">
            {m.buildings.pending} <span className="text-muted">({pending.length})</span>
          </h2>
          <div className="grid gap-3 lg:grid-cols-2">
            {pending.map((b) => (
              <BuildingCard key={b.id} building={b} decline={decline} onGone={onGone} />
            ))}
          </div>
        </section>
      )}
      <section>
        <h2 className="mb-2 text-lg font-bold">{m.buildings.approved}</h2>
        <div className="grid gap-3 lg:grid-cols-2">
          {approved.map((b) => (
            <BuildingCard key={b.id} building={b} decline={decline} onGone={onGone} />
          ))}
        </div>
      </section>
      {declined.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-lg font-bold">{m.buildings.declined}</h2>
          <ul className="text-[15px] text-muted">
            {declined.map((b) => (
              <li key={b.id}>{b.address ? `${b.name} · ${b.address}` : b.name}</li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

type AddErrors = { name?: SetupError; time?: SetupError }

/**
 * "Add building": name (required, no length limit), address (optional) and delivery time; approved
 * at once (CN-61, CN-84, AC240). The name of an approved or pending building is refused (AC241).
 */
function AddBuilding({ onGone }: { onGone: (gone: boolean) => void }) {
  const { m } = useApp()
  const { addBuilding, pending } = useActions()
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [time, setTime] = useState('')
  const [errors, setErrors] = useState<AddErrors>({})
  const add = async () => {
    onGone(false)
    const t = readTime(time)
    const next: AddErrors = { name: name.trim() ? undefined : 'required', time: 'error' in t ? t.error : undefined }
    setErrors(next)
    if (next.name || !('value' in t)) return
    const r = await addBuilding(name, address, t.value)
    if (r.ok) {
      setName('')
      setAddress('')
      setTime('')
    } else if (r.error === 'buildingExists') setErrors({ name: 'buildingExists' })
    else if (r.error === 'buildingMissing') setErrors({ name: 'required' })
  }
  return (
    <section className="mb-8">
      <Card>
        <h2 className="mb-2 font-bold">{m.buildings.add}</h2>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_9rem_auto] sm:items-start">
          <SetupField
            id="building-new-name"
            label={m.buildings.addName}
            value={name}
            onChange={(v) => {
              setName(v)
              setErrors((e) => ({ ...e, name: undefined }))
            }}
            error={errors.name}
            m={m}
          />
          <SetupField id="building-new-address" label={m.buildings.addAddress} value={address} onChange={setAddress} m={m} />
          <SetupField
            id="building-new-time"
            label={m.buildings.deliveryTime}
            value={time}
            numeric
            onChange={(v) => {
              setTime(maskCutoff(v))
              setErrors((e) => ({ ...e, time: undefined }))
            }}
            error={errors.time}
            m={m}
          />
          <Button className="sm:mt-7" disabled={pending} onClick={add}>
            {m.buildings.addSave}
          </Button>
        </div>
      </Card>
    </section>
  )
}

function BuildingCard({ building: b, decline, onGone }: { building: Building; decline: boolean; onGone: (gone: boolean) => void }) {
  const { s, m } = useApp()
  const { approveBuilding, setDeliveryTime, pending } = useActions()
  const isPending = b.state === 'pending'
  // Empty at first, when approving and when changing the time (CN-84, AC244).
  const [time, setTime] = useState('')
  const [address, setAddress] = useState(b.address)
  // The customer's address as the page last loaded it: it replaces the field until the shop types in it (B78).
  const [typed, setTyped] = useState(false)
  const [from, setFrom] = useState(b.address)
  if (from !== b.address) {
    setFrom(b.address)
    if (!typed) setAddress(b.address)
  }
  const [error, setError] = useState<SetupError | undefined>()
  // An approved building already has this name (B78): approving is refused.
  const [exists, setExists] = useState(false)
  const waiting = s.orders.filter((o) => o.buildingId === b.id && isActive(o.status) && o.status === 'placed').length
  const proposer = b.proposedBy ? findCustomer(s, b.proposedBy)?.name : null
  const changed = timeChangedToday(s, b)
  const fmt = (t: number | null) => (t === null ? '' : formatCutoff(t))

  const send = async () => {
    // The messages of an earlier tap go with this one (B77, B78).
    setExists(false)
    onGone(false)
    const t = readTime(time)
    if ('error' in t) return setError(t.error)
    const r = isPending ? await approveBuilding(b.id, address, t.value) : await setDeliveryTime(b.id, t.value)
    if (r.ok) setTime('')
    else if (r.error === 'buildingGone') onGone(true)
    else if (r.error === 'buildingExists') setExists(true)
  }

  return (
    <Card className={isPending ? 'ring-turmeric/50' : undefined}>
      <div className="flex flex-wrap items-start justify-between gap-2" data-building={b.name}>
        <div className="min-w-0">
          <p className="text-[17px] font-bold break-words">{b.name}</p>
          {!isPending && <p className="text-sm break-words text-muted">{b.address || m.buildings.noAddress}</p>}
          {isPending && proposer && <p className="mt-1 text-sm">{m.buildings.proposedBy(proposer)}</p>}
          {isPending && nobodyPicked(s, b.id) && <p className="mt-1 text-sm text-turmeric-ink">{m.buildings.nobodyPicked}</p>}
          {!isPending && (
            <p className="mt-1 text-sm font-semibold" data-time>
              {changed ? m.buildings.todayThenTomorrow(fmt(changed.today), fmt(changed.next)) : m.buildings.timeIs(fmt(b.deliveryTime))}
            </p>
          )}
        </div>
        {isPending && waiting > 0 && <Badge tone="turmeric">{m.buildings.orders(waiting)}</Badge>}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_9rem] sm:items-start">
        {isPending && (
          <SetupField
            id={`building-${b.id}-address`}
            label={m.buildings.addAddress}
            value={address}
            onChange={(v) => {
              setAddress(v)
              setTyped(true)
            }}
            m={m}
          />
        )}
        <SetupField
          id={`building-${b.id}-time`}
          label={m.buildings.deliveryTime}
          value={time}
          numeric
          onChange={(v) => {
            setTime(maskCutoff(v))
            setError(undefined)
          }}
          error={error}
          m={m}
          className={isPending ? undefined : 'sm:col-start-2'}
        />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {isPending ? (
          <>
            <Button disabled={pending} onClick={send}>
              {m.buildings.approve}
            </Button>
            {decline && <DeclineButton building={b} />}
          </>
        ) : (
          // The field is empty at first and after a save: Save is dimmed until a time is typed (BR-31b, B82).
          <Button variant="secondary" disabled={pending || time.trim() === ''} onClick={send}>
            {m.buildings.save}
          </Button>
        )}
      </div>
      {exists && (
        <p role="alert" className="mt-2 text-[13px] font-medium text-chili">
          {m.shopSetup.field.buildingExists}
        </p>
      )}
    </Card>
  )
}

/** Declining shows the orders that will be rejected and each refund before anything changes (CN-26). */
function DeclineButton({ building: b }: { building: Building }) {
  const { s, m, money, href } = useApp()
  const { declineBuilding, pending } = useActions()
  const preview = declinePreview(s, b.id)
  const total = preview.reduce((sum, p) => sum + p.refund, 0)
  return (
    <ConfirmButton
      label={m.buildings.decline}
      question={preview.length > 0 ? m.buildings.declineConfirm : m.buildings.declineNone}
      disabled={pending}
      onConfirm={() => declineBuilding(b.id)}
    >
      {preview.length > 0 && (
        <div className="w-full text-sm text-ink">
          <ul className="mb-1 divide-y divide-chili/20">
            {preview.map(({ order, refund, reported }) => (
              <li key={order.id} className="flex flex-wrap justify-between gap-2 py-1">
                <span>
                  <Link
                    href={href(`/shop/order?id=${order.id}`)}
                    className="font-bold tracking-wide text-leaf underline underline-offset-2"
                  >
                    {order.code}
                  </Link>{' '}
                  · {findCustomer(s, order.customerId)?.name} · <DayLabel date={order.date} />
                </span>
                <span className={refund > 0 ? 'font-semibold text-chili' : 'text-muted'}>
                  {m.buildings.declineRefund(money(refund))}
                  {refund === 0 && reported === 0 && ` (${m.buildings.declineNoRefund})`}
                </span>
                {/* Reported but not confirmed: refunded only once the shop confirms it received it (CN-39). */}
                {reported > 0 && (
                  <span className="w-full text-right font-semibold text-turmeric-ink">{m.buildings.declineReported(money(reported))}</span>
                )}
              </li>
            ))}
          </ul>
          <p className="font-semibold">{m.buildings.declineTotal(preview.length, money(total))}</p>
        </div>
      )}
    </ConfirmButton>
  )
}
