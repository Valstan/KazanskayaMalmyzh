import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { codeOf, fieldDeclarationOffenders } from '../lib/testSupport'

import { PUBLISHED_AT_FIELD, publishedAtField } from './publishedAt'

// Поле «Дата публикации» — один источник (промт КАРМАНА #1161).
//
// ⚠️ БЫЛО. Поле было объявлено руками в четырёх коллекциях: `events`,
// `gallery`, `pages`, `posts` — четыре побайтно одинаковых блока. Имя поля —
// контракт, а не оформление: хук `hooks/populatePublishedAt.ts` ставит это
// поле, лента новостей сортирует по нему, приёмник ВК кладёт его в тело
// поста. Расхождение копий молчаливое.
//
// ⚠️ ЧТО ЗДЕСЯ ЛОВИМ. Правка одной коллекции (например, переименование поля
// или перенос в сайдбар) оставляла три других старыми — и до правки всё
// выглядело исправным. Сторож проверяет, что объявление поля в коллекциях
// больше не пишется руками и что все четыре коллекции берут общий хелпер.

const SRC_ROOT = join(process.cwd(), 'src')

const DRAFTED_COLLECTIONS = ['Events.ts', 'Gallery.ts', 'Pages.ts', 'Posts.ts']

describe('поле даты публикации', () => {
  it('прежнее: имя, тип, подпись, положение в сайдбаре', () => {
    const field = publishedAtField() as unknown as {
      name: string
      type: string
      label: string
      admin?: { position?: string }
    }
    expect(field.name).toBe(PUBLISHED_AT_FIELD)
    expect(PUBLISHED_AT_FIELD).toBe('publishedAt')
    expect(field.type).toBe('date')
    expect(field.label).toBe('Дата публикации')
    expect(field.admin?.position).toBe('sidebar')
  })

  it('СТОРОЖ: в коллекциях поле не объявляется руками', () => {
    // ⚠️ ПРАВИЛО — ИЗ ОБЩЕГО МЕСТА (промт КАРМАНА #1357). Копия правила
    // знала ТОЛЬКО одну форму объявления — `name: 'publishedAt'` в одинарных
    // кавычках: объявление в двойных или обратных проходило молча.
    //
    // ⚠️ И ЭТА КОПИЯ ЧИТАЛА ИСХОДНИК ВМЕСТЕ С КОММЕНТАРИЯМИ (`readFileSync`),
    // вопреки канону #1292 («комментарии не в счёт»). Из-за этого:
    //   • упоминание `publishedAtField()` в комментарии удовлетворяло проверке
    //     «общий хелпер не взят» — то есть объявление поля можно было УБРАТЬ
    //     из коллекции, оставив упоминание в комментарии, и сторож остался бы
    //     ЗЕЛЁНЫМ (ложный зелёный);
    //   • а комментарий с упоминанием `name: 'publishedAt'` давал КРАСНЫЙ
    //     отчёт о нарушении, которого нет.
    const offenders: string[] = []
    for (const name of DRAFTED_COLLECTIONS) {
      offenders.push(
        ...fieldDeclarationOffenders(
          readFileSync(join(SRC_ROOT, 'collections', name), 'utf8'),
          [PUBLISHED_AT_FIELD],
          [publishedAtField],
        ),
      )
    }
    expect(offenders).toEqual([])
  })

  it('СТОРОЖ: хук, приёмник и лента берут то же имя поля', () => {
    const consumers: [string, string][] = [
      ['hooks', 'populatePublishedAt.ts'],
      ['lib', 'ingest.ts'],
      ['lib', 'posts.ts'],
    ]
    for (const [dir, name] of consumers) {
      // КОД, а не сырой исходник: упоминание имени поля в комментарии — это
      // описание правила, а не его употребление (канон #1292).
      const code = codeOf(join(SRC_ROOT, dir, name))
      expect(code, `${dir}/${name} не берёт PUBLISHED_AT_FIELD`).toContain('PUBLISHED_AT_FIELD')
    }
  })
})
