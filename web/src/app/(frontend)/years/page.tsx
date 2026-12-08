import type { Metadata } from 'next'
import Link from 'next/link'

import { yearPhotoPath } from '../../../lib/decorPhotos'
import { YEARS, yearsIndexDescription, yearsWithPage } from '../../../lib/years'
import { Hero } from '../_components/Hero'

// Описание страницы — из `lib/years.ts` (`yearsIndexDescription`): конец его
// («до «тема» NNNN года») выводится из данных летописи, а сама тема года не
// пишется тут руками (разбор #920). ВЫВОД ПОБАЙТНО прежний — это проверяет
// тест в `lib/site.test.ts`.
export const metadata: Metadata = {
  alternates: { canonical: '/years' },
  title: 'Как это было — темы ярмарки по годам',
  description: yearsIndexDescription(),
}

export default function YearsPage() {
  const withPage = new Set(yearsWithPage())
  return (
    <main className="page page--inner page--years">
      <Hero
        image="oa-01.jpg"
        kicker="Архив"
        title="Как это было"
        subtitle="Летопись карнавала по годам"
        decor="chronicle"
      />

      <div className="wrap page-shell">
        <div className="flourish" aria-hidden />

        <section className="section section--tight">
          <p className="lead">
            У карнавального шествия каждый год — своя тема. Костюмы не повторяются, делегации готовятся месяцами, а
            Король и Королева карнавала возглавляют колонну. Вот летопись, которую удалось восстановить по репортажам,
            архивам и пабликам района — у годов со стрелкой есть отдельная страница с подробностями и фотографиями.
          </p>

          <div className="year-cards">
            {YEARS.map((y) => {
              const hasPage = withPage.has(y.year)
              const thumb = y.photos[0]
              const body = (
                <>
                  {thumb ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img className="year-card__thumb" src={yearPhotoPath(thumb.src)} alt={thumb.alt} loading="lazy" />
                  ) : (
                    /* Год без фото: орнаментальная заставка вместо дыры (спека §4) */
                    <div className="year-card__ph" aria-hidden>
                      <span className="year-card__ph-year">{y.year}</span>
                    </div>
                  )}
                  <div className="year-card__body">
                    <div className="year-card__head">
                      <span className="year-card__year">{y.year}</span>
                      {y.date ? <span className="year-card__date">{y.date}</span> : null}
                    </div>
                    <div className="year-card__theme">{y.theme}</div>
                    {y.note ? <div className="year-card__note">{y.note}</div> : null}
                    {y.weak ? <div className="year-card__note">по неподтверждённым данным</div> : null}
                    {hasPage ? <div className="year-card__more">Подробнее →</div> : null}
                  </div>
                </>
              )
              return hasPage ? (
                <Link className="year-card year-card--link" href={`/years/${y.year}`} key={y.year}>
                  {body}
                </Link>
              ) : (
                <div className="year-card" key={y.year}>
                  {body}
                </div>
              )
            })}
          </div>

          <div className="notice">
            Помните темы 2017–2021 годов, сохранились афиши или фотографии? Напишите оргкомитету или в паблики района —
            поможем собрать полную летопись ярмарки.
          </div>
        </section>
      </div>
    </main>
  )
}
