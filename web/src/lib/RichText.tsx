/* eslint-disable @next/next/no-img-element */
import React from 'react'

import { sanitizeUrl } from 'payload/shared'

// Минимальный серверный рендер Lexical-richText → React (харвест вМалмыже).
// Абзацы, h2/h3, жирный/курсив/подчёркивание/зачёркивание, ссылки, списки,
// hr, переносы, картинки в тексте (узел `upload`, mediaMap — id → url) и видео
// ВК (ссылка на vk.com/video… → iframe video_ext.php). Сложные узлы — пусто.
//
// ⚠️ ССЫЛКИ — ПО ПРАВИЛУ PAYLOAD (разбор #832). Наш рендерер — это вторая
// реализация того, что Payload уже делает сам, и правила разошлись: Payload
// пропускает в ссылку только безопасные схемы (`sanitizeUrl` из `payload/shared`
// — тот же список, что в его собственном серверном рендерере ссылки:
// http/https/mailto/tel и относительные адреса), а мы отдавали `fields.url` в
// `href` как есть.
//
// Разошлись не только текстом, но и смыслом: ссылка, которую Payload отдаёт в
// REST-выдаче и в админке, на публичной странице получала другую обработку.
//
// Источник значения — тоже из админки: поле `content` у постов правится
// редактором (`adminOrEditor`), то есть это данные, которые может ввести
// человек с правами редактора, а не только админ. Схему ссылки проверяет
// Payload при сохранении (`validateUrl`), но `validateUrl` отсекает лишь часть
// небезопасного (например, `data:` проходит), поэтому правило должно быть и
// на выводе.

const FORMAT_BOLD = 1
const FORMAT_ITALIC = 2
const FORMAT_STRIKETHROUGH = 4
const FORMAT_UNDERLINE = 8

type LexNode = { type?: string; [k: string]: unknown }
type LexRoot = { root?: { children?: LexNode[] } }

/**
 * Безопасный адрес ссылки — по правилу Payload (`payload/shared`).
 *
 * Небезопасная схема (`javascript:`, `data:` и прочие) заменяется на `#` —
 * ровно как это делает серверный рендерер Payload.
 */
export function safeHref(url: string): string {
  return sanitizeUrl(url)
}

export function vkEmbedUrl(url: string): string | null {
  if (/^https?:\/\/vk\.com\/video_ext\.php/i.test(url)) return url
  const m = /vk\.com\/video(-?\d+)_(\d+)/i.exec(url)
  if (!m) return null
  return `https://vk.com/video_ext.php?oid=${m[1]}&id=${m[2]}`
}

function renderInline(children: unknown, keyPrefix: string): React.ReactNode[] {
  if (!Array.isArray(children)) return []
  return (children as LexNode[]).map((node, i) => {
    const key = `${keyPrefix}-${i}`
    const type = node?.type
    if (type === 'text') {
      let el: React.ReactNode = String(node.text ?? '')
      const fmt = typeof node.format === 'number' ? node.format : 0
      if (fmt & FORMAT_BOLD) el = <strong key={`${key}-b`}>{el}</strong>
      if (fmt & FORMAT_ITALIC) el = <em key={`${key}-i`}>{el}</em>
      if (fmt & FORMAT_UNDERLINE) el = <u key={`${key}-u`}>{el}</u>
      if (fmt & FORMAT_STRIKETHROUGH) el = <s key={`${key}-s`}>{el}</s>
      return <React.Fragment key={key}>{el}</React.Fragment>
    }
    if (type === 'linebreak') return <br key={key} />
    if (type === 'link' || type === 'autolink') {
      const fields = (node.fields as { url?: string; newTab?: boolean } | undefined) ?? {}
      // Адрес — по правилу Payload: в `href` идёт только безопасная схема.
      const href = safeHref(String(fields.url ?? '#'))
      const embed = vkEmbedUrl(href)
      if (embed) {
        return (
          <iframe
            key={key}
            className="vk-video"
            src={embed}
            title={String(node.title ?? 'Видео ВКонтакте')}
            allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
            allowFullScreen
          />
        )
      }
      return (
        <a key={key} href={href} target={fields.newTab ? '_blank' : undefined} rel={fields.newTab ? 'noopener' : undefined}>
          {renderInline(node.children, key)}
        </a>
      )
    }
    return <React.Fragment key={key}>{renderInline(node.children, key)}</React.Fragment>
  })
}

