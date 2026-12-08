'use client'

import React, { useMemo } from 'react'

import { decorPath } from '../../../lib/decorPhotos'
import { eventInterval, formatMoscowTime, parseDateMs } from '../../../lib/datetime'
import type { FestivalEventItem } from '../../../lib/festivalEvent'

import { useNow } from '../../../lib/useNow'

import { FEST_CANCELLED } from '../../../lib/site'

import { venueLabelOf, venueNameOf } from '../../../lib/venues'

// Live-режим программы дня X (M3-минимум, адаптация ScheduleList Сабантуя):
// баннер «Сейчас идёт / Далее» + статусы live/next/past у событий. Статусы
// считаются на клиенте после монтирования (тик раз в минуту) — сервер отдаёт
// нейтральную разметку, hydration-mismatch нет, ISR-staleness не влияет.

type Status = 'live' | 'next' | 'upcoming' | 'past'

type EventVisual = { src: string; alt: string }

function visualForEvent(event: FestivalEventItem): EventVisual {
  // Площадка и место — по общему правилу (`lib/venues.ts`): сырые поля тут
  // брать нельзя, иначе одно и то же событие называло бы своё место разными
  // способами (промт КАРМАНА #1036).
  const text = [event.title, event.summary, venueLabelOf(event)].filter(Boolean).join(' ').toLocaleLowerCase('ru')

  if (text.includes('фейерверк') || text.includes('дискотек') || text.includes('неонов')) {
    return { src: decorPath('fireworks.jpg'), alt: 'Фейерверк над вечерним праздником' }
  }
  if (text.includes('танц')) {
    return { src: decorPath('hero-fair.jpg'), alt: 'Народный танец на празднике' }
  }
  if (text.includes('куштымаш') || text.includes('этно') || text.includes('националь')) {
    return { src: decorPath('mari-ensemble.jpg'), alt: 'Фольклорный ансамбль в национальных костюмах' }
  }
  if (text.includes('мастер') || text.includes('ремес')) {
    return { src: decorPath('guides/crafts.webp'), alt: 'Скоморох приглашает в Город мастеров' }
  }
  if (text.includes('шеств') || text.includes('карнавал')) {
    return { src: decorPath('oa-03.jpg'), alt: 'Костюмированное шествие Ярмарки Казанской' }
  }
  if (text.includes('открыт') || text.includes('стадион') || text.includes('концерт')) {
    return { src: decorPath('oa-05.jpg'), alt: 'Открытие Ярмарки Казанской на главной сцене' }
  }
  return { src: decorPath('guides/program.webp'), alt: 'Скоморох показывает программу праздника' }
}

// Время и разбор даты — из `lib/datetime.ts`: раньше здесь стояли свои копии
// `Intl.DateTimeFormat` и `parse`, и правило «часы по Москве» было написано
// дважды (здесь и в `lib/venues.ts` для карты).

// Событие без endDate считаем идущим DEFAULT_DURATION_MS после старта,
// чтобы «Сейчас идёт» не пустовал между точечными пунктами афиши.
const DEFAULT_DURATION_MS = 60 * 60_000

/**
 * Живой режим программы.
 *
 * ⚠️ Форма события — из общего места (`lib/festivalEvent.ts` →
 * `FestivalEventItem`): раньше она была объявлена здесь своей копией, а ещё в
 * двух модулях, и копии разъезжались по мелочам (линза §2). Имени-второго-пути
 * нет: потребители берут форму у владельца.
 */
