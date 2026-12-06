import type { ReactNode } from 'react'
import { t } from './i18n'
import { FONTS } from './panels/properties/fields'
import { Select, type SelectItem, type SelectOption } from './Select'
import { askForFonts, familyOf, fontValue, useSystemFonts } from './systemFonts'

/** The option that lists the fonts of the computer, where the browser asks first; never stored. */
const ASK = '\u0000ask'

/**
 * A font: the generic ones every computer has, then those installed on this one (#86), with a box
 * to find one among them. A font of another computer, from the drawing, is listed by its name.
 */
export function FontSelect(props: {
  value: string
  onChange: (font: string) => void
  placeholder?: string
  /** Each font shown by letters written in it (`picture` draws them in the given family). */
  picture?: (family: string) => ReactNode
  className?: string
  title?: string
  'aria-label'?: string
}) {
  const { families, askable } = useSystemFonts()
  const pictured = (option: SelectOption): SelectOption => (props.picture ? { ...option, picture: props.picture(option.value) } : option)
  const generic = FONTS.map((option) => pictured({ value: option.value, label: t(option.label) }))
  const own = families.map((family) => pictured({ value: fontValue(family), label: family }))
  const known = (value: string) => generic.some((option) => option.value === value) || own.some((option) => option.value === value)
  // A family this computer lacks, or written otherwise than this list writes it: still shown as chosen.
  if (props.value && props.value !== 'mixed' && !known(props.value)) own.unshift(pictured({ value: props.value, label: familyOf(props.value) || props.value }))
  const options: SelectItem[] = [...generic]
  if (own.length > 0) options.push({ group: t('On this computer'), options: own })
  if (askable) options.push({ value: ASK, label: t('Show the fonts of this computer') })
  return (
    <Select
      className={props.className}
      title={props.title}
      aria-label={props['aria-label']}
      value={props.value}
      placeholder={props.placeholder}
      search={families.length > 0 ? t('Find a font') : undefined}
      options={options}
      onChange={(font) => (font === ASK ? askForFonts() : props.onChange(font))}
    />
  )
}
