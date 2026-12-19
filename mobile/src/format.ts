import type { StatutCandidature } from './api';

export const LIBELLES_STATUT: Record<StatutCandidature, string> = {
  soumise: 'Soumise',
  preselectionnee: 'Présélectionnée',
  entretien: 'Entretien',
  acceptee: 'Acceptée',
  refusee: 'Refusée',
  retiree: 'Retirée',
};

export type Ton = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

export const TONS_STATUT: Record<StatutCandidature, Ton> = {
  soumise: 'primary',
  preselectionnee: 'primary',
  entretien: 'warning',
  acceptee: 'success',
  refusee: 'danger',
  retiree: 'neutral',
};

const DATE_LONGUE = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' });
const DATE_COURTE = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'UTC' });
const HEURE = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });

function convertir(valeur: string): Date | null {
  const date = new Date(valeur);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function dateLongue(valeur: string): string {
  const date = convertir(valeur);
  return date ? DATE_LONGUE.format(date) : valeur;
}

export function dateCourte(valeur: string): string {
  const date = convertir(valeur);
  return date ? DATE_COURTE.format(date) : valeur;
}

export function heure(valeur: string): string {
  const date = convertir(valeur);
  return date ? HEURE.format(date) : '';
}

export function initiales(nom: string): string {
  const [premier = '', second] = nom.trim().split(/\s+/);
  return (second ? `${premier.charAt(0)}${second.charAt(0)}` : premier.slice(0, 2)).toLocaleUpperCase('fr');
}

export function nomComplet(prenom: string, nom: string): string {
  return `${prenom} ${nom}`.trim();
}