export function ProgramLive({ events }: { events: FestivalEventItem[] }) {
  const now = useNow(60_000)

  const statusById = useMemo(() => {
    const map = new Map<number | string, Status>()
    if (now === null) return map
    let nextId: number | string | null = null
    let nextStart = Infinity
    for (const e of events) {
      // Интервал — по общему правилу (`lib/datetime.ts` → `eventInterval`): конец
      // раньше начала — это не окончание, а его отсутствие (иначе событие
      // никогда не было бы «идёт сейчас»). То же правило — в группировке
      // афиши на карте, в разметке и в ВИДИМОМ интервале ниже.
      const interval = eventInterval(e.startDate, e.endDate)
      if (!interval) continue
      const start = interval.start
      const end = interval.end ?? start + DEFAULT_DURATION_MS
      if (start <= now && now <= end) {
        map.set(e.id, 'live')
      } else if (start > now) {
        map.set(e.id, 'upcoming')
        if (start < nextStart) {
          nextStart = start
          nextId = e.id
        }
      } else {
        map.set(e.id, 'past')
      }
    }
    if (nextId !== null) map.set(nextId, 'next')
    return map
  }, [events, now])

  // Live-режим включается только в окрестности дня X (±36 ч) — иначе бейджи
  // «далее» и баннер висели бы неделями до праздника. При отмене праздника
  // режим выключен совсем: «сейчас идёт» по несостоявшейся афише — ложь.
  const liveWindow =
    !FEST_CANCELLED &&
    now !== null &&
    events.some((e) => {
      const start = parseDateMs(e.startDate)
      return start !== null && Math.abs(start - now) < 36 * 60 * 60_000
    })
  const liveEvents = liveWindow ? events.filter((e) => statusById.get(e.id) === 'live') : []
  const nextEvent = (liveWindow && events.find((e) => statusById.get(e.id) === 'next')) || null
  const nextStartMs = nextEvent ? parseDateMs(nextEvent.startDate) : null
  // Площадка для баннера — по общему правилу (`lib/venues.ts` → `venueNameOf`).
  //
  // ⚠️ Раньше здесь стояло СЫРОЕ поле `nextEvent.venue`, а список событий под
  // баннером печатал нормализованную строку `venueLabelOf`. То есть одно и то
  // же событие на одной странице называло своё место двумя способами: площадка
  // из одних пробелов в баннере выглядела как «   », а место проведения (при
  // пустой площадке) не попадало вовсе — хотя в списке под баннером было видно
  // «Парк» (замер 03.12, промт КАРМАНА #1036).
  //
  // Баннер — компактная форма: площадка (без места проведения), как и была.
  const nextVenue = nextEvent ? venueNameOf(nextEvent) : ''

  return (
    <>
      {(liveEvents.length > 0 || nextEvent) && (
        <div className="now-banner" role="status" aria-live="polite">
          {liveEvents.length > 0 ? (
            <>
              <span className="now-banner__label">● Сейчас идёт</span>
              <span className="now-banner__body">{liveEvents.map((e) => e.title).join(' · ')}</span>
            </>
          ) : (
            <>
              <span className="now-banner__label now-banner__label--next">Далее</span>
              <span className="now-banner__body">
                {nextEvent!.title} — {nextStartMs === null ? '' : formatMoscowTime(new Date(nextStartMs))}
                {nextVenue ? ` · ${nextVenue}` : ''}
              </span>
            </>
          )}
        </div>
      )}

      <section className={`section section--tight${FEST_CANCELLED ? ' program--cancelled' : ''}`}>
        {events.map((e) => {
          const status = liveWindow ? statusById.get(e.id) : undefined
          const visual = visualForEvent(e)
          // Тот же интервал, что и в статусе: конец раньше начала — это не
          // окончание, а его отсутствие. Раньше здесь стоял СЫРОЙ `endDate`,
          // и событие печаталось как «11:00–10:00» (замер 03.12, промт
          // КАРМАНА #979) — то есть дефект, объявленный закрытым в #935, жил
          // там, где человек его читает.
          const interval = eventInterval(e.startDate, e.endDate)
          // Строка «где» — по НОРМАЛИЗОВАННЫМ частям (`venueLabelOf`), и
          // показывается по тому же правилу: пустая площадка из одних пробелов
          // не должна оставлять на странице пустой блок.
          const where = venueLabelOf(e)
          return (
            <div
              className={`event${status === 'live' ? ' is-live' : ''}${status === 'next' ? ' is-next' : ''}${status === 'past' ? ' is-past' : ''}`}
              key={e.id}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="event__image" src={visual.src} alt={visual.alt} loading="lazy" />
              <div className="event__content">
                <div className="when">
                  {interval ? interval.time : null} — {e.title}
                  {status === 'live' && <span className="status-badge status-badge--live">идёт сейчас</span>}
                  {status === 'next' && <span className="status-badge status-badge--next">далее</span>}
                </div>
                {where ? <div className="where">{where}</div> : null}
                {e.summary ? <p>{e.summary}</p> : null}
              </div>
            </div>
          )
        })}
      </section>
    </>
  )
}
