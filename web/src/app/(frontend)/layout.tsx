import type { Metadata } from 'next'
import Link from 'next/link'
import React from 'react'
import { Yeseva_One, Nunito_Sans, PT_Sans } from 'next/font/google'

import { decorPath } from '../../lib/decorPhotos'
import { SITE_URL, SITE_NAME, FEST_DATE_HUMAN, FEST_DATE_HUMAN_PREP, FEST_DATE_SHORT, FEST_DATE_WEEKDAY, FEST_CANCELLED, NEXT_FEST_YEAR, ORG_PHONE_CARNIVAL, ORG_PHONE_TRADE } from '../../lib/site'
import { CancelBanner } from './_components/CancelNotice'
import { Metrika } from './_components/Metrika'
import { MetrikaInformer } from './_components/MetrikaInformer'
import { SiteNav } from './_components/SiteNav'
import './globals.css'
import './festive.css'

// Шрифты темы «Ярмарочный лубок» (спека design/inbox/19июля2026): декоративный
// дисплей только для крупных заголовков + спокойные читаемые гротески интерфейса.
const display = Yeseva_One({ subsets: ['cyrillic', 'latin'], weight: '400', variable: '--font-display', display: 'swap' })
const heading = Nunito_Sans({ subsets: ['cyrillic', 'latin'], weight: ['600', '700', '800'], variable: '--font-heading', display: 'swap' })
const body = PT_Sans({ subsets: ['cyrillic', 'latin'], weight: ['400', '700'], variable: '--font-body', display: 'swap' })

// Пока праздник отменён, титул и описания говорят об этом прямо: выдача
// поисковиков — первое место, где человек проверяет «а состоится ли».
// Дата — из `lib/site.ts` (FEST_DATE_ISO — единственный источник), а не литералом:
// копии даты в текстах разъезжались при возврате праздника (разбор #538).
const TITLE = FEST_CANCELLED ? `${SITE_NAME} — вспоминаем ярмарку и ждём ${NEXT_FEST_YEAR} год` : `${SITE_NAME} — ${FEST_DATE_SHORT}`
const DESCRIPTION = FEST_CANCELLED
  ? `История и фотолетопись Ярмарки Казанской, атмосфера Малмыжа и идеи для поездки на два-три дня. Ждём новостей о празднике ${NEXT_FEST_YEAR} года.`
  : `Ярмарка Казанская — главный праздник Малмыжского района: карнавальное шествие, Город мастеров, Этногород, торговые ряды. ${FEST_DATE_WEEKDAY.cap} ${FEST_DATE_SHORT}, Малмыж.`

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: TITLE,
    template: `%s — ${SITE_NAME}`,
  },
  description: DESCRIPTION,
  openGraph: {
    title: TITLE,
    description: FEST_CANCELLED
      ? `Вспоминаем прошлые ярмарки, открываем Малмыжский район и ждём ${NEXT_FEST_YEAR} год.`
      : `Карнавальное шествие, Город мастеров, Этногород, торговые ряды и фейерверк. Малмыж, ${FEST_DATE_SHORT}.`,
    url: SITE_URL,
    locale: 'ru_RU',
    type: 'website',
    // og:image не было вовсе — репосты уходили слепыми (вскрытие 08.10).
    // Берём вневременное шествие у собора, а не афишу с несостоявшейся датой.
    // twitter:image Next доклеит сам из openGraph.images.
    images: [{ url: decorPath('oa-03.jpg') }],
  },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" className={`${display.variable} ${heading.variable} ${body.variable}`}>
      <body>
        <header className="site-header">
          <div className="wrap site-header__inner">
            <Link href="/" className="brand" aria-label="Ярмарка Казанская — на главную">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="brand__logo" src={decorPath('logo.png')} alt="" width={44} height={54} />
              <span className="brand__text">Ярмарка&nbsp;Казанская</span>
            </Link>
            <SiteNav />
          </div>
          <div className="ornament" aria-hidden />
        </header>

        {FEST_CANCELLED && <CancelBanner />}

        {children}

        <footer className="site-footer">
          <div className="ornament ornament--gold" aria-hidden />
          <div className="wrap site-footer__inner">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="site-footer__logo" src={decorPath('logo.png')} alt="Логотип Ярмарки Казанской" width={96} height={118} />
            <p className="site-footer__brand">Ярмарка&nbsp;Казанская</p>
            <p>
              {FEST_CANCELLED ? (
                <>
                  г. Малмыж, Кировская область. Ярмарка {FEST_DATE_HUMAN_PREP} не состоялась;
                  ждём новостей о {NEXT_FEST_YEAR} годе.
                </>
              ) : (
                <>
                  {FEST_DATE_HUMAN} · г. Малмыж, Кировская область. С девяти утра субботы — до утра
                  воскресенья.
                </>
              )}
            </p>
            <p>
              Оргкомитет: карнавал и ремесленники — <a href={`tel:${ORG_PHONE_CARNIVAL.tel}`}>{ORG_PHONE_CARNIVAL.label}</a>,
              торговля — <a href={`tel:${ORG_PHONE_TRADE.tel}`}>{ORG_PHONE_TRADE.label}</a>.
            </p>
            <p className="site-footer__links">
              <Link href="/istochniki-foto">Источники фотографий</Link>
              <Link href="/privacy">Конфиденциальность</Link>
            </p>
            <p>
              Разработка —{' '}
              <a
                href="https://xn--80adkmnnb2b.xn--80adkdyec4j.xn--p1ai/"
                rel="author"
              >
                Валентин Савиных
              </a>
            </p>
            <div className="site-footer__counters" aria-label="Посещаемость сайта">
              <MetrikaInformer />
            </div>
          </div>
        </footer>
        <Metrika />
      </body>
    </html>
  )
}
