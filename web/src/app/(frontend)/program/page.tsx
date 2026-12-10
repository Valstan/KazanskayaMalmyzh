import type { Metadata } from 'next'

import { festivalJsonLd, jsonLdScript, programFaq, programFaqJsonLd } from '../../../lib/seo'
import { findPublishedEvents } from '../../../lib/published'
import type { FestivalEventItem } from '../../../lib/festivalEvent'
import { VK_SOURCE_RCKD } from '../../../lib/photoSources'
import { FEST_AFISHA_SOURCE_URL, FEST_CANCELLED, FEST_CANCEL_LEAD, FEST_CANCEL_NOTE, FEST_DATE_SHORT, FEST_DATE_YEAR, FEST_THEME } from '../../../lib/site'
import { decorPath } from '../../../lib/decorPhotos'
import { Hero, Figure } from '../_components/Hero'
import { CancelPlate } from '../_components/CancelNotice'
import { ProgramLive } from '../_components/ProgramLive'

// Страница читает афишу из БД, а сборка идёт в CI против пустой эфемерной базы
// (G20 — бокс не тянет next build). С `revalidate` в пререндер попадал бы каркас
// «расписание временно недоступно», и первые посетители после деплоя видели бы
// именно его: ISR отдаёт протухший ответ, а ревалидацию лишь запускает — на
// редком трафике окно пустоты растягивается далеко за 60 секунд (G203).
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  alternates: { canonical: '/program' },
  title: 'Программа праздника',
  description: FEST_CANCELLED
    ? `${FEST_CANCEL_LEAD} ${FEST_CANCEL_NOTE} Ниже сохранена планировавшаяся программа ${FEST_DATE_YEAR} года: шествие, Город мастеров, Этногород, сцена и фейерверк.`
    : `Программа Ярмарки Казанской — ${FEST_DATE_YEAR}: карнавальное шествие, Город мастеров, Этногород, сцена, торговые ряды и фейерверк. ${FEST_DATE_SHORT}, Малмыж.`,
}

export default async function ProgramPage() {
  // Афиша — тем же путём, что и остальные публичные страницы: published
  // отбирает один хелпер (`lib/published.ts`), отказ по базе виден в журнале,
  // а страница отдаёт заглушку (пустая БД в CI).
  const events: FestivalEventItem[] = await findPublishedEvents()

  // JSON-LD #051: Festival c subEvent из опубликованной афиши + FAQ (ответы
  // дублируют видимый контент страницы).
  const jsonLd = festivalJsonLd(events)

  return (
    <main className="page page--inner page--program">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(jsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(programFaqJsonLd) }} />

      <Hero
        image="hero-fair.jpg"
        kicker={FEST_CANCELLED ? `${FEST_DATE_SHORT} — отменено` : FEST_DATE_SHORT}
        title="Программа праздника"
        subtitle={
          FEST_CANCELLED
            ? 'Праздник отменён — ниже сохранена планировавшаяся программа'
            : 'От утреннего шествия до ночного фейерверка'
        }
        decor="program"
      />

      <div className="wrap page-shell">
        <div className="flourish" aria-hidden />

        {FEST_CANCELLED && (
          <CancelPlate>
            {FEST_CANCEL_LEAD} Ни один из пунктов ниже не состоится — расписание оставлено как память о
            планах {FEST_DATE_YEAR} года. {FEST_CANCEL_NOTE}
          </CancelPlate>
        )}

        {events.length > 0 ? (
          <ProgramLive events={events} />
        ) : (
          <section className="section section--tight">
            <p className="lead">
              Расписание по часам временно недоступно — смотрите официальную афишу ниже. А устроен праздник из года в
              год так:
            </p>
            <ul>
              <li>
                <strong>Утро</strong> — открытие, «Город мастеров» и «Этногород» начинают работу, торговые ряды.
              </li>
              <li>
                {/* Тема — из `lib/site.ts` (`FEST_THEME`): раньше она была написана
                    здесь литералом, и тема года жила в трёх местах (см. разбор
                    #920). ВЫВОД ПОБАЙТНО прежний: `FEST_THEME` — это та же строка
                    в кавычках-ёлочках. */}
                <strong>День</strong> — карнавальное шествие по теме года {FEST_THEME} через центр
                города к стадиону, представления на стадионе.
              </li>
              <li>
                <strong>Вторая половина дня</strong> — конкурсы ремёсел и национальных подворий, «Куштымаш», концерты.
              </li>
              <li>
                <strong>Вечер и ночь</strong> — вечерняя программа, дискотека и фейерверк; праздник длится до утра
                воскресенья.
              </li>
            </ul>
            <Figure
              image="fireworks.jpg"
              alt="Праздничный фейерверк в ночном небе"
              caption="Финал праздника — фейерверк над Малмыжем"
            />
            <div className="notice">
              {FEST_CANCELLED
                ? `Так праздник был устроен из года в год. В ${FEST_DATE_YEAR} году он отменён — о новой дате сообщим на сайте.`
                : 'Праздник начинается в 9 утра субботы. Центр города в этот день перекрыт для автотранспорта — планируйте дорогу заранее.'}
            </div>
          </section>
        )}

        {/* Официальная афиша оргкомитета — вторична к таймлайну (лубок-редизайн):
            «официальный документ», а не носитель программы. */}
        <section className="section section--tight">
          <h2>Официальная афиша</h2>
          <figure className="poster">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={decorPath('afisha-2026.jpg')}
              alt="Официальная афиша Ярмарки Казанской — 25 июля 2026, Малмыж: программа праздника от «Города мастеров» до ночной дискотеки"
              width={853}
              height={1280}
              loading="lazy"
            />
            <figcaption>
              {/* Афиша — яркий официальный документ; без пометки её легко принять за действующую */}
              {FEST_CANCELLED ? 'Официальная афиша 2026 года — праздник отменён, афиша не действует' : 'Официальная афиша праздника'}{' '}
              ·{' '}
              <a href={FEST_AFISHA_SOURCE_URL} rel="noopener noreferrer" target="_blank">
                {/* Подпись источника — у владельца (`lib/photoSources.ts` →
                    `VK_SOURCE_RCKD`), а не строкой здесь: копия подписи была
                    написана руками в JSX-тексте, а сторож «подпись паблика не
                    пишется руками» знал только форму строкового литерала и
                    потому её не видел (промт КАРМАНА #0, замер 10.12). */}
                {`источник: ${VK_SOURCE_RCKD}`}
              </a>
            </figcaption>
          </figure>
        </section>

        {/* Видимый дубль FAQ-разметки (#051): Google требует, чтобы ответы FAQPage
            были на странице, а не только в JSON-LD. <details> — контент в DOM.
            Список вопросов и ответов — один (`lib/seo.ts`), поэтому видимый блок и
            разметка не могут разойтись; раньше они расходились по правилу отмены
            праздника (в FAQ оставалось обещание бесплатного входа). */}
        <section className="section section--tight">
          <h2>Частые вопросы</h2>
          <div className="faq">
            {programFaq.map((item, index) => (
              <details className="faq__item" key={item.question} open={index === 0}>
                <summary>{item.question}</summary>
                <p className="faq__answer">
                  {item.answer.map((chunk) =>
                    'text' in chunk ? (
                      chunk.text
                    ) : (
                      <a
                        key={chunk.phone.tel}
                        href={`tel:${chunk.phone.tel}`}
                      >
                        {chunk.phone.label}
                      </a>
                    ),
                  )}
                </p>
              </details>
            ))}
          </div>
        </section>
      </div>
    </main>
  )
}
