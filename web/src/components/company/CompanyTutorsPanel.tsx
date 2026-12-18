import { useEffect, useState, type FormEvent } from 'react'
import { accountService, type AccountService } from '../../services/accountService.ts'
import { recruitmentService, type RecruitmentService } from '../../services/recruitmentService.ts'
import { ApiClientError, type CompanyTutor } from '../../types/auth.ts'
import { STAGE_STATUS_LABELS, type AdminStage } from '../../types/internships.ts'
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../../validation/authValidation.ts'
import { AlertBanner } from '../ui/AlertBanner.tsx'
import { FormField } from '../ui/FormField.tsx'
import { PasswordField } from '../ui/PasswordField.tsx'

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
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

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
        setErrorMessage(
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
  }, [accounts, recruitment])

  async function handleCreateTutor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isCreating) return
    setErrorMessage(null)
    setSuccessMessage(null)
    if (!firstName.trim() || !lastName.trim() || !email.trim() || password.length < PASSWORD_MIN_LENGTH) {
      setErrorMessage(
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
      setSuccessMessage(`Compte tuteur créé pour ${created.first_name} ${created.last_name}.`)
    } catch (err) {
      setErrorMessage(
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
    setErrorMessage(null)
    setSuccessMessage(null)
    try {
      const updated = await recruitment.assignStageTutor(stageId, tutorId)
      setStages((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))
      setSuccessMessage('Tuteur affecté au stage avec succès.')
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Impossible d’affecter ce tuteur.',
      )
    } finally {
      setAssigningStageId(null)
    }
  }

  return (
    <div className="stack-vertical">
      {successMessage ? <AlertBanner variant="success" message={successMessage} /> : null}
      {errorMessage ? <AlertBanner variant="error" message={errorMessage} /> : null}

      <section className="admin-carte" aria-labelledby="titre-creation-tuteur">
        <div>
          <h2 id="titre-creation-tuteur" className="admin-section-titre">
            Créer un compte tuteur entreprise
          </h2>
          <p className="admin-section-desc">
            Les tuteurs rattachés à votre entreprise accèdent uniquement aux stagiaires qui leur
            sont affectés pour suivre les rapports et soumettre la fiche d’évaluation.
          </p>
        </div>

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
          <button type="submit" className="bouton-auth-principal" disabled={isCreating}>
            {isCreating ? 'Création en cours…' : 'Créer le compte tuteur'}
          </button>
        </form>
      </section>

      <section className="admin-carte" aria-labelledby="titre-stages-tuteurs">
        <div>
          <h2 id="titre-stages-tuteurs" className="admin-section-titre">
            Stagiaires en cours &amp; affectation des tuteurs ({stages.length})
          </h2>
          <p className="admin-section-desc">
            Affectez un tuteur de votre entreprise à chaque stagiaire validé.
          </p>
        </div>

        {isLoading ? (
          <AlertBanner variant="info" message="Chargement des stagiaires…" />
        ) : stages.length === 0 ? (
          <AlertBanner
            variant="info"
            message="Aucun stage actif dans votre entreprise pour le moment."
          />
        ) : (
          <div className="table-wrapper" tabIndex={0} role="region" aria-labelledby="titre-stages-tuteurs">
            <table className="admin-table">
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
                      {stage.student.first_name} {stage.student.last_name}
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
                          aria-label={`Choisir un tuteur pour ${stage.student.first_name}`}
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
                          {tutors.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.first_name} {t.last_name}
                              {t.poste ? ` (${t.poste})` : ''}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="bouton-secondaire-espace"
                          disabled={
                            assigningStageId === stage.id || !selectedTutorByStage[stage.id]
                          }
                          onClick={() => void handleAssignTutor(stage.id)}
                        >
                          {assigningStageId === stage.id ? 'Affectation…' : 'Affecter'}
                        </button>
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
