// Design system « Jôbizz » : un seul mode (clair). Valeurs relevées sur les maquettes.
export const MARQUE = 'Jôbizz';

export const C = {
  primary: '#356899',
  primaryDark: '#1E3E62',
  primarySoft: '#E8EFF7',
  blue: '#5386E4',
  navy: '#0D0D26',
  ink: '#0D0D26',
  gray: '#95969D',
  grayMid: '#AFB0B6',
  line: '#E6E6EA',
  field: '#F2F2F3',
  bg: '#FAFAFD',
  card: '#FFFFFF',
  disabled: '#CBCBD0',
  overlay: 'rgba(13,13,38,0.45)',
  pink: '#FFEBF4',
  paleBlue: '#E6EEFF',
  danger: '#E5484D',
  dangerSoft: '#FFE1DE',
  success: '#12A36A',
  successSoft: '#D5F7E7',
  warning: '#C77A12',
  warningSoft: '#FFF0D6',
  onPrimary: '#FFFFFF',
} as const;

export const FONTS = {
  r: 'Poppins_400Regular',
  m: 'Poppins_500Medium',
  sb: 'Poppins_600SemiBold',
  b: 'Poppins_700Bold',
} as const;
export type Poids = keyof typeof FONTS;

export const OMBRE = {
  shadowColor: '#0D0D26',
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 2,
} as const;

export const MARGE = 20;
export const RAYON = 8;
