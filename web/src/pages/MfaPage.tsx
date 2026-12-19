import { useEffect, useState, type FormEvent } from 'react'
import { evaluateRouteAccess, homePathFor } from '../auth/routeGuard.ts'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { FormField } from '../components/ui/FormField.tsx'
import { SubmitButton } from '../components/ui/SubmitButton.tsx'
import { useAuth } from '../context/useAuth.ts'
import { accountService, type AccountService } from '../services/accountService.ts'
import {
  ApiClientError,
  type MfaSetupResult,
  type MfaStatus,
} from '../types/auth.ts'

interface MfaPageProps {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
  readonly service?: AccountService
}

export function MfaPage({ onNavigate, service = accountService }: MfaPageProps) {
  const { status, user, markSessionExpired, logout } = useAuth()
  const decision = evaluateRouteAccess(status, user)
  const redirectTarget = decision.action === 'redirect' ? decision.to : null

  const [mfaStatus, setMfaStatus] = useState<MfaStatus | null>(null)
  const [setupData, setSetupData] = useState<MfaSetupResult | null>(null)
  const [recoveryCodes, setRecoveryCodes] = useState<readonly string[] | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [isFetchingStatus, setIsFetchingStatus] = useState(true)

  useEffect(() => {
    if (redirectTarget) {
      onNavigate(redirectTarget, { replace: true })
    }
  }, [redirectTarget, onNavigate])

  useEffect(() => {
    if (decision.action !== 'verify' || !user) return
    if (user.role !== 'administrateur') {
      onNavigate(homePathFor(user.role), { replace: true })
      return
    }
    const controller = new AbortController()
    async function load() {
      try {
        const res = await service.getMfaStatus(controller.signal)
        if (controller.signal.aborted) return
        setMfaStatus(res)
        if (res.mfa_verifie) {
          onNavigate('/administration', { replace: true })
        }
      } catch (err) {
        if (controller.signal.aborted) return
        if (err instanceof ApiClientError && err.status === 401) {
          markSessionExpired()
          onNavigate('/connexion', { replace: true })
          return
        }
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'Impossible de charger l’état MFA de votre compte.',
        )
      } finally {
        if (!controller.signal.aborted) setIsFetchingStatus(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [decision.action, user, service, markSessionExpired, onNavigate])

  async function handleStartSetup() {
    if (isLoading) return
    setError(null)
    setIsLoading(true)
    try {
      const data = await service.setupMfa()
      setSetupData(data)
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Impossible d’initier la configuration TOTP.',
      )
    } finally {
      setIsLoading(false)
    }
  }

  async function handleSubmitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isLoading) return
    const trimmed = code.trim()
    if (trimmed.length < 6) {
      setError('Saisissez un code à 6 chiffres ou un code de secours valide.')
      return
    }
    setError(null)
    setIsLoading(true)
    try {
      if (mfaStatus?.mfa_actif) {
        await service.verifyMfa(trimmed)
        onNavigate('/administration', { replace: true })
      } else {
        const result = await service.confirmMfa(trimmed)
        setRecoveryCodes(result.recovery_codes)
        setSetupData(null)
        setCode('')
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Code de vérification invalide.',
      )
    } finally {
      setIsLoading(false)
    }
  }

  if (decision.action === 'loading' || isFetchingStatus) {
    return (
      <AuthLayout titre="Double authentification (MFA)">
        <AlertBanner variant="info" message="Vérification de l’état MFA…" />
      </AuthLayout>
    )
  }

  if (decision.action === 'redirect' || !user) return null

  if (recoveryCodes) {
    return (
      <AuthLayout
        titre="MFA activé — Codes de secours"
        sousTitre="Conservez ces 8 codes de secours à usage unique dans un gestionnaire sécurisé. Ils ne seront plus affichés."
      >
        <AlertBanner
          variant="success"
          message="Votre double authentification TOTP est désormais active."
        />
        <ul className="mfa-codes-liste">
          {recoveryCodes.map((rc) => (
            <li key={rc} className="mfa-code-item">
              <code>{rc}</code>
            </li>
          ))}
        </ul>
        <div className="auth-actions-centre">
          <button
            type="button"
            className="bouton-auth-principal"
            onClick={() => onNavigate('/administration', { replace: true })}
          >
            Accéder à l’administration
          </button>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      titre={mfaStatus?.mfa_actif ? 'Vérification MFA (TOTP)' : 'Configurer le MFA administrateur'}
      sousTitre={
        mfaStatus?.mfa_actif
          ? 'Saisissez le code à 6 chiffres de votre application d’authentification ou un code de secours.'
          : 'L’accès administrateur requiert l’activation d’un second facteur TOTP (RFC 6238).'
      }
    >
      {error ? <AlertBanner variant="error" message={error} /> : null}

      {mfaStatus?.mfa_actif ? (
        <form className="formulaire" onSubmit={handleSubmitCode} noValidate>
          <FormField
            id="mfa-verify-code"
            name="code"
            label="Code TOTP ou code de secours"
            autoComplete="one-time-code"
            value={code}
            onChange={setCode}
            placeholder="123456 ou XXXX-XXXX"
            required
            disabled={isLoading}
            maxLength={16}
          />
          <SubmitButton
            label="Valider et accéder à l’administration"
            loadingLabel="Vérification…"
            isLoading={isLoading}
          />
        </form>
      ) : !setupData ? (
        <div className="formulaire">
          <button
            type="button"
            className="bouton-auth-principal"
            onClick={handleStartSetup}
            disabled={isLoading}
          >
            {isLoading ? 'Génération…' : 'Générer ma clé TOTP'}
          </button>
        </div>
      ) : (
        <form className="formulaire" onSubmit={handleSubmitCode} noValidate>
          <div className="mfa-secret-bloc">
            <p className="champ-label">Clé secrète Base32 (à saisir dans votre application TOTP)</p>
            <p className="mfa-secret-valeur">
              <code>{setupData.secret}</code>
            </p>
            <p className="champ-aide">
              URI d’enrôlement : <code>{setupData.otpauth_uri}</code>
            </p>
          </div>
          <FormField
            id="mfa-confirm-code"
            name="code"
            label="Code à 6 chiffres généré par l’application"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={setCode}
            placeholder="123456"
            required
            disabled={isLoading}
            maxLength={6}
          />
          <SubmitButton
            label="Confirmer et activer le MFA"
            loadingLabel="Activation…"
            isLoading={isLoading}
          />
        </form>
      )}

      <p className="auth-pied-carte">
        <button
          type="button"
          className="lien-texte bouton-lien-neutre"
          onClick={() => {
            void logout().then(() => onNavigate('/connexion', { replace: true }))
          }}
        >
          Se déconnecter
        </button>
      </p>
    </AuthLayout>
  )
}
