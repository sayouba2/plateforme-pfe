export type MomentJournee = 'matin' | 'apres_midi' | 'soir' | 'nuit'

export type StickerSalutation =
  | 'sun'
  | 'sunrise'
  | 'coffee'
  | 'wave'
  | 'sunCloud'
  | 'spark'
  | 'rocket'
  | 'sunset'
  | 'moon'

export interface ExpressionSalutation {
  readonly amorce: string
  readonly sticker: StickerSalutation
}

export interface SalutationTopbar {
  readonly moment: MomentJournee
  readonly amorce: string
  readonly prenom: string
  readonly sticker: StickerSalutation
  readonly texteComplet: string
}

export const EXPRESSIONS_PAR_MOMENT: Readonly<
  Record<MomentJournee, readonly [ExpressionSalutation, ...ExpressionSalutation[]]>
> = {
  matin: [
    { amorce: 'Bonjour', sticker: 'sun' },
    { amorce: 'Belle matinée', sticker: 'sunrise' },
    { amorce: 'Bon début de journée', sticker: 'coffee' },
    { amorce: 'Ravi de vous retrouver ce matin', sticker: 'wave' },
  ],
  apres_midi: [
    { amorce: 'Bon après-midi', sticker: 'sunCloud' },
    { amorce: 'Ravi de vous revoir', sticker: 'wave' },
    { amorce: 'Belle journée', sticker: 'spark' },
    { amorce: 'Cap sur la suite', sticker: 'rocket' },
  ],
  soir: [
    { amorce: 'Bonsoir', sticker: 'sunset' },
    { amorce: 'Belle soirée', sticker: 'spark' },
    { amorce: 'Ravi de vous retrouver ce soir', sticker: 'wave' },
    { amorce: 'Excellente fin de journée', sticker: 'sunset' },
  ],
  nuit: [
    { amorce: 'Bonsoir', sticker: 'moon' },
    { amorce: 'Douce soirée', sticker: 'moon' },
    { amorce: 'Encore à l’œuvre', sticker: 'spark' },
    { amorce: 'Belle fin de soirée', sticker: 'moon' },
  ],
}

export function momentPourHeure(heure: number): MomentJournee {
  if (heure >= 5 && heure < 12) return 'matin'
  if (heure >= 12 && heure < 18) return 'apres_midi'
  if (heure >= 18 && heure < 22) return 'soir'
  return 'nuit'
}

function empreinteTexte(valeur: string): number {
  let total = 0
  for (const caractere of valeur) {
    total += caractere.codePointAt(0) ?? 0
  }
  return total
}

export function construireSalutation(
  prenomBrut: string,
  date: Date = new Date(),
  varianteForcee?: number,
): SalutationTopbar {
  const prenom = prenomBrut.trim()
  const moment = momentPourHeure(date.getHours())
  const variantes = EXPRESSIONS_PAR_MOMENT[moment]
  const index =
    varianteForcee !== undefined
      ? ((Math.trunc(varianteForcee) % variantes.length) + variantes.length) % variantes.length
      : (date.getDate() * 3 + date.getHours() + Math.floor(date.getMinutes() / 15) + empreinteTexte(prenom)) %
        variantes.length
  const choix = variantes[index] ?? variantes[0]
  const texteComplet = prenom ? `${choix.amorce}, ${prenom}` : choix.amorce

  return {
    moment,
    amorce: choix.amorce,
    prenom,
    sticker: choix.sticker,
    texteComplet,
  }
}
