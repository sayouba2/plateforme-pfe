import { useEffect, useState, type FormEvent } from 'react'
import { evaluateRouteAccess, homePathFor } from '../auth/routeGuard.ts'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { FormField } from '../components/ui/FormField.tsx'
import { PasswordField } from '../components/ui/PasswordField.tsx'
import { SubmitButton } from '../components/ui/SubmitButton.tsx'
import { useAuth } from '../context/useAuth.ts'
import { accountService, type AccountService } from '../services/accountService.ts'
import { ApiClientError, type UserProfile } from '../types/auth.ts'
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  REGISTRATION_TEXT_MAX_LENGTH,
  validatePasswordLength,
} from '../validation/authValidation.ts'

interface ProfilePageProps {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
  readonly service?: AccountService
}

export function ProfilePage({ onNavigate, service = accountService }: ProfilePageProps) {
  const { status, user, markSessionExpired } = useAuth()
  const decision = evaluateRouteAccess(status, user)
  const redirectTarget = decision.action === 'redirect' ? decision.to : null

  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [profileMsg, setProfileMsg] = useState<string | null>(null)
  const [profileErr, setProfileErr] = useState<string | null>(null)
  const [isSavingProfile, setIsSavingProfile] = useState(false)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [pwdMsg, setPwdMsg] = useState<string | null>(null)
  const [pwdErr, setPwdErr] = useState<string | null>(null)
  const [isSavingPwd, setIsSavingPwd] = useState(false)

  useEffect(() => {
    if (redirectTarget) {
      onNavigate(redirectTarget, { replace: true })
    }
  }, [redirectTarget, onNavigate])

  useEffect(() => {
    if (decision.action !== 'verify' || !user) return
    const controller = new AbortController()
    async function load() {
      try {
        const data = await service.getProfile(controller.signal)
        if (controller.signal.aborted) return
        setProfile(data)
        setFirstName(data.first_name)
        setLastName(data.last_name)
      } catch (err) {
        if (controller.signal.aborted) return
        if (err instanceof ApiClientError && err.status === 401) {
          markSessionExpired()
          onNavigate('/connexion', { replace: true })
          return
        }
        setProfileErr(
          err instanceof ApiClientError ? err.message : 'Impossible de charger votre profil.',
        )
      }
    }
    void load()
    return () => controller.abort()
  }, [decision.action, user, service, markSessionExpired, onNavigate])

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSavingProfile) return
    setProfileErr(null)
    setProfileMsg(null)
    if (!firstName.trim() || !lastName.trim()) {
      setProfileErr('Le nom et le prénom sont obligatoires.')
      return
    }
    setIsSavingProfile(true)
    try {
      const updated = await service.updateProfile({
        first_name: firstName,
        last_name: lastName,
      })
      setProfile(updated)
      setFirstName(updated.first_name)
      setLastName(updated.last_name)
      setProfileMsg('Votre profil a été mis à jour.')
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'MFA_REQUIRED') {
        onNavigate('/mfa', { replace: true })
        return
      }
      setProfileErr(
        err instanceof ApiClientError ? err.message : 'La mise à jour du profil a échoué.',
      )
    } finally {
      setIsSavingProfile(false)
    }
  }

  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSavingPwd) return
    setPwdErr(null)
    setPwdMsg(null)
    if (!currentPassword) {
      setPwdErr('Le mot de passe actuel est obligatoire.')
      return
    }
    const lenErr = validatePasswordLength(newPassword)
    if (lenErr) {
      setPwdErr(lenErr)
      return
    }
    if (newPassword !== confirmPassword) {
      setPwdErr('Les deux nouveaux mots de passe ne correspondent pas.')
      return
    }
    setIsSavingPwd(true)
    try {
      await service.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPwdMsg('Mot de passe mis à jour. Toutes vos autres sessions ont été révoquées.')
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'MFA_REQUIRED') {
        onNavigate('/mfa', { replace: true })
        return
      }
      setPwdErr(
        err instanceof ApiClientError
          ? err.message
          : 'Impossible de modifier le mot de passe.',
      )
    } finally {
      setIsSavingPwd(false)
    }
  }

  if (decision.action === 'loading' || (!profile && !profileErr)) {
    return (
      <AuthLayout titre="Mon profil">
        <AlertBanner variant="info" message="Chargement du profil…" />
      </AuthLayout>
    )
  }

  if (decision.action === 'redirect' || !user) return null

  return (
    <div className="espace-ecran admin-ecran">
      <main className="admin-conteneur">
        <header className="admin-entete">
          <div>
            <h1 className="espace-titre admin-titre">Mon profil (F03)</h1>
            <p className="espace-sous-titre admin-sous-titre">
              Les champs protégés (adresse e-mail et rôle) sont en lecture seule.
            </p>
          </div>
          <div className="admin-entete-actions">
            <button
              type="button"
              className="bouton-secondaire-espace"
              onClick={() => onNavigate(homePathFor(user.role))}
            >
              Retour à mon espace
            </button>
          </div>
        </header>

        <section className="admin-carte">
          <h2 className="admin-section-titre">Informations du compte</h2>
          <dl className="profil-grille">
            <div className="profil-item">
              <dt>Adresse e-mail (protégée)</dt>
              <dd>{profile?.email ?? user.email}</dd>
            </div>
            <div className="profil-item">
              <dt>Rôle (protégé)</dt>
              <dd>{profile?.role ?? user.role}</dd>
            </div>
            {user.role === 'administrateur' ? (
              <div className="profil-item">
                <dt>Double authentification (MFA TOTP)</dt>
                <dd>
                  <span
                    className={`admin-statut ${
                      profile?.mfa_actif ? 'admin-statut--succes' : 'admin-statut--attente'
                    }`}
                  >
                    {profile?.mfa_actif ? 'Activée' : 'Non activée'}
                  </span>{' '}
                  {!profile?.mfa_actif ? (
                    <button
                      type="button"
                      className="bouton-secondaire-espace"
                      onClick={() => onNavigate('/mfa')}
                    >
                      Configurer le MFA
                    </button>
                  ) : null}
                </dd>
              </div>
            ) : null}
          </dl>

          {profileMsg ? <AlertBanner variant="success" message={profileMsg} /> : null}
          {profileErr ? <AlertBanner variant="error" message={profileErr} /> : null}

          <form className="formulaire" onSubmit={handleSaveProfile} noValidate>
            <div className="champs-doubles">
              <FormField
                id="profile-first-name"
                name="firstName"
                label="Prénom"
                value={firstName}
                onChange={setFirstName}
                autoComplete="given-name"
                required
                disabled={isSavingProfile}
                maxLength={REGISTRATION_TEXT_MAX_LENGTH}
              />
              <FormField
                id="profile-last-name"
                name="lastName"
                label="Nom"
                value={lastName}
                onChange={setLastName}
                autoComplete="family-name"
                required
                disabled={isSavingProfile}
                maxLength={REGISTRATION_TEXT_MAX_LENGTH}
              />
            </div>
            <SubmitButton
              label="Enregistrer mes informations"
              loadingLabel="Enregistrement…"
              isLoading={isSavingProfile}
            />
          </form>
        </section>

        <section className="admin-carte">
          <h2 className="admin-section-titre">Changer mon mot de passe</h2>
          {pwdMsg ? <AlertBanner variant="success" message={pwdMsg} /> : null}
          {pwdErr ? <AlertBanner variant="error" message={pwdErr} /> : null}
          <form className="formulaire" onSubmit={handleChangePassword} noValidate>
            <PasswordField
              id="profile-current-password"
              name="currentPassword"
              label="Mot de passe actuel"
              value={currentPassword}
              onChange={setCurrentPassword}
              autoComplete="current-password"
              required
              disabled={isSavingPwd}
              maxLength={PASSWORD_MAX_LENGTH}
            />
            <PasswordField
              id="profile-new-password"
              name="newPassword"
              label="Nouveau mot de passe"
              value={newPassword}
              onChange={setNewPassword}
              autoComplete="new-password"
              hint={`${PASSWORD_MIN_LENGTH} à ${PASSWORD_MAX_LENGTH} caractères`}
              required
              disabled={isSavingPwd}
              maxLength={PASSWORD_MAX_LENGTH}
            />
            <PasswordField
              id="profile-confirm-password"
              name="confirmPassword"
              label="Confirmer le nouveau mot de passe"
              value={confirmPassword}
              onChange={setConfirmPassword}
              autoComplete="new-password"
              required
              disabled={isSavingPwd}
              maxLength={PASSWORD_MAX_LENGTH}
            />
            <SubmitButton
              label="Mettre à jour le mot de passe"
              loadingLabel="Mise à jour…"
              isLoading={isSavingPwd}
            />
          </form>
        </section>
      </main>
    </div>
  )
}
