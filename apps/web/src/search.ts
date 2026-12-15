import { t } from './i18n'

/**
 * A text as it is searched: without case or accents, so that "beton" finds "Béton", and with the
 * Turkish dotless ı taken as an i. A plain `toLowerCase` makes "İçe aktar" into "i̇çe aktar", an i
 * with a dot added, which "içe" is not found in, and leaves "ızgara", typed on a Turkish keyboard,
 * apart from "izgara", which is what "Izgara" becomes. Every search box goes through it, on both
 * the query and what is searched.
 */
export const searchable = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ı/g, 'i')

/**
 * What an object or one of its ready configurations is found by in a search: its name and the other
 * words it is searched by (`keywords`), each in the language in use and in English, so that "tv"
 * finds the television in French, where it is a "téléviseur", as well as the TV socket.
 */
export const objectWords = (label: string, keywords?: string): string => [t(label), label, ...(keywords ? [t(keywords), keywords] : [])].join(' ')
