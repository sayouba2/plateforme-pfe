import { useEffect, useState, type FormEvent } from 'react'
import { accountService, type AccountService } from '../../services/accountService.ts'
import { recruitmentService, type RecruitmentService } from '../../services/recruitmentService.ts'
import { ApiClientError, type CompanyTutor } from '../../types/auth.ts'
import { STAGE_STATUS_LABELS, type AdminStage } from '../../types/internships.ts'
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../../validation/authValidation.ts'
import { AlertBanner } from '../ui/AlertBanner.tsx'
import { FormField } from '../ui/FormField.tsx'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { PasswordField } from '../ui/PasswordField.tsx'
import { displayPersonName, personInitials } from './companyIdentity.ts'

interface CompanyTutorsPanelProps {
  readonly accounts?: AccountService
  readonly recruitment?: RecruitmentService
}

export function CompanyTutorsPanel({
  accounts = accountService,
  recruitment = recruitmentService,
}: CompanyTutorsPanelProps) {
  const [tutors, setTutors] = useState<readonly CompanyTutor[]>([])
  const [stages, setStages] = useState<readonly AdminStage[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  const [createError, setCreateError] = useState<string | null>(null)
  const [createSuccess, setCreateSuccess] = useState<string | null>(null)
  const [assignError, setAssignError] = useState<string | null>(null)
  const [assignSuccess, setAssignSuccess] = useState<string | null>(null)

  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [poste, setPoste] = useState('')
  const [password, setPassword] = useState('')
  const [isCreating, setIsCreating] = useState(false)

  const [selectedTutorByStage, setSelectedTutorByStage] = useState<Record<number, string>>({})
  const [assigningStageId, setAssigningStageId] = useState<number | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    Promise.all([
      accounts.listCompanyTutors(controller.signal),
      recruitment.listCompanyStages(1, controller.signal),
    ]).then(
      ([tutorsRes, stagesRes]) => {
        if (!active || controller.signal.aborted) return
        setTutors(tutorsRes.results)
        setStages(stagesRes.results)
        setIsLoading(false)
      },
      (err: unknown) => {
        if (!active || controller.signal.aborted) return
        setLoadError(
          err instanceof ApiClientError
            ? err.message
            : 'Impossible de charger les tuteurs et les stages.',
        )
        setIsLoading(false)
      },
    )
    return () => {
      active = false
      controller.abort()
    }
  }, [accounts, recruitment, reloadTick])

  async function handleCreateTutor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isCreating || isLoading) return
    setCreateError(null)
    setCreateSuccess(null)
    if (!firstName.trim() || !lastName.trim() || !email.trim() || password.length < PASSWORD_MIN_LENGTH) {
      setCreateError(
        `Renseignez le prénom, le nom, l’e-mail et un mot de passe d’au moins ${PASSWORD_MIN_LENGTH} caractères.`,
      )
      return
    }
    setIsCreating(true)
    try {
      const created = await accounts.createCompanyTutor({
        first_name: firstName,
        last_name: lastName,
        email,
        poste,
        password,
      })
      setTutors((prev) => [created, ...prev])
      setFirstName('')
      setLastName('')
      setEmail('')
      setPoste('')
      setPassword('')
      setCreateSuccess(
        `Compte tuteur créé pour ${displayPersonName(created)}. Un e-mail de bienvenue a été envoyé ; transmettez-lui le mot de passe initial (ou invitez-le à utiliser « Mot de passe oublié »).`,
      )
    } catch (err) {
      setCreateError(
        err instanceof ApiClientError ? err.message : 'Impossible de créer ce compte tuteur.',
      )
    } finally {
      setIsCreating(false)
    }
  }

  async function handleAssignTutor(stageId: number) {
    const rawId = selectedTutorByStage[stageId]
    const tutorId = Number(rawId)
    if (!Number.isInteger(tutorId) || tutorId <= 0 || assigningStageId !== null) return
    setAssigningStageId(stageId)
    setAssignError(null)
    setAssignSuccess(null)
    try {
      const updated = await recruitment.assignStageTutor(stageId, tutorId)
      setStages((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))
      setAssignSuccess(`Tuteur affecté à ${displayPersonName(updated.student)}.`)
    } catch (err) {
      setAssignError(
        err instanceof ApiClientError ? err.message : 'Impossible d’affecter ce tuteur.',
      )
    } finally {
      setAssigningStageId(null)
    }
  }

  return (
    <div className="stack-vertical">
      {loadError ? (
        <div className="company-retry">
          <AlertBanner variant="error" message={loadError} />
          <IconButton
            icon="refresh"
            label="Réessayer le chargement des tuteurs et des stagiaires"
            disabled={isCreating || assigningStageId !== null}
            onClick={() => {
              setLoadError(null)
              setIsLoading(true)
              setReloadTick((tick) => tick + 1)
            }}
          />
        </div>
      ) : null}

      <div className="company-tutor-grid">
        <section className="company-panel" aria-labelledby="titre-creation-tuteur">
          <div className="company-panel-head">
            <div>
              <h2 id="titre-creation-tuteur"><Icon name="user" size={20} /> Créer un compte tuteur</h2>
              <p>Le tuteur pourra suivre les rapports et évaluer les stagiaires qui lui sont affectés.</p>
            </div>
          </div>
          {createSuccess ? <AlertBanner variant="success" message={createSuccess} /> : null}
          {createError ? <AlertBanner variant="error" message={createError} /> : null}

          <form className="formulaire" onSubmit={(e) => void handleCreateTutor(e)} noValidate>
            <div className="champs-doubles">
              <FormField
                id="tuteur-prenom"
                name="first_name"
                label="Prénom"
                value={firstName}
                onChange={setFirstName}
                required
                disabled={isCreating}
                maxLength={150}
              />
              <FormField
                id="tuteur-nom"
                name="last_name"
                label="Nom"
                value={lastName}
                onChange={setLastName}
                required
                disabled={isCreating}
                maxLength={150}
              />
            </div>
            <div className="champs-doubles">
              <FormField
                id="tuteur-email"
                name="email"
                type="email"
                label="Adresse e-mail professionnelle"
                value={email}
                onChange={setEmail}
                required
                disabled={isCreating}
                maxLength={150}
              />
              <FormField
                id="tuteur-poste"
                name="poste"
                label="Poste / fonction (facultatif)"
                value={poste}
                onChange={setPoste}
                disabled={isCreating}
                maxLength={120}
              />
            </div>
            <PasswordField
              id="tuteur-mdp"
              name="password"
              label="Mot de passe initial"
              value={password}
              onChange={setPassword}
              hint={`${PASSWORD_MIN_LENGTH} caractères minimum`}
              autoComplete="new-password"
              required
              disabled={isCreating}
              maxLength={PASSWORD_MAX_LENGTH}
            />
            <button type="submit" className="bouton-auth-principal" disabled={isCreating || isLoading}>
              <Icon name="plus" size={16} /> {isCreating ? 'Création en cours…' : 'Créer le compte tuteur'}
            </button>
          </form>
        </section>
        <section className="company-panel company-tutor-directory" aria-labelledby="company-tutor-directory">
          <div className="company-panel-head">
            <h2 id="company-tutor-directory"><Icon name="users" size={20} /> Tuteurs de l’entreprise</h2>
            {!isLoading && !loadError ? <span className="company-panel-count">{tutors.length}</span> : null}
          </div>
          {isLoading ? <p className="company-empty-inline" role="status">Chargement des tuteurs…</p> : null}
          {!isLoading && !loadError && tutors.length === 0 ? (
            <p className="company-empty-inline">Créez un compte pour ajouter votre premier tuteur.</p>
          ) : null}
          {tutors.length ? (
            <ul className="company-tutor-list">
              {tutors.map((tutor) => (
                <li key={tutor.id}>
                  <div className="company-person-line">
                    <span className="company-avatar" aria-hidden="true">{personInitials(tutor)}</span>
                    <div>
                      <strong>{displayPersonName(tutor)}</strong>
                      <span className="company-row-meta">{tutor.poste || tutor.email}</span>
                    </div>
                  </div>
                  <span className={`admin-statut ${tutor.is_active ? 'admin-statut--succes' : 'company-badge-neutral'}`}>
                    {tutor.is_active ? 'Actif' : 'Inactif'}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>

      <section className="company-panel" aria-labelledby="titre-stages-tuteurs">
        <div className="company-panel-head">
          <div>
            <h2 id="titre-stages-tuteurs"><Icon name="clipboard" size={20} /> Affectation des tuteurs</h2>
            <p>Choisissez un tuteur pour chaque stagiaire de votre entreprise.</p>
          </div>
          {!isLoading && !loadError ? (
            <span className="company-panel-count">
              {stages.length} stagiaire{stages.length === 1 ? '' : 's'}
            </span>
          ) : null}
        </div>

        {assignSuccess ? <AlertBanner variant="success" message={assignSuccess} /> : null}
        {assignError ? <AlertBanner variant="error" message={assignError} /> : null}
        {isLoading ? (
          <AlertBanner variant="info" message="Chargement des stagiaires…" />
        ) : stages.length === 0 ? (
          !loadError ? (
            <div className="company-empty">
              <span className="company-icon-tile"><Icon name="clipboard" size={22} /></span>
              <strong>Aucun stage actif</strong>
              <p>Un stagiaire apparaît ici après la validation de sa convention.</p>
            </div>
          ) : null
        ) : (
          <div className="table-wrapper company-table-wrap" role="region" aria-labelledby="titre-stages-tuteurs">
            <table className="admin-table company-table">
              <thead>
                <tr>
                  <th scope="col">Stagiaire</th>
                  <th scope="col">Offre</th>
                  <th scope="col">Statut</th>
                  <th scope="col">Tuteur actuel</th>
                  <th scope="col">Affecter un tuteur</th>
                </tr>
              </thead>
              <tbody>
                {stages.map((stage) => (
                  <tr key={stage.id}>
                    <th scope="row">
                      <div className="company-person-line">
                        <span className="company-avatar" aria-hidden="true">{personInitials(stage.student)}</span>
                        <span>{displayPersonName(stage.student)}</span>
                      </div>
                    </th>
                    <td data-label="Offre">{stage.offer_title}</td>
                    <td data-label="Statut">
                      <span className="admin-statut admin-statut--succes">
                        {STAGE_STATUS_LABELS[stage.statut]}
                      </span>
                    </td>
                    <td data-label="Tuteur actuel">
                      {stage.tuteur_entreprise
                        ? `${stage.tuteur_entreprise.first_name} ${stage.tuteur_entreprise.last_name}`
                        : 'Non affecté'}
                    </td>
                    <td data-label="Affecter un tuteur">
                      <div className="inline-assign">
                        <select
                          aria-label={`Choisir un tuteur pour ${stage.student.first_name} ${stage.student.last_name}`}
                          className="champ-input"
                          value={
                            selectedTutorByStage[stage.id] ??
                            (stage.tuteur_entreprise ? String(stage.tuteur_entreprise.id) : '')
                          }
                          onChange={(e) =>
                            setSelectedTutorByStage((prev) => ({
                              ...prev,
                              [stage.id]: e.target.value,
                            }))
                          }
                        >
                          <option value="">Sélectionner un tuteur…</option>
                          {tutors
                            .filter((t) => t.is_active)
                            .map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.first_name} {t.last_name}
                                {t.poste ? ` (${t.poste})` : ''}
                              </option>
                            ))}
                        </select>
                        <IconButton
                          icon="check"
                          label={assigningStageId === stage.id
                            ? 'Affectation en cours'
                            : `Affecter le tuteur de ${displayPersonName(stage.student)}`}
                          disabled={
                            assigningStageId !== null || !selectedTutorByStage[stage.id]
                          }
                          onClick={() => void handleAssignTutor(stage.id)}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
