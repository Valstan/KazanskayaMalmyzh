import type { CollectionConfig } from 'payload'

import { ownRecordBySub } from '../access/ownRecord'
import { ESA_SUB_FIELD, esaSubField } from '../fields/esaSub'
import {
  VISITOR_FACT_KEY_FIELD,
  VISITOR_FACT_SOURCE_FIELD,
  VISITOR_FACT_VALUE_FIELD,
  visitorFactKeyField,
  visitorFactSourceField,
  visitorFactValueField,
  visitorFactVerifiedAtField,
} from '../fields/visitorFacts'
import { FACT_SOURCE_SELF } from '../lib/facts'

// Факты о жителе (пилот #386, D-178): то, что человек назвал о себе ОДИН раз.
//
// ЧТО ЭТО НЕ ЕСТЬ по построению:
//   • **не профиль ЕСА.** У ЕСА нет «жителя поселения» и не будет (письмо
//     Сарафана 04.09, п.4: общий профиль = общая база ПДн, которую придётся
//     защищать и «забывать» на всех сервисах разом). Роли и атрибуты каждый
//     сервис держит у себя по `sub` — здесь ровно это;
//   • **не источник прав.** Самопровозглашённый факт не даёт обещаний: в
//     пилоте прав из фактов нет вообще (это #387). Подтвердить факт может
//     только источник (документ, ведомство) — и это `verifiedAt`, а не флаг
//     посетителя;
//   • **не черновик «на потом».** Факт без `source` не факт — запись без
//     источника не используется и не показывается.
//
// Идентификатор — `sub` ЕСА, как и в `visitors`. Пишет сервер (маршрут
// `/api/profile/facts`), потому что набор вопросов закрытый и значения
// проверяются по нему: через REST мимо проверки можно было бы записать в
// `children_count` что угодно.
//
// ⚠️ ИМЕНА ПОЛЕЙ — ИЗ ОБЩЕГО МЕСТА (`fields/visitorFacts.ts`). Все пять полей
// коллекции объявляет и называет один модуль: идентификатор ЕСА —
// `fields/esaSub.ts` (`ESA_SUB_FIELD`), остальные — `fields/visitorFacts.ts`
// (`VISITOR_FACT_*_FIELD`). Раньше четыре поля факта были объявлены руками
// прямо здесь, а их имена ещё и жили в рантайме руками (запись факта, отбор
// строк, сортировка, тип строки, чтение подписи) — и разъезд был
// МОЛЧАЛИВЫМ: переименуй поле, и факт молча пропадёт из профиля, а подпись
// «подтверждено» молча превратится в «по вашим данным». Ни ошибки, ни записи
// в журнале (промт КАРМАНА #1211, хвост раунда).
export const VisitorFacts: CollectionConfig = {
  slug: 'visitor-facts',
  labels: {
    singular: 'Факт о жителе',
    plural: 'Факты о жителях',
  },
  admin: {
    // Имена полей — из общего места (`fields/visitorFacts.ts`): это контракт, и
    // колонка в админке ссылается на то же поле, что и сервер.
    defaultColumns: [
      ESA_SUB_FIELD,
      VISITOR_FACT_KEY_FIELD,
      VISITOR_FACT_VALUE_FIELD,
      VISITOR_FACT_SOURCE_FIELD,
      'updatedAt',
    ],
    useAsTitle: VISITOR_FACT_KEY_FIELD,
    description:
      'Что житель назвал о себе. Источник — `self` (сам), `doc:<ref>` или `import:<ref>`. Не правьте source и verifiedAt вручную: подтвердить факт может только источник.',
  },
  access: {
    // Пишет только сервер: набор вопросов и проверка значений живут в
    // `/api/profile/facts`. Через REST мимо проверки в `children_count` можно
    // было бы записать что угодно.
    create: () => false,
    update: () => false,
    delete: () => false,
    // Читать свои факты житель может — это его собственные данные. Правило то же
    // самое, что и у `visitors`: «своя запись по `sub` из токена ЕСА».
    read: ownRecordBySub,
  },
  fields: [
    esaSubField(),
    // Остальные поля факта — из общего места (`fields/visitorFacts.ts`): имя и
    // объявление в одном модуле, чтобы разъезд с рантаймом был невозможен.
    visitorFactKeyField(),
    visitorFactValueField(),
    // Значение источника — из `lib/facts.ts` (`FACT_SOURCE_SELF`): это другой
    // контракт (значение поля, а не имя поля), и разъезд с ним тоже молчал бы
    // — запись со старым значением получила бы подпись «источник не указан»
    // вместо «по вашим данным».
    visitorFactSourceField({ defaultValue: FACT_SOURCE_SELF }),
    visitorFactVerifiedAtField(),
  ],
  timestamps: true,
}
