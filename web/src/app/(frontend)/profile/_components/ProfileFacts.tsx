'use client'

import { useRouter } from 'next/navigation'
import React, { useState } from 'react'

import { missingFactKeys } from '../../../../lib/facts'
import { deleteProfileOutcome } from '../../../../lib/profile'

// Форма «мои данные» (пилот #386, D-178).
//
// Правило, ради которого всё затевалось: **спросить один раз**. В форме
// показываются только те вопросы, на которые человек ещё не ответил. То, что
// уже записано, лежит рядом отдельной строкой — и переспрашивается только по
// явному «изменить», а не само.
//
// Значение «по вашим данным» показываем честно: это заявление человека, а не
// подтверждённый факт, и подтвердить его может только источник (документ,
// ведомство) — на сайте этого пока нет.
//
// ⚠️ Список недостающих вопросов берётся из `lib/facts.ts` (`missingFactKeys`) —
// это каноническое правило «спросить один раз». Раньше оно было написано в
// компоненте заново, а функция из реестра вопросов не звалась ниоткуда, кроме
// тестов: две копии одного правила разъезжаются при первой же правке реестра.

export type ProfileFactView = {
  key: string
  /**
   * Значение как в базе — его показывает поле правки.
   *
   * ⚠️ Раньше его здесь не было, и это была поломка (промт КАРМАНА #1161,
   * замер 04.12): в форму правки доходила только подпись словами
   * (`valueLabel`), а само значение терялось по дороге. Форма открывалась
   * пустой — человек нажимал «изменить» и не видел своего ответа, а кнопка
   * «Сохранить» оставалась заблокированной, пока значение пустое. Для выбора
   * из списка это значило «выбрать заново то же самое».
   */
  value: string
  valueLabel: string
  provenance: string
}

export type ProfileQuestion = {
  key: string
  label: string
  hint: string
  type: 'choice' | 'number'
  options?: { value: string; label: string }[]
  min?: number
  max?: number
}

/**
 * Поле вопроса — ОДНА разметка на обе формы.
 *
 * ⚠️ БЫЛО ДВЕ КОПИИ (промт КАРМАНА #1161, замер 04.12). `<select>`/`<input>`
 * вопроса были написаны руками и в форме недостающих вопросов, и в форме
 * правки — побайтно одинаковые блоки в двух местах одного файла. Правка
 * одного места оставляла второе старое: например, третий тип вопроса
 * показался бы в одной форме и не показался в другой.
 *
 * Рендер прежний: те же элементы, те же атрибуты, тот же порядок.
 */
