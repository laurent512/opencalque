import { useEffect } from 'react'
import { t } from './i18n'
import { FONTS } from './panels/properties/fields'
import { Select, type SelectItem, type SelectOption } from './Select'
import { askSystemFonts, askSystemFontsIfAllowed, familyName, familyValue, useSystemFonts } from './systemFonts'

/** The font the canvas draws a text in when it names none: the system's. */
export const SYSTEM_FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif'

/** Letters written in a font, to show it by. */
const sample = (family: string) => (
  <span className="font-sample" aria-hidden style={{ fontFamily: family || SYSTEM_FONT }}>
    Ag
  </span>
)

/**
 * The font of a text: the four families a text can always be set in, then the fonts installed on
 * this computer where the browser lists them (`systemFonts.ts`), with a box to find one. Each is
 * shown by letters written in it. A font kept by the text that is neither (one of another
 * computer) is listed too, by its name, so that it shows as chosen. `''` is the plain sans-serif.
 */
export function FontChoice(props: {
  value: string
  onChange: (font: string) => void
  /** Shown on the button when the value is none of the fonts (texts of several fonts). */
  placeholder?: string
  className?: string
  title?: string
  'aria-label'?: string
  /** The font's name beside its letters on the button, where there is room for it. */
  named?: boolean
}) {
  const installed = useSystemFonts()
  useEffect(askSystemFontsIfAllowed, [])
  const generic: SelectOption[] = FONTS.map((option) => ({ value: option.value, label: t(option.label), picture: sample(option.value) }))
  const listed = new Set(installed.map(familyValue))
  const own = props.value !== '' && props.value !== 'mixed' && !generic.some((option) => option.value === props.value) && !listed.has(props.value)
  const options: SelectItem[] = [
    ...generic,
    ...(own ? [{ value: props.value, label: familyName(props.value), picture: sample(props.value) }] : []),
    ...(installed.length > 0 ? [{ group: t('On this computer'), options: installed.map((name) => ({ value: familyValue(name), label: name, picture: sample(familyValue(name)) })) }] : []),
  ]
  return (
    <Select
      className={props.className}
      value={props.value}
      placeholder={props.placeholder}
      title={props.title}
      aria-label={props['aria-label']}
      named={props.named}
      options={options}
      onOpen={askSystemFonts}
      search={installed.length > 0 ? t('Find a font') : undefined}
      onChange={props.onChange}
    />
  )
}
