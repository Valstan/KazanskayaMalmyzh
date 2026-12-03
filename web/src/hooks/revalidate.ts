import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  GlobalAfterChangeHook,
  TypeWithID,
} from 'payload'

import type { Event, Gallery, Page, Post } from '../payload-types'

import { safeRevalidatePath } from '../lib/safeRevalidate'

// ── Ревалидация кэша страниц — ОДИН модуль ──────────────────────────────────
//
// ⚠️ ПОЧЕМУ ОДИН (промт КАРМАНА #979). Пять модулей писали ОДНО И ТО ЖЕ:
// «если ревалидация не отключена — сбросить кэш вот этих страниц». Форма
// совпадала, отличались только список путей и подпись в журнале:
//
//   revalidateEvent.ts       → / + /program
//   revalidatePost.ts        → / + /news (+ /news/<слаг>)
//   revalidateGallery.ts     → /gallery
//   revalidatePageDoc.ts     → /[slug]
//   revalidateFestivalMap.ts → /map
//
// Правка одного места (например, «сбрасывать ещё и главную») оставляла четыре
// старых, и ни один файл не выглядел «настоящим» при чтении: правило «что
// сбрасываем при правке коллекции» было написано пятью текстами.
//
// Теперь форма — одна, а отличаются только данные: список путей и подпись.
// Поведение прежнее: те же пути, те же строки в журнале, тот же флаг
// `context.disableRevalidate`.

type PayloadWithLogger = { logger: { info: (message: string) => void } }

/** Что сбрасываем при правке (и при удалении) записи. */
export type RevalidateTarget = {
  /** Подпись в журнале: 'events', 'posts', … */
  label: string
  /** Пути, которые сбрасываются при любой правке записи. */
  paths: string[]
  /**
   * Дополнительный путь из САМОЙ записи (например, `/news/<слаг>`).
   * Попадает и в журнал, и в сброс кэша.
   */
  docPath?: (doc: { slug?: string | null }) => string | null
  /**
   * Путь из ПРЕЖДУЩЕЙ записи — когда адрес поменялся (материал получил новый
   * слаг). Сбрасывается, но в журнал НЕ пишется: прежний адрес не «место»,
   * а протухшая страница.
   */
  previousDocPath?: (doc: { slug?: string | null }) => string | null
}

/** План сброса: что пишем в журнал, что сбрасываем молча. */
export type RevalidatePlan = {
  /** Пути — и в журнал, и в сброс кэша. */
  logged: string[]
  /** Пути — только в сброс кэша. */
  quiet: string[]
}

/**
 * План сброса для записи — чистая функция (без Payload и без Next),
 * поэтому её можно проверить тестом без базы и без рантайма.
 */
export const revalidatePlan = (
  target: RevalidateTarget,
  doc?: { slug?: string | null } | null,
  previousDoc?: { slug?: string | null } | null,
): RevalidatePlan => {
  const logged = [...target.paths]
  const quiet: string[] = []

  const fromDoc = target.docPath?.(doc ?? {})
  if (fromDoc) logged.push(fromDoc)

  const fromPrevious = target.previousDocPath?.(previousDoc ?? {})
  // Прежний адрес сбрасываем, только если он ИЗМЕНИЛСЯ: тот же адрес уже
  // сброшен строкой выше.
  if (fromPrevious && fromPrevious !== fromDoc) quiet.push(fromPrevious)

  return { logged, quiet }
}

/** Сбросить кэш по плану: сначала в журнал, потом по путям. */
const applyPlan = (payload: PayloadWithLogger, target: RevalidateTarget, plan: RevalidatePlan) => {
  payload.logger.info(`[revalidate] ${target.label} → ${plan.logged.join(' + ')}`)
  for (const path of plan.logged) safeRevalidatePath(path, 'page')
  for (const path of plan.quiet) safeRevalidatePath(path, 'page')
}

/**
 * Хуки ревалидации для коллекции — по одному описанию.
 *
 * Возвращает пару «после правки» / «после удаления»: тело у них одно и то же
 * (сбросить кэш), различается только источник документа.
 */
export const collectionRevalidate = <T extends TypeWithID & { slug?: string | null }>(
  target: RevalidateTarget,
): { afterChange: CollectionAfterChangeHook<T>; afterDelete: CollectionAfterDeleteHook<T> } => {
  const afterChange: CollectionAfterChangeHook<T> = ({
    doc,
    previousDoc,
    req: { payload, context },
  }) => {
    if (!context.disableRevalidate) applyPlan(payload, target, revalidatePlan(target, doc, previousDoc))
    return doc
  }

  const afterDelete: CollectionAfterDeleteHook<T> = ({ doc, req: { payload, context } }) => {
    if (!context.disableRevalidate) applyPlan(payload, target, revalidatePlan(target, doc))
    return doc
  }

  return { afterChange, afterDelete }
}

// ── Что сбрасываем — по коллекциям ───────────────────────────────────────────

/** Афиша показывается на главной и на /program — ревалидируем обе. */
const EVENTS: RevalidateTarget = { label: 'events', paths: ['/', '/program'] }

/**
 * Новости показываются в ленте /news и на своей странице; главная берёт
 * последние — ревалидируем все три.
 */
const POSTS: RevalidateTarget = {
  label: 'posts',
  paths: ['/', '/news'],
  docPath: (doc) => (doc.slug ? `/news/${doc.slug}` : null),
  previousDocPath: (doc) => (doc.slug ? `/news/${doc.slug}` : null),
}

const GALLERY: RevalidateTarget = { label: 'gallery', paths: ['/gallery'] }

/** On-demand ISR для статических страниц (/[slug], force-static). */
const PAGES: RevalidateTarget = { label: 'pages', paths: ['/[slug]'] }

const FESTIVAL_MAP: RevalidateTarget = { label: 'festival-map', paths: ['/map'] }

/** Описания того, что сбрасываем, — по коллекциям (для проверки тестом). */
export const REVALIDATE_TARGETS = {
  events: EVENTS,
  posts: POSTS,
  gallery: GALLERY,
  pages: PAGES,
  festivalMap: FESTIVAL_MAP,
} as const

// ── Готовые хуки ──────────────────────────────────────────────────────────────

const events = collectionRevalidate<Event>(EVENTS)
export const revalidateEvent = events.afterChange
export const revalidateEventDelete = events.afterDelete

const posts = collectionRevalidate<Post>(POSTS)
export const revalidatePost = posts.afterChange
export const revalidatePostDelete = posts.afterDelete

const gallery = collectionRevalidate<Gallery>(GALLERY)
export const revalidateGallery = gallery.afterChange
export const revalidateGalleryDelete = gallery.afterDelete

const pages = collectionRevalidate<Page>(PAGES)
export const revalidatePageDoc = pages.afterChange
export const revalidatePageDelete = pages.afterDelete

/** Глобал карты — своя сущность, но правило сброса то же. */
export const revalidateFestivalMap: GlobalAfterChangeHook = ({
  doc,
  req: { payload, context },
}) => {
  if (!context.disableRevalidate) applyPlan(payload, FESTIVAL_MAP, revalidatePlan(FESTIVAL_MAP))
  return doc
}
