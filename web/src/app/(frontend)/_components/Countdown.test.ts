import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi, afterEach } from 'vitest'

// Отсчёт до праздника — на клиенте, по часам из `useNow`.
// Рендерим с подставленными часами: серверный снимок `useNow` — это `null`
// (см. `lib/useNow.ts`), и до подписки компонент отдаёт пустой каркас, то
// есть на сервере до отсчёта не дойти.
//
// ⚠️ ЗАЧЕМ ТЕСТ (промт КАРМАНА #1419, замер 06.12). Отсчёт разбирал дату
// СВОИМ кодом: `new Date(startIso).getTime()`. На негодной дате это `NaN`, а
// `NaN <= 0` — это `false`, то есть ветка «праздник идёт / отсчёт кончился» не
// срабатывала, и компонент уходил в расчёт остатка:
//
//   days = Math.floor(NaN / 86_400_000)   → NaN
//
// На экране появлялось «NaN дней · NaN часов · NaN минут · NaN секунд» —
// то есть на главной странице сайта висел мусор. Молча: ни ошибки, ни записи
// в журнал.
//
// Теперь дату разбирает общий владелец (`lib/datetime.ts` → `parseDateMs`:
// «пустое и неразбираемое — это ОТСУТСТВИЕ даты»), и негодная дата означает
// «отсчёта нет», а не «NaN на главной».
//
// ⚠️ ГРАНИЦА НАЗВАНА ЧЕСТНО. `parseDateMs` — это РАЗБОР даты, а не проверка
// календаря: «2026-02-30» он разберёт как 2 марта (так умеет JavaScript).
// Несуществующая календарная дата ловится другим правилом проекта
// (`calendarDateExists`, владелец — `lib/datetime.ts`), а его негодность для
// даты праздники ловит тест `lib/site.test.ts`. Здесь закрыт «NaN».

const { NOW } = vi.hoisted(() => ({
  NOW: new Date('2026-07-25T08:00:00+03:00').getTime(),
}))

async function loadCountdown() {
  vi.resetModules()
  vi.doMock('../../../lib/useNow', () => ({ useNow: () => NOW }))
  const mod = await import('./Countdown')
  return (startIso: string): string =>
    renderToStaticMarkup(React.createElement(mod.Countdown, { startIso }))
}

afterEach(() => {
  vi.doUnmock('../../../lib/useNow')
})

describe('отсчёт до праздника', () => {
  // ⚠️ БЫЛО: на негодной дате отсчёт печатал «NaN» в каждом сегменте.
  it('неразбираемая дата — отсчёта нет, а не «NaN» на главной', async () => {
    const renderCountdown = await loadCountdown()
    const html = renderCountdown('вчера')

    expect(html).not.toContain('NaN')
    expect(html).toBe('')
  })

  it('пустая дата — отсчёта нет', async () => {
    const renderCountdown = await loadCountdown()
    const html = renderCountdown('')

    expect(html).not.toContain('NaN')
    expect(html).toBe('')
  })

  it('обычная дата — отсчёт прежний', async () => {
    const renderCountdown = await loadCountdown()
    const html = renderCountdown('2026-07-25T09:00:00+03:00')

    // До начала — час: «01» и «час».
    expect(html).toContain('01')
    expect(html).toContain('час')
    expect(html).not.toContain('NaN')
  })

  it('прошедшая больше суток дата — отсчёта нет (праздник кончился)', async () => {
    const renderCountdown = await loadCountdown()
    const html = renderCountdown('2026-07-23T08:00:00+03:00')

    // Начало прошло больше чем на сутки — блок исчезает совсем.
    expect(html).toBe('')
  })
})
