import type { CollectionConfig } from 'payload'

import { adminOrEditor } from '../access/adminOrEditor'
import { authenticatedOrPublished } from '../access/authenticatedOrPublished'
import { populatePublishedAt } from '../hooks/populatePublishedAt'
import { revalidatePost, revalidatePostDelete } from '../hooks/revalidate'
import { RUBRIC_OPTIONS } from '../lib/rubrics'
import { publishedAtField } from '../fields/publishedAt'
import { postSourceGroupField } from '../fields/postSource'
import { slugField } from '../fields/slug'

// Новости праздника: лента /news и страница /news/<slug>. Наполняется двумя
// путями — руками из админки и приёмником ВК-конвейера Сарафана
// (`/api/ingest/posts`, D-015): сайт — только приёмник, в ВК сам не ходит.
// Посты из конвейера всегда приезжают черновиками; публикует редактор.
export const Posts: CollectionConfig<'posts'> = {
  slug: 'posts',
  labels: {
    singular: 'Новость',
    plural: 'Новости',
  },
  access: {
    create: adminOrEditor,
    delete: adminOrEditor,
    read: authenticatedOrPublished,
    update: adminOrEditor,
  },
  admin: {
    defaultColumns: ['title', 'date', 'rubric', '_status', 'updatedAt'],
    useAsTitle: 'title',
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      label: 'Заголовок',
      required: true,
    },
    {
      name: 'date',
      type: 'date',
      label: 'Дата новости',
      admin: {
        position: 'sidebar',
        description: 'Дата в ленте. Пусто — берётся дата публикации.',
      },
    },
    {
      name: 'rubric',
      type: 'select',
      label: 'Рубрика',
      admin: { position: 'sidebar', description: 'Конвейер проставляет догадку; поле принадлежит редактору.' },
      // Рубрики — из общего источника (`lib/rubrics.ts`): раньше список был
      // написан тут руками, а подписи для ленты жили вторым списком в
      // `lib/posts.ts`, и новая рубрика в админке молча оставалась без
      // подписи (разбор #905).
      options: RUBRIC_OPTIONS,
    },
    {
      name: 'summary',
      type: 'textarea',
      label: 'Лид',
      admin: { description: 'Одна-две фразы для ленты. Пусто — берётся начало текста.' },
    },
    {
      name: 'cover',
      type: 'upload',
      label: 'Обложка',
      relationTo: 'media',
    },
    {
      name: 'gallery',
      type: 'upload',
      label: 'Все фото',
      relationTo: 'media',
      hasMany: true,
      admin: { description: 'Конвейер перекладывает фото из ВК к нам (ВК-CDN протухает).' },
    },
    {
      name: 'content',
      type: 'richText',
      label: 'Текст',
    },
    publishedAtField(),
    slugField(),
    // Группа «Источник (ВК)» — объявление из владельца (`fields/postSource.ts`):
    // имя группы, имена её полей и путь до ключа идемпотентности — один контракт
    // (промт КАРМАНА #1239). Раньше группа и оба её поля были объявлены руками
    // здесь, а имя «VK post ID» жило ещё и в рантайме (тело записи приёмника и
    // отбор по ключу идемпотентности).
    postSourceGroupField(),
  ],
  hooks: {
    beforeChange: [populatePublishedAt],
    afterChange: [revalidatePost],
    afterDelete: [revalidatePostDelete],
  },
  versions: {
    drafts: true,
  },
}
