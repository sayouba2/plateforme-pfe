import { getAppConfig } from '../config/env.ts'
import type { Offer, OfferInput, OfferPage } from '../types/offer.ts'
import { createHttpClient, type HttpClient } from './httpClient.ts'

export interface OfferService {
  list(page?: number, signal?: AbortSignal): Promise<OfferPage>
  get(id: number, signal?: AbortSignal): Promise<Offer>
  create(input: OfferInput): Promise<Offer>
  update(id: number, input: OfferInput): Promise<Offer>
  publish(id: number): Promise<Offer>
  close(id: number): Promise<Offer>
}

/** Liste blanche explicite : une offre lue puis renvoyée n'emporte ni état ni entreprise. */
export function toOfferInput(values: OfferInput): OfferInput {
  return {
    title: values.title.trim(),
    description: values.description.trim(),
    skills: values.skills.trim(),
    location: values.location.trim(),
    start_date: values.start_date,
    application_deadline: values.application_deadline,
  }
}

export function createOfferService(
  httpClient: HttpClient = createHttpClient(getAppConfig().apiBaseUrl),
): OfferService {
  const base = '/company/offers'
  return {
    list: (page = 1, signal) =>
      httpClient.request<OfferPage>({
        method: 'GET',
        path: `${base}?page=${page}`,
        ...(signal ? { signal } : {}),
      }),
    get: (id, signal) =>
      httpClient.request<Offer>({
        method: 'GET',
        path: `${base}/${id}`,
        ...(signal ? { signal } : {}),
      }),
    create: (input) =>
      httpClient.request<Offer>({ method: 'POST', path: base, body: toOfferInput(input) }),
    update: (id, input) =>
      httpClient.request<Offer>({
        method: 'PATCH',
        path: `${base}/${id}`,
        body: toOfferInput(input),
      }),
    publish: (id) =>
      httpClient.request<Offer>({
        method: 'POST',
        path: `${base}/${id}/publish`,
        body: {},
      }),
    close: (id) =>
      httpClient.request<Offer>({
        method: 'POST',
        path: `${base}/${id}/close`,
        body: {},
      }),
  }
}

export const offerService: OfferService = createOfferService()
