import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { GreetingSticker } from '../src/components/layout/greetingSticker.ts'
import {
  construireSalutation,
  EXPRESSIONS_PAR_MOMENT,
  momentPourHeure,
  type StickerSalutation,
} from '../src/components/layout/topbarGreeting.ts'

test('momentPourHeure distingue matin, après-midi, soir et nuit', () => {
  assert.equal(momentPourHeure(5), 'matin')
  assert.equal(momentPourHeure(9), 'matin')
  assert.equal(momentPourHeure(11), 'matin')
  assert.equal(momentPourHeure(12), 'apres_midi')
  assert.equal(momentPourHeure(17), 'apres_midi')
  assert.equal(momentPourHeure(18), 'soir')
  assert.equal(momentPourHeure(21), 'soir')
  assert.equal(momentPourHeure(22), 'nuit')
  assert.equal(momentPourHeure(0), 'nuit')
  assert.equal(momentPourHeure(4), 'nuit')
})

test('construireSalutation varie les expressions selon le moment et gère un prénom absent', () => {
  const matin = new Date(2026, 11, 19, 8, 15)
  const apresMidi = new Date(2026, 11, 19, 15, 0)
  const soir = new Date(2026, 11, 19, 19, 30)
  const nuit = new Date(2026, 11, 19, 23, 45)

  assert.equal(construireSalutation('Karim', matin, 0).texteComplet, 'Bonjour, Karim')
  assert.equal(construireSalutation('Karim', matin, 1).texteComplet, 'Belle matinée, Karim')
  assert.equal(construireSalutation('Karim', apresMidi, 0).texteComplet, 'Bon après-midi, Karim')
  assert.equal(construireSalutation('Karim', apresMidi, 1).texteComplet, 'Ravi de vous revoir, Karim')
  assert.equal(construireSalutation('Karim', soir, 0).texteComplet, 'Bonsoir, Karim')
  assert.equal(construireSalutation('Karim', soir, 1).texteComplet, 'Belle soirée, Karim')
  assert.equal(construireSalutation('Karim', nuit, 0).texteComplet, 'Bonsoir, Karim')
  assert.equal(construireSalutation('Karim', nuit, 2).texteComplet, 'Encore à l’œuvre, Karim')

  const sansPrenom = construireSalutation('   ', matin, 0)
  assert.equal(sansPrenom.prenom, '')
  assert.equal(sansPrenom.texteComplet, 'Bonjour')

  for (const expressions of Object.values(EXPRESSIONS_PAR_MOMENT)) {
    assert.ok(expressions.length >= 4)
  }
})

test('GreetingSticker rend un SVG décoratif inline pour chaque variante sans script', () => {
  const variantes: readonly StickerSalutation[] = [
    'sun',
    'sunrise',
    'coffee',
    'wave',
    'sunCloud',
    'spark',
    'rocket',
    'sunset',
    'moon',
  ]
  for (const sticker of variantes) {
    const html = renderToStaticMarkup(createElement(GreetingSticker, { sticker }))
    assert.match(html, /^<svg[^>]+aria-hidden="true"/)
    assert.doesNotMatch(html, /<script|onload=|http:/i)
  }
})
