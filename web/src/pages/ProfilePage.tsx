import { useEffect, useState, type FormEvent } from 'react'
import { evaluateRouteAccess } from '../auth/routeGuard.ts'
import { AppShell } from '../components/layout/AppShell.tsx'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { FormField } from '../components/ui/FormField.tsx'
import { Icon } from '../components/ui/Icon.tsx'
import { PasswordField } from '../components/ui/PasswordField.tsx'
import { SubmitButton } from '../components/ui/SubmitButton.tsx'
import { useAuth } from '../context/useAuth.ts'
import { accountService, type AccountService } from '../services/accountService.ts'
import {
  ApiClientError,
  ROLE_LABELS,
  type StudentProfile,
  type UserProfile,
} from '../types/auth.ts'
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
  const { status, user, markSessionExpired, updateUserName } = useAuth()
  const decision = evaluateRouteAccess(status, user)
  const redirectTarget = decision.action === 'redirect' ? decision.to : null

  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [profileMsg, setProfileMsg] = useState<string | null>(null)
  const [profileErr, setProfileErr] = useState<string | null>(null)
  const [isSavingProfile, setIsSavingProfile] = useState(false)

  // Profil académique étudiant enrichi
  const [studentProfile, setStudentProfile] = useState<StudentProfile | null>(null)
  const [filiere, setFiliere] = useState('')
  const [niveau, setNiveau] = useState('')
  const [telephone, setTelephone] = useState('')
  const [ville, setVille] = useState('')
  const [competences, setCompetences] = useState('')
  const [bio, setBio] = useState('')
  const [disponibilite, setDisponibilite] = useState('')
  const [urlPortfolio, setUrlPortfolio] = useState('')
  const [studentMsg, setStudentMsg] = useState<string | null>(null)
  const [studentErr, setStudentErr] = useState<string | null>(null)
  const [isSavingStudent, setIsSavingStudent] = useState(false)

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

        if (data.role === 'etudiant') {
          const sp = await service.getStudentProfile(controller.signal)
          if (controller.signal.aborted) return
          setStudentProfile(sp)
          setFiliere(sp.filiere)
          setNiveau(sp.niveau)
          setTelephone(sp.telephone)
          setVille(sp.ville)
          setCompetences(sp.competences)
          setBio(sp.bio)
          setDisponibilite(sp.disponibilite)
          setUrlPortfolio(sp.url_portfolio)
        }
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
      updateUserName(updated.first_name, updated.last_name)
      setProfileMsg('Vos informations personnelles ont été mises à jour.')
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        markSessionExpired()
        onNavigate('/connexion', { replace: true })
        return
      }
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

  async function handleSaveStudentProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSavingStudent) return
    setStudentErr(null)
    setStudentMsg(null)
    setIsSavingStudent(true)
    try {
      const updated = await service.updateStudentProfile({
        filiere,
        niveau,
        telephone,
        ville,
        competences,
        bio,
        disponibilite,
        url_portfolio: urlPortfolio,
      })
      setStudentProfile(updated)
      setStudentMsg(
        `Profil étudiant enregistré (complétude : ${updated.completude} %). Ces informations enrichissent vos candidatures et vos suggestions IA.`,
      )
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        markSessionExpired()
        onNavigate('/connexion', { replace: true })
        return
      }
      setStudentErr(
        err instanceof ApiClientError
          ? err.message
          : 'Impossible d’enregistrer votre profil étudiant.',
      )
    } finally {
      setIsSavingStudent(false)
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
      if (err instanceof ApiClientError && err.status === 401) {
        markSessionExpired()
        onNavigate('/connexion', { replace: true })
        return
      }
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
    <AppShell
      user={user}
      currentPath="/profil"
      title="Mon profil"
      subtitle="Gérez vos informations personnelles, votre profil académique et la sécurité de votre compte."
      onNavigate={onNavigate}
    >
      <div className="profile-layout">
      <aside className="admin-carte profile-summary" aria-label="Résumé du profil">
        <span className="profile-summary-icon"><Icon name="user" size={27} /></span>
        <h2>{[profile?.first_name ?? user.first_name, profile?.last_name ?? user.last_name].join(' ').trim() || user.email}</h2>
        <p>{ROLE_LABELS[user.role]}</p>
        <nav aria-label="Sections du profil">
          <a href="#profile-account"><Icon name="user" size={16} /> Compte</a>
          {user.role === 'etudiant' && <a href="#titre-profil-academique"><Icon name="clipboard" size={16} /> Profil académique</a>}
          <a href="#profile-security"><Icon name="shield" size={16} /> Sécurité</a>
        </nav>
      </aside>
      <div className="profile-sections">
      <section className="admin-carte" aria-labelledby="profile-account">
        <header className="ui-panel-header profile-section-header">
          <span className="ui-icon-tile"><Icon name="user" /></span>
          <div>
            <h2 id="profile-account" className="admin-section-titre">Informations du compte</h2>
            <p className="admin-section-desc">Vérifiez votre identité et mettez à jour votre nom.</p>
          </div>
        </header>
        <dl className="profil-grille">
          <div className="profil-item">
            <dt>Adresse e-mail</dt>
            <dd>{profile?.email ?? user.email}</dd>
          </div>
          <div className="profil-item">
            <dt>Rôle</dt>
            <dd>{ROLE_LABELS[profile?.role ?? user.role]}</dd>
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
                    Configurer la double authentification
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

      {user.role === 'etudiant' ? (
        <section className="admin-carte" aria-labelledby="titre-profil-academique">
          <header className="ui-panel-header profile-section-header">
            <span className="ui-icon-tile"><Icon name="clipboard" /></span>
            <div>
              <h2 id="titre-profil-academique" className="admin-section-titre">
                Profil académique &amp; compétences
              </h2>
              <p className="admin-section-desc">
                Visible par les entreprises auxquelles vous postulez et utilisé (après anonymisation)
                pour vos recommandations d’offres IA.
              </p>
            </div>
          </header>
          {studentProfile && (
            <div className="profile-progress">
              <label htmlFor="profile-progress">Profil complété <strong>{studentProfile.completude} %</strong></label>
              <progress id="profile-progress" max={100} value={studentProfile.completude} />
            </div>
          )}

          {studentMsg ? <AlertBanner variant="success" message={studentMsg} /> : null}
          {studentErr ? <AlertBanner variant="error" message={studentErr} /> : null}

          <form className="formulaire" onSubmit={(e) => void handleSaveStudentProfile(e)} noValidate>
            <div className="champs-doubles">
              <FormField
                id="student-filiere"
                name="filiere"
                label="Filière / spécialité"
                placeholder="Ex. Ingénierie Réseaux et Systèmes d’Information (IRISI)"
                value={filiere}
                onChange={setFiliere}
                disabled={isSavingStudent}
                maxLength={120}
              />
              <FormField
                id="student-niveau"
                name="niveau"
                label="Niveau d’études"
                placeholder="Ex. 3e année cycle ingénieur (Bac+5)"
                value={niveau}
                onChange={setNiveau}
                disabled={isSavingStudent}
                maxLength={80}
              />
            </div>

            <div className="champs-doubles">
              <FormField
                id="student-ville"
                name="ville"
                label="Ville"
                placeholder="Ex. Marrakech"
                value={ville}
                onChange={setVille}
                disabled={isSavingStudent}
                maxLength={100}
              />
              <FormField
                id="student-telephone"
                name="telephone"
                label="Téléphone"
                placeholder="Ex. +212 6 00 00 00 00"
                value={telephone}
                onChange={setTelephone}
                disabled={isSavingStudent}
                maxLength={30}
              />
            </div>

            <div className="champs-doubles">
              <FormField
                id="student-disponibilite"
                name="disponibilite"
                label="Disponibilité souhaitée"
                placeholder="Ex. Février 2027 — 6 mois"
                value={disponibilite}
                onChange={setDisponibilite}
                disabled={isSavingStudent}
                maxLength={120}
              />
              <FormField
                id="student-portfolio"
                name="url_portfolio"
                type="text"
                label="Lien portfolio / GitHub (HTTPS)"
                placeholder="https://github.com/votre-profil"
                value={urlPortfolio}
                onChange={setUrlPortfolio}
                disabled={isSavingStudent}
                maxLength={255}
              />
            </div>

            <div className="champ">
              <label className="champ-label" htmlFor="student-competences">
                Compétences techniques et outils (séparés par des virgules)
              </label>
              <textarea
                id="student-competences"
                className="champ-input champ-zone"
                rows={3}
                maxLength={1500}
                placeholder="Ex. Python, Django, React, TypeScript, Docker, PostgreSQL, OWASP ASVS…"
                value={competences}
                disabled={isSavingStudent}
                onChange={(e) => setCompetences(e.target.value)}
              />
            </div>

            <div className="champ">
              <label className="champ-label" htmlFor="student-bio">
                Présentation &amp; projet professionnel
              </label>
              <textarea
                id="student-bio"
                className="champ-input champ-zone"
                rows={4}
                maxLength={2000}
                placeholder="Décrivez votre parcours, vos projets majeurs et le type de stage PFE recherché…"
                value={bio}
                disabled={isSavingStudent}
                onChange={(e) => setBio(e.target.value)}
              />
            </div>

            <SubmitButton
              label="Enregistrer mon profil académique"
              loadingLabel="Enregistrement…"
              isLoading={isSavingStudent}
            />
          </form>
        </section>
      ) : null}

      <section className="admin-carte" aria-labelledby="profile-security">
        <header className="ui-panel-header profile-section-header">
          <span className="ui-icon-tile"><Icon name="lock" /></span>
          <div>
            <h2 id="profile-security" className="admin-section-titre">Sécurité du compte</h2>
            <p className="admin-section-desc">Modifiez votre mot de passe.</p>
          </div>
        </header>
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
      </div>
      </div>
    </AppShell>
  )
}
