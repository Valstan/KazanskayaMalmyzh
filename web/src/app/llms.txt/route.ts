import {
  SITE_URL,
  SITE_NAME,
  FEST_DATE_HUMAN_PREP,
  FEST_DATE_SHORT,
  FEST_DATE_YEAR,
  FEST_THEME,
  FEST_CANCELLED,
  FEST_CANCEL_LEAD,
  FEST_CANCEL_NOTE,
  FEST_CANCEL_ANNOUNCED,
  NEXT_FEST_YEAR,
  ORG_PHONE_CARNIVAL,
  ORG_PHONE_TRADE,
  phoneLabelAscii,
} from '../../lib/site'

export const dynamic = 'force-static'

// /llms.txt — машиночитаемая сводка сайта для AI-агентов (pool #051).
export function GET(): Response {
  // Статус праздника — первым абзацем: агент, пересказывающий сайт, не должен
  // выдать отменённое событие за предстоящее.
  const status = FEST_CANCELLED
    ? `> ТЕКУЩИЙ СТАТУС: ${FEST_CANCEL_LEAD} ${FEST_CANCEL_NOTE}
> Решение о ${FEST_DATE_YEAR} годе объявлено ${FEST_CANCEL_ANNOUNCED}. Дата ярмарки ${NEXT_FEST_YEAR} года пока не объявлена.
> Главная страница сейчас посвящена памяти о прошлых ярмарках и поездке в Малмыжский район.`
    : `> Праздник пройдёт ${FEST_DATE_HUMAN_PREP}. Тема карнавального
> шествия ${FEST_DATE_YEAR} года — ${FEST_THEME}, к 90-летию Кировской области.`

  const body = `# ${SITE_NAME}

> Официальный сайт регионального праздника «Ярмарка Казанская» в городе Малмыж
> Кировской области.
${status}

Ярмарка Казанская — возрождённый в 1992 году престольный праздник Явления
Казанской иконы Божьей Матери; сегодня — крупнейшее событие юго-востока
Кировской области с костюмированным карнавальным шествием,
«Городом мастеров», национальными подворьями «Этнопарка» и торговой ярмаркой.

## Разделы

- [Главная](${SITE_URL}/): воспоминания о ярмарке, фотолетопись и идеи для поездки в Малмыж на два-три дня
- [Программа праздника](${SITE_URL}/program): ${FEST_CANCELLED ? `архив несостоявшейся программы ${FEST_DATE_SHORT}` : `расписание дня ${FEST_DATE_SHORT}`}
- [История праздника](${SITE_URL}/history): от престольного праздника до карнавала
- [Как это было](${SITE_URL}/years): темы карнавала по годам
- [Карта праздника](${SITE_URL}/map): площадки и навигация
- [Галерея](${SITE_URL}/gallery): фотоархив оргкомитета
- [Источники фотографий](${SITE_URL}/istochniki-foto): атрибуция изображений

## Контакты

Оргкомитет: карнавал и ремесленники — ${phoneLabelAscii(ORG_PHONE_CARNIVAL.label)}, торговля — ${phoneLabelAscii(ORG_PHONE_TRADE.label)}.
`
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  })
}