function FactField({
  question,
  value,
  onChange,
}: {
  question: ProfileQuestion
  value: string
  onChange: (v: string) => void
}) {
  return question.type === 'choice' ? (
    <select aria-label={question.label} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">— выберите —</option>
      {question.options?.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ) : (
    <input
      type="number"
      inputMode="numeric"
      min={question.min}
      max={question.max}
      aria-label={question.label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

export function ProfileFacts({
  questions,
  existing,
}: {
  questions: ProfileQuestion[]
  existing: ProfileFactView[]
}) {
  const router = useRouter()
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'saving' | { error: string }>('idle')

  // «Спросить один раз»: недостающие вопросы — из канонического реестра.
  const missingKeys = new Set<string>(
    missingFactKeys(existing.map((fact) => ({ factKey: fact.key }))),
  )
  const missing = questions.filter((question) => missingKeys.has(question.key))

  const save = async (key: string, value: string) => {
    if (state === 'saving') return
    setState('saving')
    try {
      const res = await fetch('/api/profile/facts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key, value }),
      })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        setState({ error: data?.error ?? 'Не получилось сохранить — попробуйте ещё раз.' })
        return
      }
      setState('idle')
      setAnswers((prev) => ({ ...prev, [key]: '' }))
      setEditing(null)
      router.refresh()
    } catch {
      setState({ error: 'Не получилось сохранить — проверьте соединение.' })
    }
  }

  const removeProfile = async () => {
    // Подтверждение — здесь, а не на сервере: удаление профиля необратимо, и
    // «случайно нажал» — это нормальный сценарий, а не редкий.
    if (!window.confirm('Удалить профиль вместе с указанными данными? Это необратимо.')) return
    setState('saving')
    try {
      const res = await fetch('/api/profile/delete', { method: 'POST' })
      // Ответ сервера ОБЯЗАТЕЛЕН: раньше он не проверялся, и отказ (401 или 500)
      // выглядел на странице как «профиль удалён» — а данные оставались.
      const outcome = deleteProfileOutcome(res.status)
      if (!outcome.deleted) {
        setState({ error: outcome.error })
        return
      }
      router.push('/')
      router.refresh()
    } catch {
      setState({ error: 'Не получилось удалить профиль — проверьте соединение.' })
    }
  }

  return (
    <div>
      {missing.length > 0 && (
        <section>
          <h2>Что ещё не сказано</h2>
          <p className="lead">
            Спрашиваем один раз: ответив, вы больше не увидите этот вопрос. Менять ответ можно в
            любой момент — кнопкой «изменить» рядом с ним.
          </p>
          {missing.map((question) => (
            <div key={question.key}>
              <p className="profile-facts__label">{question.label}</p>
              <p className="profile-facts__hint">{question.hint}</p>
              <div className="profile-facts__row">
                <FactField
                  question={question}
                  value={answers[question.key] ?? ''}
                  onChange={(v) => setAnswers((prev) => ({ ...prev, [question.key]: v }))}
                />
                <button
                  type="button"
                  className="btn btn--gold"
                  disabled={state === 'saving' || !(answers[question.key] ?? '')}
                  onClick={() => save(question.key, answers[question.key] ?? '')}
                >
                  {state === 'saving' ? 'Сохраняем…' : 'Сохранить'}
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {existing.length > 0 && (
        <section>
          <h2>Что вы уже сказали</h2>
          <ul>
            {existing.map((fact) => {
              const question = questions.find((q) => q.key === fact.key)
              return (
                <li key={fact.key}>
                  <strong>{question?.label ?? fact.key}</strong>: {fact.valueLabel}{' '}
                  <em>({fact.provenance})</em>{' '}
                  {editing === fact.key && question ? (
                    <EditFact
                      question={question}
                      value={fact.value}
                      onSave={(value) => save(fact.key, value)}
                      onCancel={() => setEditing(null)}
                    />
                  ) : (
                    <button type="button" className="btn" onClick={() => setEditing(fact.key)}>
                      изменить
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {typeof state === 'object' && (
        <p className="profile-facts__status--error" role="alert">
          {state.error}
        </p>
      )}

      <section>
        <h2>Удалить профиль</h2>
        <p>
          Удаляются все указанные данные и запись о посещении. Отменить нельзя. Выйти из аккаунта, не
          удаляя данные, — кнопкой «Выйти» в шапке.
        </p>
        <button type="button" className="btn" onClick={removeProfile} disabled={state === 'saving'}>
          Удалить профиль
        </button>
      </section>
    </div>
  )
}

export function EditFact({
  question,
  value,
  onSave,
  onCancel,
}: {
  question: ProfileQuestion
  /**
   * Текущее значение факта — с него форма начинает.
   *
   * ⚠️ Раньше его не было, и форма открывалась пустой (промт КАРМАНА #1161,
   * замер 04.12): человек нажимал «изменить» и не видел своего ответа, а
   * сохранить было нечего, пока значение не введено заново.
   */
  value: string
  onSave: (value: string) => void
  onCancel: () => void
}) {
  const [current, setCurrent] = useState(value)
  return (
    <div className="profile-facts__row">
      <FactField question={question} value={current} onChange={setCurrent} />
      <button type="button" className="btn btn--gold" disabled={!current} onClick={() => onSave(current)}>
        Сохранить
      </button>
      <button type="button" className="btn" onClick={onCancel}>
        Отменить
      </button>
    </div>
  )
}
