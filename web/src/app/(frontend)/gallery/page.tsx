import type { Metadata } from 'next'
import Link from 'next/link'

import { Hero } from '../_components/Hero'
import { SourceLink } from '../_components/SourceLink'
import { galleryStories, uniqueCredits, creditKey } from '../../../lib/galleryPhotos'
import { findPublished } from '../../../lib/published'

// Альбомы приходят из БД — по той же причине, что на /program и /map (G203).
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  alternates: { canonical: '/gallery' },
  title: 'Галерея',
  description:
    'Фотографии Ярмарки Казанской в Малмыже историями: карнавальное шествие, сцена и открытие, Город мастеров, награждение — кадры разных лет.',
}

// Источники фотографий — тем же правилом, что и на /istochniki-foto: уникальные
// публикации по ССЫЛКЕ (общий хелпер `uniqueCredits`). Раньше источники
// схлопывались по подписи, и кадры из других постов одного паблика уезжали к
// чужому источнику (разбор #538).
export default async function GalleryPage() {
  // Альбомы — тем же путём, что афиша на /program и /map: published отбирает
  // один хелпер, отказ по базе виден в журнале, страница отдаёт заглушку.
  const albums = await findPublished<'gallery'>({ collection: 'gallery', sort: '-date', limit: 50 })

  const stories = galleryStories()

  return (
    <main className="page page--inner page--gallery">
      <Hero
        image="carousel.jpg"
        kicker="Фото и видео"
        title="Галерея"
        subtitle="Праздник в лицах и красках"
        decor="gallery"
      />

      <div className="wrap page-shell">
        <div className="flourish" aria-hidden />

        <section className="section section--tight">
          <p className="lead">
            Не по годам, а по событиям: шествие, сцена, мастера, награждение. Кадры из фотоархива оргкомитета и
            публикаций пабликов собраны в истории — год каждого снимка подписан.
          </p>
          <nav className="story-nav" aria-label="Истории галереи">
            {stories.map((s) => (
              <a key={s.slug} href={`#${s.slug}`}>
                {s.title} <span className="story-nav__count">{s.photos.length}</span>
              </a>
            ))}
          </nav>
        </section>

        {stories.map((s) => (
          <section className="section section--tight story" id={s.slug} key={s.slug}>
            <h2 className="story__title">
              {s.title} <span className="story__count">{s.photos.length} фото</span>
            </h2>
            <p className="story__lead">{s.lead}</p>
            <div className="photo-grid story__grid">
              {s.photos.map((p, i) => (
                <figure
                  key={p.src}
                  className={`photo-grid__item photo-grid__item--static${i === 0 ? ' photo-grid__item--lead' : ''}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.src} alt={p.alt} loading={i === 0 ? 'eager' : 'lazy'} />
                  <figcaption className="photo-grid__cap">
                    <span className="photo-grid__year">{p.year}</span> {p.caption}
                  </figcaption>
                </figure>
              ))}
            </div>
            <p className="muted story__credits">
              Фото:{' '}
              {uniqueCredits(s.photos).map((credit, i) => (
                <span key={creditKey(credit)}>
                  {i > 0 ? ' · ' : ''}
                  {/* Показ источника — общим компонентом (`_components/SourceLink.tsx`),
                      как и на остальных страницах с подписью источника. */}
                  <SourceLink credit={credit} rel="nofollow noopener noreferrer" />
                </span>
              ))}
              . Подробнее — <Link href="/istochniki-foto">источники фотографий</Link>.
            </p>
          </section>
        ))}

        {albums.length > 0 ? (
          <section className="section section--tight">
            <h2>Альбомы</h2>
            <div className="cards">
              {albums.map((a) => (
                <div className="card" key={a.id}>
                  <h3>{a.title}</h3>
                  {a.description ? <p>{a.description}</p> : null}
                </div>
              ))}
            </div>
          </section>
        ) : (
          <section className="section section--tight">
            <div className="notice">
              У вас есть фотографии с ярмарок прошлых лет? Мы собираем архив — напишите оргкомитету (телефоны внизу
              страницы).
            </div>
          </section>
        )}
      </div>
    </main>
  )
}
