import { getAppConfig } from '../config/env.ts'
import type { CatalogOffer, CatalogOfferPage, CatalogSearchParams } from '../types/offer.ts'
import { createHttpClient, type HttpClient } from './httpClient.ts'

export interface CatalogOfferService {
  list(params?: CatalogSearchParams, signal?: AbortSignal): Promise<CatalogOfferPage>
  get(id: number, signal?: AbortSignal): Promise<CatalogOffer>
}

export const CATALOG_MAX_QUERY_LENGTH = 100

/** Construit un chemin strictement encodé pour ``GET /api/v1/offers`` (#95, #132, #143). */
export function buildCatalogOffersPath(params: CatalogSearchParams = {}): string {
  const search = new URLSearchParams()
  const query = params.q?.trim()
  if (query) {
    search.set('q', query.slice(0, CATALOG_MAX_QUERY_LENGTH))
  }
  const location = params.location?.trim()
  if (location) {
    search.set('location', location.slice(0, CATALOG_MAX_QUERY_LENGTH))
  }
  if (params.page && params.page > 1) {
    search.set('page', String(params.page))
  }
  const encoded = search.toString()
  return encoded ? `/offers?${encoded}` : '/offers'
}

export function createCatalogOfferService(
  httpClient: HttpClient = createHttpClient(getAppConfig().apiBaseUrl),
): CatalogOfferService {
  return {
    list: (params = {}, signal) =>
      httpClient.request<CatalogOfferPage>({
        method: 'GET',
        path: buildCatalogOffersPath(params),
        ...(signal ? { signal } : {}),
      }),
    get: (id, signal) =>
      httpClient.request<CatalogOffer>({
        method: 'GET',
        path: `/offers/${id}`,
        ...(signal ? { signal } : {}),
      }),
  }
}

export const catalogOfferService: CatalogOfferService = createCatalogOfferService()
