// What a page of the real app shows while it is loading (BR-31a, CN-86, B82): the banana-leaf
// header at once, and a light grey frame shaped close to the screen that comes. It is the fallback
// of each page's Suspense, so it is part of the page's static shell and reads nothing of the
// request: not the language (the app's name is the same in both, and the VI/EN switch and the
// header menu are grey pills until the page shows) and not the session.
import type { JSX } from 'react'
import { messages } from '@/domain/i18n'

export type LoadingShape = 'week' | 'day' | 'plate' | 'form' | 'cards' | 'list' | 'shop-home'

const bar = 'rounded-md bg-steel/70 motion-safe:animate-pulse'
const box = 'rounded-2xl bg-card ring-1 ring-steel/70'

function Bar({ className }: { className: string }) {
  return <div className={`${bar} ${className}`} />
}

/** The page title and its intro line, as PageTitle. */
function Title({ wide = false }: { wide?: boolean }) {
  return (
    <div className="mb-5 flex flex-col gap-2.5">
      <Bar className={wide ? 'h-9 w-72 max-w-full' : 'h-9 w-56 max-w-full'} />
      <Bar className="h-4 w-96 max-w-full" />
    </div>
  )
}

function Week() {
  return (
    <>
      <Bar className="mb-3 h-5 w-40" />
      <Title />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className={`${box} flex flex-col gap-2.5 p-4`}>
            <Bar className="h-5 w-32" />
            <Bar className="h-4 w-24" />
            <Bar className="h-4 w-full" />
          </div>
        ))}
      </div>
    </>
  )
}

function Day() {
  return (
    <>
      <Title />
      <div className={`${box} mb-5 flex flex-col gap-2.5 p-5`}>
        <Bar className="h-6 w-60 max-w-full" />
        <Bar className="h-4 w-full" />
      </div>
      <Bar className="mb-3 h-6 w-36" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className={`${box} flex gap-3 p-3`}>
            <Bar className="size-18 shrink-0 rounded-xl" />
            <div className="flex flex-1 flex-col gap-2">
              <Bar className="h-5 w-3/4" />
              <Bar className="h-4 w-1/3" />
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

function Plate() {
  return (
    <>
      <Title />
      <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-4">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className={`${box} flex flex-col gap-3 p-4`}>
              <Bar className="h-5 w-40" />
              <div className="flex flex-wrap gap-2">
                {Array.from({ length: 4 }, (_, j) => (
                  <Bar key={j} className="h-11 w-32" />
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className={`${box} flex h-fit flex-col gap-3 p-4`}>
          <Bar className="h-5 w-28" />
          <Bar className="h-8 w-36" />
        </div>
      </div>
    </>
  )
}

/** A card of fields with one button: the profile, the account pages, the rules and the settings. */
function Form() {
  return (
    <div className={`${box} flex max-w-xl flex-col gap-5 p-5 sm:p-6`}>
      <Bar className="h-8 w-48" />
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex flex-col gap-1.5">
          <Bar className="h-4 w-28" />
          <Bar className="h-11 w-full rounded-lg" />
        </div>
      ))}
      <Bar className="h-12 w-32 rounded-xl" />
    </div>
  )
}

/** A grid of cards: the dishes and the buildings. */
function Cards() {
  return (
    <>
      <Title />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className={`${box} flex gap-3 p-3`}>
            <Bar className="size-18 shrink-0 rounded-xl" />
            <div className="flex flex-1 flex-col gap-2">
              <Bar className="h-5 w-3/4" />
              <Bar className="h-4 w-1/2" />
              <Bar className="h-10 w-20 rounded-xl" />
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

/** One row per day: the shop's Days screen. */
function List() {
  return (
    <>
      <Title />
      <div className="flex flex-col gap-3">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className={`${box} flex items-center justify-between gap-3 p-4 sm:px-6`}>
            <div className="flex flex-col gap-2">
              <Bar className="h-5 w-36" />
              <Bar className="h-4 w-52 max-w-full" />
            </div>
            <Bar className="h-11 w-28 rounded-xl" />
          </div>
        ))}
      </div>
    </>
  )
}

function ShopHome() {
  return (
    <div className={`${box} flex max-w-xl flex-col gap-3 p-5 sm:p-6`}>
      <Bar className="h-8 w-56 max-w-full" />
      <Bar className="h-4 w-full" />
      <div className="mt-1 flex flex-wrap gap-2">
        {Array.from({ length: 5 }, (_, i) => (
          <Bar key={i} className="h-11 w-28 rounded-xl" />
        ))}
      </div>
    </div>
  )
}

const shapes: Record<LoadingShape, () => JSX.Element> = {
  week: Week,
  day: Day,
  plate: Plate,
  form: Form,
  cards: Cards,
  list: List,
  'shop-home': ShopHome,
}

/** The page while it loads: the same header band as RealShell, and the frame of `shape`. */
export function Loading({ shape }: { shape: LoadingShape }) {
  const Shape = shapes[shape]
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="leaf-band">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3.5">
          <span className="font-display text-[26px] leading-none font-extrabold tracking-tight">{messages.vi.appName}</span>
          <div className="flex items-center gap-2" aria-hidden>
            <div className="h-10 w-21 rounded-full ring-1 ring-white/35" />
            <div className="h-9 w-24 rounded-full ring-1 ring-white/35" />
          </div>
        </div>
      </header>
      {/* A div, not <main>: React shows the page a moment after it arrives, and one main landmark is enough then. */}
      <div className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-16" aria-busy="true">
        {/* Read by a screen reader in both languages: the language is not known yet. */}
        <p className="sr-only">
          {messages.vi.common.loading} / {messages.en.common.loading}
        </p>
        <div data-loading={shape}>
          <Shape />
        </div>
      </div>
    </div>
  )
}
