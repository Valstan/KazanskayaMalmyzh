import type { Metadata } from 'next'
import Image from 'next/image'

import { decorPath } from '../../../lib/decorPhotos'
import { findGlobal, findPublishedEvents } from '../../../lib/published'
import { mapPointPublicLabel } from '../../../lib/mapPoints'
import { FEST_CANCELLED, FEST_CANCEL_LEAD, FEST_CANCEL_NOTE, FEST_DATE_SHORT, FEST_DATE_YEAR } from '../../../lib/site'
import { groupByVenue, type VenueGroup } from '../../../lib/venues'
import { CancelPlate } from '../_components/CancelNotice'
import { Hero } from '../_components/Hero'
import { VenueIcon } from '../_components/VenueIcon'

// Площадки и глобал festival-map читаются из БД — пререндер на пустой базе CI
// дал бы «расписание по площадкам временно недоступно» до первой ревалидации (G203).
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  alternates: { canonical: '/map' },
  title: 'Карта праздника',
  description: FEST_CANCELLED
    ? `${FEST_CANCEL_LEAD} ${FEST_CANCEL_NOTE} Ниже — площадки, сцены и маршрут шествия, как они планировались.`
    : `Карта Ярмарки Казанской: площадки, сцены, маршрут карнавального шествия, торговые ряды. Малмыж, ${FEST_DATE_SHORT}.`,
}

export default async function MapPage() {
  const map = await findGlobal('festival-map')
  const intro = map?.intro ?? null
  const points = (map?.points ?? []).map((p) => ({
    label: p.label,
    type: p.type,
    note: p.note,
  }))
  const planUrl =
    map?.planImage && typeof map.planImage === 'object' && map.planImage.url ? map.planImage.url : null

  // Площадки — из опубликованной афиши, тем же хелпером, что и на /program.
  const events = await findPublishedEvents()
  const venues: VenueGroup[] = groupByVenue(events)

  return (
    <main className="page page--inner page--map">
      <Hero
        image="malmyzh-street.jpg"
        kicker="Где что"
        title="Карта праздника"
        subtitle="Площадки, сцены и маршрут шествия"
        decor="map"
      />

      <div className="wrap page-shell">
        <div className="flourish" aria-hidden />

        <section className="section section--tight">
          {FEST_CANCELLED && (
            <CancelPlate>
              {FEST_CANCEL_LEAD} Площадки и маршрут ниже — планы {FEST_DATE_YEAR} года, они не будут развёрнуты.{' '}
              {FEST_CANCEL_NOTE}
            </CancelPlate>
          )}

          {intro ? <p className="lead">{intro}</p> : null}

          {planUrl ? (
            <p>
              <Image
                src={planUrl}
                alt="План территории праздника"
                width={1600}
                height={1100}
                style={{ width: '100%', height: 'auto', borderRadius: 12 }}
              />
            </p>
          ) : null}

          {venues.length > 0 ? (
            <>
              <h2>Площадки праздника</h2>
              <p>
                {FEST_CANCELLED
                  ? `Праздник разворачивается в центре города: в городском парке и сквере, на центральных улицах, на стадионе и в РЦКД. Ниже — как это планировалось в ${FEST_DATE_YEAR} году; в силу расписание не вступит.`
                  : 'Всё происходит в центре города: в городском парке и сквере, на центральных улицах, на стадионе и в РЦКД. Вот что и во сколько идёт на каждой площадке.'}
              </p>
              <div className="venues">
                {venues.map((v) => (
                  <div className="venue" key={v.name}>
                    <h3 className="venue__title">
                      {v.icon ? <VenueIcon kind={v.icon} className="venue__icon" /> : null}
                      <span>{v.name}</span>
                    </h3>
                    <ul className="venue__list">
                      {v.items.map((it, i) => (
                        <li key={i}>
                          <span className="venue__time">{it.time}</span> {it.title}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="lead">
              Расписание по площадкам временно недоступно — смотрите <a href="/program">программу праздника</a>.
            </p>
          )}

          {points.length > 0 ? (
            <>
              <h2>Объекты на территории</h2>
              <ul>
                {points.map((p, i) => {
                  // Подпись типа — из общего источника (`lib/mapPoints.ts`).
                  // Пустая подпись (тип «Другое», неизвестный тип) — это
                  // «ничего не дописывать», как было раньше.
                  const typeLabel = p.type ? mapPointPublicLabel(p.type) : ''
                  return (
                    <li key={i}>
                      <strong>{p.label}</strong>
                      {typeLabel ? ` — ${typeLabel}` : ''}
                      {p.note ? ` (${p.note})` : ''}
                    </li>
                  )
                })}
              </ul>
            </>
          ) : null}

          <h2>Маршрут карнавального шествия</h2>
          <p>
            Традиционный маршрут: от Центра культуры и досуга по улице Чернышевского → Комсомольская → Урицкого → Ленина
            → Карла Маркса → стадион.
          </p>
          <figure className="figure content-guide">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={decorPath('guides/map.webp')} alt="Скоморох показывает гостям маршрут по Малмыжу" loading="lazy" />
            <figcaption>Скоморох подсказывает: все главные площадки находятся в центре и доступны пешком.</figcaption>
          </figure>
          <div className="notice notice--important">
            В день праздника центр Малмыжа перекрыт для автомобилей. Парковки — на подъездах к центру; учитывайте это,
            если едете из другого города.
          </div>
        </section>
      </div>
    </main>
  )
}