// URL картинки из upload-узла. Payload 3: relationTo/value на уровне узла
// (version 3); version 2 держал их внутри fields. При population value —
// объект медиа (id/url), в сырой БД — id.
export function resolveUploadUrl(node: LexNode, mediaMap?: Record<string, string | undefined>): string | null {
  const { rel, value } = uploadParts(node)
  if (rel !== 'media' || value == null) return null
  if (typeof value === 'object') {
    const mediaObj = value as { id?: unknown; url?: string }
    return mediaMap?.[String(mediaObj.id)] ?? mediaObj.url ?? null
  }
  return mediaMap?.[String(value)] ?? null
}

/**
 * Сырые части узла `upload`: связь и значение.
 *
 * Payload 3 (version 3) держит `relationTo`/`value` на самом узле, version 2 —
 * внутри `fields`. Обе формы понимаются одинаково: иначе картинка из старого
 * материала просто не показалась бы.
 */
function uploadParts(node: LexNode): { rel: unknown; value: unknown } {
  let rel: unknown = node.relationTo
  let value: unknown = node.value
  const legacyFields = node.fields as { relationTo?: string; value?: string | number | null } | undefined
  if (rel == null && legacyFields?.relationTo === 'media') {
    rel = legacyFields.relationTo
    value = legacyFields.value
  }
  return { rel, value }
}

/**
 * Идентификатор медиа узла `upload` — число или строка; null — не медиа.
 *
 * Отдельная функция, а не разбор внутри `resolveUploadUrl`: тем же правилом
 * пользуется `lib/posts.ts`, чтобы узнать, какие снимки уже стоят В ТЕКСТЕ
 * материала (промт КАРМАНА #1036: снимок не должен показываться второй раз в
 * сетке под текстом).
 */
export function uploadMediaId(node: LexNode): number | string | null {
  const { rel, value } = uploadParts(node)
  if (rel !== 'media' || value == null) return null
  if (typeof value === 'object') {
    const id = (value as { id?: unknown }).id
    return typeof id === 'number' || typeof id === 'string' ? id : null
  }
  return typeof value === 'number' || typeof value === 'string' ? value : null
}

/**
 * Идентификаторы медиа, вставленных в текст материала (узлы `upload`).
 *
 * ⚠️ ЗАЧЕМ (промт КАРМАНА #1036, замер 03.12). Приёмник ВК раскладывает
 * снимки МЕЖДУ АБЗАЦАЦАМИ текста и кладёт их в поле `gallery` одновременно.
 * Правило сетки («в сетке — только то, чего ещё не было показано») перечисляло
 * только шапку — про текст оно забыло, и снимок выходил на странице дважды.
 *
 * Обход дерева — вглубь: узел `upload` может лежать внутри абзаца (вложенный
 * список, колонка), а не только на верхнем уровне.
 */
export function inlineMediaIds(data: unknown): string[] {
  const root = (data as LexRoot)?.root
  if (!root || !Array.isArray(root.children)) return []
  const ids: string[] = []
  const walk = (nodes: unknown): void => {
    if (!Array.isArray(nodes)) return
    for (const node of nodes as LexNode[]) {
      if (!node || typeof node !== 'object') continue
      if (node.type === 'upload') {
        const id = uploadMediaId(node)
        if (id !== null) ids.push(String(id))
      }
      walk(node.children)
    }
  }
  walk(root.children)
  return ids
}

export function RichText({ data, mediaMap }: { data: unknown; mediaMap?: Record<string, string | undefined> }) {
  const root = (data as LexRoot)?.root
  if (!root || !Array.isArray(root.children)) return null
  return (
    <>
      {root.children.map((node, i) => {
        const key = `b-${i}`
        const type = node?.type
        if (type === 'heading') {
          const tag = node.tag === 'h3' ? 'h3' : 'h2'
          return React.createElement(tag, { key }, renderInline(node.children, key))
        }
        if (type === 'list') {
          const ordered = node.tag === 'ol' || node.listType === 'number'
          const items = Array.isArray(node.children) ? (node.children as LexNode[]) : []
          const lis = items.map((li, j) => <li key={`${key}-${j}`}>{renderInline(li.children, `${key}-${j}`)}</li>)
          return ordered ? <ol key={key}>{lis}</ol> : <ul key={key}>{lis}</ul>
        }
        if (type === 'horizontalrule') return <hr key={key} />
        if (type === 'paragraph') return <p key={key}>{renderInline(node.children, key)}</p>
        if (type === 'upload') {
          const url = resolveUploadUrl(node, mediaMap)
          if (!url) return null
          return <img key={key} className="post-inline-img" src={url} alt="" loading="lazy" />
        }
        return null
      })}
    </>
  )
}
