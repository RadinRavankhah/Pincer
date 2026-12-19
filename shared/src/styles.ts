export const TEXT_STYLE_IDS = ['Clean', 'Bold', 'Tape', 'Box'] as const

export type TextStyleId = (typeof TEXT_STYLE_IDS)[number]
