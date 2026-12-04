import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { FACT_KEYS, FACT_SPECS, type FactSpec } from '../../../../lib/facts'

import { EditFact, ProfileFacts, type ProfileFactView } from './ProfileFacts'

// Роутер Next нужен только для `router.refresh()` после сохранения; серверный
// рендер вне приложения его не даёт — подменяем пустыми действиями.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}))

// Форма «мои данные» — правило «правка факта» и «одна разметка поля».
//
// ⚠️ ЧТО ЗДЕСЯ ЛОВИМ (промт КАРМАНА #1161, замер 04.12).
//
// Форма правки факта открывалась ПУСТОЙ: `EditFact` начинала состояние с
// `useState('')`, а само текущее значение факта до формы не доходило — в вид
// факта уходила только подпись словами (`valueLabel`). То есть человек,
// нажавший «изменить», не видел своего ответа и должен был вводить его
// заново с нуля; для выбора из списка это значило «выбрать заново то же
// самое», а кнопка «Сохранить» оставалась заблокированной, пока значение
// пустое.
//
// Рендер серверный — как в `ProgramLive.test.ts`: тот же приём «видимый вывод
// проверяем рендером, а не копией правила».

const CHOICE: FactSpec = {
  key: 'benefit_category',
  label: 'Есть ли у вас льготная категория?',
  hint: 'Отвечаем по-разному, поэтому и спрашиваем.',
  type: 'choice',
  options: [
    { value: 'none', label: 'Нет' },
    { value: 'veteran', label: 'Ветеран' },
  ],
}

const NUMBER: FactSpec = {
  key: 'children_count',
  label: 'Сколько у вас детей до 18 лет?',
  hint: 'Чтобы предложить то, что семье, а не всем подряд.',
  type: 'number',
  min: 0,
  max: 20,
}

const render = (element: React.ReactElement): string => renderToStaticMarkup(element)

const EXISTING: ProfileFactView[] = [
  { key: 'benefit_category', value: 'veteran', valueLabel: 'Ветеран', provenance: 'по вашим данным' },
  { key: 'children_count', value: '3', valueLabel: '3', provenance: 'по вашим данным' },
]

describe('правка факта: форма начинается с текущего значения', () => {
  it('выбор из списка — текущий вариант выбран, а не «— выберите —»', () => {
    const html = render(
      React.createElement(EditFact, {
        question: CHOICE,
        value: 'veteran',
        onSave: () => {},
        onCancel: () => {},
      }),
    )
    expect(html).toContain('value="veteran"')
    expect(html).toMatch(/value="veteran"[^>]*selected/)
  })

  it('число — текущее значение стоит в поле, а не пустое', () => {
    const html = render(
      React.createElement(EditFact, {
        question: NUMBER,
        value: '3',
        onSave: () => {},
        onCancel: () => {},
      }),
    )
    expect(html).toContain('value="3"')
  })

  it('без значения (факта ещё нет) — форма пустая, как прежде', () => {
    const html = render(
      React.createElement(EditFact, {
        question: CHOICE,
        value: '',
        onSave: () => {},
        onCancel: () => {},
      }),
    )
    expect(html).toContain('value=""')
  })
})

describe('форма профиля', () => {
  it('уже сказанное показывается словами, как прежде', () => {
    const html = render(
      React.createElement(ProfileFacts, {
        questions: [CHOICE, NUMBER],
        existing: EXISTING,
      }),
    )
    expect(html).toContain('Ветеран')
    expect(html).toContain('по вашим данным')
  })

  it('заданный факт не спрашивается заново — «спросить один раз»', () => {
    const html = render(
      React.createElement(ProfileFacts, {
        questions: [CHOICE, NUMBER],
        existing: EXISTING,
      }),
    )
    // Оба вопроса закрыты — блока «Что ещё не сказано» быть не должно.
    expect(html).not.toContain('Что ещё не сказано')
  })
})

describe('СТОРОЖ: разметка поля вопроса — в одном месте', () => {
  // ⚠️ БЫЛО: `<select>`/`<input>` вопроса были написаны руками ДВАЖДЫ — в
  // форме недостающих вопросов и в форме правки. Правка одного места
  // оставляла второе старое: например, добавление третьего типа вопроса
  // показало бы его в одной форме и не показало в другой.
  it('метка пустого варианта встречается в файле ровно один раз', () => {
    const text = readFileSync(join(process.cwd(), 'src/app/(frontend)/profile/_components/ProfileFacts.tsx'), 'utf8')
    const occurrences = text.split('— выберите —').length - 1
    expect(occurrences).toBe(1)
  })
})

describe('СТОРОЖ: тип вопроса — один (реестр, а не своя копия)', () => {
  // ⚠️ БЫЛО (промт КАРМАНА #1173): тип вопроса был объявлен в компоненте
  // заново (`ProfileQuestion` — те же поля, что `FactSpec` в реестре
  // `lib/facts.ts`), а страница профиля пересобирала вопрос руками из реестра.
  // Расхождение молчаливое: новое поле в реестре не дошло бы до формы.
  //
  // Теперь тип — один, из реестра. Сторож проверяет и тип, и то, что страница
  // отдаёт компоненту реестр как есть (без ручной пересборки полей).
  const COMPONENT = 'src/app/(frontend)/profile/_components/ProfileFacts.tsx'
  const PAGE = 'src/app/(frontend)/profile/page.tsx'

  it('своей копии типа вопроса в компоненте нет', () => {
    const text = readFileSync(join(process.cwd(), COMPONENT), 'utf8')
    expect(text).toContain('type FactSpec')
    expect(text).not.toContain('type ProfileQuestion')
  })

  it('страница профиля берёт вопросы из реестра как есть', () => {
    const text = readFileSync(join(process.cwd(), PAGE), 'utf8')
    expect(text).toContain('FACT_KEYS.map((key) => FACT_SPECS[key])')
    // Ручной перебор полей реестра — больше не нужен.
    expect(text).not.toMatch(/spec\.label|spec\.hint|spec\.type/)
  })
})

describe('вопросы из реестра: видимый вывод побайтно прежний', () => {
  // ⚠️ Сведение вопроса к реестру не должно сдвинуть ни на байт то, что
  // человек видит в форме. Ниже — «как было»: ручная пересборка вопроса из
  // реестра, поле за полем (снята дословно из `profile/page.tsx` до правки).
  const legacyQuestions = FACT_KEYS.map((key) => {
    const spec = FACT_SPECS[key]
    return {
      key,
      label: spec.label,
      hint: spec.hint,
      type: spec.type,
      ...(spec.options ? { options: spec.options } : {}),
      ...(spec.min !== undefined ? { min: spec.min } : {}),
      ...(spec.max !== undefined ? { max: spec.max } : {}),
    }
  })

  it('форма с вопросами из реестра — тот же HTML, что с ручной сборкой', () => {
    const legacy = render(
      React.createElement(ProfileFacts, { questions: legacyQuestions, existing: [] }),
    )
    const current = render(
      React.createElement(ProfileFacts, {
        questions: FACT_KEYS.map((key) => FACT_SPECS[key]),
        existing: [],
      }),
    )
    expect(current).toBe(legacy)
  })
})
