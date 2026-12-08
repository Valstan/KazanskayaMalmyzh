import type { ReactNode } from 'react'
import Link from 'next/link'
import React from 'react'

import { decorPath, type DecorFile } from '../../../lib/decorPhotos'

// Шапки страниц (лубок-редизайн, спека design/inbox/19июля2026).
// HomeHero — первый экран главной: «сначала информация, потом эмоция» —
// на десктопе фото под светлым градиентом слева, на мобайле фото-полоса
// сверху и светлая панель под ней. HeroPage — компактная фото-плашка
// внутренних страниц (замечание ChatGPT: не повторять огромный hero везде).

// Ссылка на источники фотографии — ОДНА разметка на обе шапки.
//
// ⚠️ БЫЛО ДВЕ КОПИИ (промт КАРМАНА #1161, замер 04.12): ссылка «фото ·
// источники ↗» была написана руками и в `HomeHero`, и в `Hero` —
// побайтно одинаковыми блоками в одном файле. Правка одной шапки оставляла
// другую старой: на главной и на внутренних страницах подпись разъезжалась
// (то же, что с телефонами оргкомитета — разбор #905).
//
// Рендер прежний: те же элементы, тот же текст, тот же класс.
function PhotoCreditLink() {
  return (
    <Link href="/istochniki-foto" className="hero__credit" aria-label="Источник фотографии">
      фото · источники ↗
    </Link>
  )
}

export function HomeHero({ image, children }: { image: DecorFile; children?: ReactNode }) {
  const bg = `url(${decorPath(image)})`
  return (
    <section className="hero hero--home" style={{ backgroundImage: bg }}>
      {/* Мобайл: та же фотография отдельной полосой над светлой панелью */}
      <div className="hero__photo-mobile" style={{ backgroundImage: bg }} aria-hidden />
      <div className="hero__inner">
        <div className="hero__content">{children}</div>
      </div>
      <PhotoCreditLink />
    </section>
  )
}

export function Hero({
  image,
  kicker,
  title,
  subtitle,
  decor = 'merchant',
  children,
}: {
  image: DecorFile
  kicker?: string
  title: string
  subtitle?: string
  decor?: 'merchant' | 'program' | 'map' | 'gallery' | 'chronicle'
  children?: ReactNode
}) {
  return (
    <section className={`hero hero--page hero--${decor}`} style={{ backgroundImage: `url(${decorPath(image)})` }}>
      <div className="hero__folk-border" aria-hidden />
      <div className="hero__inner">
        {kicker ? <p className="kicker">{kicker}</p> : null}
        <h1>{title}</h1>
        {subtitle ? <p className="hero__subtitle">{subtitle}</p> : null}
        {children}
      </div>
      <PhotoCreditLink />
    </section>
  )
}

// Фото в тексте с подписью.
export function Figure({
  image,
  alt,
  caption,
  float,
}: {
  image: DecorFile
  alt: string
  caption?: string
  float?: boolean
}) {
  return (
    <figure className={float ? 'figure figure--float-right' : 'figure'}>
      {/* Статический ассет — обычный <img> (не next/image): без оптимизации-рантайма,
          уже сжат sharp при сборке набора. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={decorPath(image)} alt={alt} loading="lazy" />
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  )
}
