import ru from './ru.json'
import en from './en.json'

export type Message = keyof typeof ru
type Language = 'ru' | 'en'
const messages: Record<Language, Record<Message,string>> = {ru,en}
const storageKey = 'aic.language'
export let language: Language = 'ru'
try {
  if (typeof window !== "undefined" && window.localStorage.getItem(storageKey) === 'en') language = 'en'
} catch { /* Storage may be disabled. */ }

export const t = (key: Message) => messages[language][key]
// The editor and storage layer expose plain strings, including errors from
// inactive locations. Translate those messages without modifying saved data.
export function localizeWarning(text:string) {
  if (!text) return text
  const other = messages[language==='ru'?'en':'ru']
  for (const [prefix,suffix] of [
    ['sandboxWarningStart','openedInTheSandbox'],
    ['beltsThatCouldNotBeRerouted','theyHaveBeenDisconnected'],
  ] as const) {
    if (text.startsWith(other[prefix]) && text.endsWith(other[suffix])) {
      return t(prefix)+text.slice(other[prefix].length,-other[suffix].length)+t(suffix)
    }
  }
  const key = (Object.keys(other) as Message[]).find(k=>other[k]===text)
  return key ? t(key) : text
}

const listeners = new Set<() => void>()
export function onLanguageChange(fn: () => void) {
  listeners.add(fn)
}
function updateDocument() {
  if (typeof document === 'undefined') return
  document.documentElement.lang = language
  document.title = t('pageTitle')
}
updateDocument()

export function setLanguage(next: Language) {
  language = next
  try { if (typeof window !== "undefined") window.localStorage.setItem(storageKey,next) } catch { /* Use the session setting. */ }
  updateDocument()
  listeners.forEach(fn=>fn())
}
