// Реестр внешних фотографий сайта — единственный источник правды об авторах и
// лицензиях. Рендерится страницей «Источники фотографий» (/istochniki-foto):
// атрибуция собрана в одном месте (для CC-лицензий это допустимый способ).
//
// Файлы — `web/public/decor/<file>` (ресайз ≤1500px + сжатие sharp; для CC BY-SA
// производные распространяются под той же лицензией). Имя файла берётся у
// владельца `lib/decorPhotos.ts` (`DecorFile`) — то есть реестр не может
// назвать файл, которого на сайте нет: это ошибка СБОРКИ, а не тихая 404.
//
// Все свободные — Wikimedia Commons. Событийные фото самого праздника из ВК
// добавляются отдельно (с ссылкой на пост-источник) по мере харвеста через
// шлюз SARAFAN.

import type { DecorFile } from './decorPhotos'
import { FEST_AFISHA_SOURCE_URL } from './site'

export type ImageCredit = {
  /**
   * Имя файла в /decor — из владельца (`lib/decorPhotos.ts`).
   *
   * ⚠️ БЫЛО: `slug: string` (слаг без расширения), и имя файла собиралось
   * отдельно — в `Hero` жёстко дописывалось `.jpg`, а в остальных местах путь
   * писался литералом. То есть «файл оформления» был контрактом в ТРЁХ видах,
   * и разъезд между ними был МОЛЧАЛИВЫМ: опечатка в имени = картинка 404, и
   * ни сборка, ни тесты этого не видели.
   *
   * Теперь имя файла — один тип (`DecorFile`), и он проверяется компилятором:
   * файл, которого нет в реестре оформления, в реестр атрибуции не попадёт.
   */
  file: DecorFile
  /** Название файла на Викискладе */
  title: string
  /** Автор (как указан на странице файла) */
  author: string
  /** Короткое имя лицензии */
  license: string
  /** Ссылка на текст лицензии (null — PD/CC0, разрешение не требуется) */
  licenseUrl: string | null
  /** Страница файла-источника */
  sourceUrl: string
  /** Где используется на сайте */
  usage: string
}

export const IMAGE_CREDITS: ImageCredit[] = [
  {
    file: 'hero-fair.jpg',
    title: 'Tatar dance at the Sabantuy festival, Kirov',
    author: 'Ele-chudinovsk',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Tatar_dance_at_the_Sabantuy_festival,_Kirov.jpg',
    usage: 'Программа — шапка (фольклорный танец на празднике в Кировской области)',
  },
  {
    file: 'malmyzh-cathedral.jpg',
    title: 'Epiphany Cathedral in Malmyzh, Kirov Oblast',
    author: 'Alx0yago',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Epiphany_Cathedral_in_Malmyzh,_Kirov_Oblast.jpg',
    usage: 'История — шапка (Богоявленский собор в Малмыже)',
  },
  {
    file: 'malmyzh-lavka.jpg',
    title: 'Малмыж, Комсомольская 48, лавка',
    author: 'Ele-chudinovsk',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Малмыж,_Комсомольская48,_лавка.jpg',
    usage: 'История — купеческая лавка XIX века',
  },
  {
    file: 'malmyzh-street.jpg',
    title: 'Малмыж, К. Маркса, 5',
    author: 'Ele-chudinovsk',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Малмыж,_К.Маркса,5.jpg',
    usage: 'Карта — историческая застройка центра Малмыжа',
  },
  {
    file: 'mari-ensemble.jpg',
    title: 'Марийский фольклорный ансамбль в национальных костюмах',
    author: 'Ele-chudinovsk',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Марийский_фольклорный_ансамбль_в_национальных_костюмах3.jpg',
    usage: 'Программа / История / Годы — народы Малмыжа (марийский ансамбль)',
  },
  {
    file: 'carousel.jpg',
    title: 'Tiovivo — Merry-go-round',
    author: 'Spanish Coches',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Tiovivo_-_Merry-go-round_(4463223394).jpg',
    usage: 'Галерея — шапка (карусель)',
  },
  {
    file: 'afisha-2026.jpg',
    title: 'Официальная афиша «Ярмарка Казанская — 2026»',
    author: 'Оргкомитет праздника (РЦКД Малмыж)',
    license: 'Официальная афиша оргкомитета',
    licenseUrl: null,
    sourceUrl: FEST_AFISHA_SOURCE_URL,
    usage: 'Программа — афиша праздника целиком',
  },
  {
    file: 'fireworks.jpg',
    title: 'Celebration Fireworks In The Black Night Sky',
    author: 'Uk2108',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Celebration_Fireworks_In_The_Black_Night_Sky.jpg',
    usage: 'Программа — вечерние события и фейерверк',
  },
  {
    file: 'vyatka-bank.jpg',
    title: 'Берег Вятки',
    author: 'Sexy Sadie',
    license: 'CC BY 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Берег_Вятки_-_panoramio.jpg',
    usage: 'Главная — берег Вятки в Малмыжском районе',
  },
  {
    file: 'kurya-backwater.jpg',
    title: 'Затон Курья',
    author: 'Sexy Sadie',
    license: 'CC BY 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Затон_Курья_-_panoramio.jpg',
    usage: 'Главная — природа Малмыжского района и фон финального блока',
  },
  {
    file: 'mitrofanovskaya-church.jpg',
    title: 'Малмыж, Митрофановская церковь',
    author: 'Ele-chudinovsk',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Малмыж,_Митрофановская_церковь.jpg',
    usage: 'Главная — архитектура и достопримечательности Малмыжа',
  },
]
