import { useEffect, useState } from 'react'
import type { SubmitEvent } from 'react'
import { envoyer, ErreurApi, obtenirCompte } from './api.ts'
import type { Compte } from './api.ts'

function messageErreur(erreur: unknown, message: string) {
  if (!(erreur instanceof ErreurApi)) {
    return 'Le service est momentanément indisponible. Réessayez dans un instant.'
  }
  if (erreur.statut === 429) {
    return 'Trop de demandes. Attendez un instant avant de réessayer.'
  }
  if (erreur.code === 'CSRF_FAILED') {
    return 'La vérification de sécurité a échoué. Actualisez la page puis réessayez.'
  }
  return message
}

function messageInscription(erreur: unknown) {
  if (erreur instanceof ErreurApi && erreur.statut === 422) {
    if (erreur.champs.includes('email')) {
      return 'Saisissez une adresse e-mail institutionnelle valide.'
    }
    if (erreur.champs.includes('password')) {
      return 'Choisissez un mot de passe d’au moins 12 caractères, difficile à deviner.'
    }
    return 'Vérifiez les informations saisies.'
  }
  return messageErreur(erreur, 'L’inscription a échoué. Réessayez dans un instant.')
}

export function Inscription() {
  const [occupe, setOccupe] = useState(false)
  const [envoye, setEnvoye] = useState(false)
  const [erreur, setErreur] = useState('')
  const [confirmationIncorrecte, setConfirmationIncorrecte] = useState(false)

  async function inscrire(evenement: SubmitEvent<HTMLFormElement>) {
    evenement.preventDefault()
    const formulaire = evenement.currentTarget
    const champs = new FormData(formulaire)
    const motDePasse = String(champs.get('password'))
    setErreur('')
    if (motDePasse !== champs.get('password_confirmation')) {
      setConfirmationIncorrecte(true)
      const confirmation = formulaire.elements.namedItem('password_confirmation')
      if (confirmation instanceof HTMLInputElement) {
        confirmation.focus()
      }
      return
    }

    setConfirmationIncorrecte(false)
    setOccupe(true)
    try {
      await envoyer('auth/register/student', {
        first_name: String(champs.get('first_name')).trim(),
        last_name: String(champs.get('last_name')).trim(),
        email: String(champs.get('email')).trim(),
        password: motDePasse,
      })
      formulaire.reset()
      setEnvoye(true)
    } catch (erreurApi) {
      setErreur(messageInscription(erreurApi))
    } finally {
      setOccupe(false)
    }
  }

  if (envoye) {
    return (
      <section className="auth" aria-labelledby="titre">
        <div role="status">
          <h1 id="titre">Vérifiez votre boîte de réception</h1>
          <p className="auth-description">
            Si une confirmation est nécessaire pour cette adresse, vous recevrez un e-mail avec les instructions.
          </p>
        </div>
        <a className="bouton" href="/connexion">Aller à la connexion</a>
      </section>
    )
  }

  return (
    <section className="auth" aria-labelledby="titre">
      <h1 id="titre">Créer un compte étudiant</h1>
      <p className="auth-description">Utilisez votre adresse institutionnelle pour confirmer votre inscription.</p>
      <form className="auth-form" onSubmit={inscrire} aria-busy={occupe}>
        <fieldset disabled={occupe}>
          <div className="champs-nom">
            <div className="champ">
              <label htmlFor="prenom">Prénom</label>
              <input id="prenom" name="first_name" autoComplete="given-name" maxLength={150} required />
            </div>
            <div className="champ">
              <label htmlFor="nom">Nom</label>
              <input id="nom" name="last_name" autoComplete="family-name" maxLength={150} required />
            </div>
          </div>
          <div className="champ">
            <label htmlFor="courriel">Adresse e-mail institutionnelle</label>
            <input id="courriel" name="email" type="email" autoComplete="email" maxLength={150} required />
          </div>
          <div className="champ">
            <label htmlFor="mot-de-passe">Mot de passe</label>
            <input
              id="mot-de-passe" name="password" type="password" autoComplete="new-password"
              aria-describedby="regle-mot-de-passe" minLength={12} maxLength={128} required
              onChange={() => setConfirmationIncorrecte(false)}
            />
            <p id="regle-mot-de-passe" className="aide-champ">12 caractères minimum.</p>
          </div>
          <div className="champ">
            <label htmlFor="confirmation-mot-de-passe">Confirmer le mot de passe</label>
            <input
              id="confirmation-mot-de-passe" name="password_confirmation" type="password"
              autoComplete="new-password" maxLength={128} required
              aria-invalid={confirmationIncorrecte || undefined}
              aria-describedby={confirmationIncorrecte ? 'erreur-confirmation' : undefined}
              onChange={() => setConfirmationIncorrecte(false)}
            />
            {confirmationIncorrecte && (
              <p id="erreur-confirmation" className="erreur-form" role="alert">Les deux mots de passe doivent être identiques.</p>
            )}
          </div>
          {erreur && <p className="erreur-form" role="alert">{erreur}</p>}
          <button className="bouton" type="submit">{occupe ? 'Inscription en cours…' : 'Créer mon compte'}</button>
        </fieldset>
      </form>
      <p className="auth-renvoi">Vous avez déjà un compte ? <a href="/connexion">Se connecter</a></p>
    </section>
  )
}

export function Confirmation() {
  const [code, setCode] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token'))
  const [occupe, setOccupe] = useState(false)
  const [confirme, setConfirme] = useState(false)
  const [erreur, setErreur] = useState('')

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, '', window.location.pathname)
    }
  }, [])

  async function confirmer(evenement: SubmitEvent<HTMLFormElement>) {
    evenement.preventDefault()
    if (!code) return

    setErreur('')
    setOccupe(true)
    try {
      await envoyer('auth/register/student/confirm', { token: code })
      setCode(null)
      setConfirme(true)
    } catch (erreurApi) {
      if (erreurApi instanceof ErreurApi && erreurApi.statut === 422) {
        setCode(null)
        setErreur('Ce lien est invalide, expiré ou a déjà été utilisé.')
      } else {
        setErreur(messageErreur(erreurApi, 'La confirmation a échoué. Réessayez dans un instant.'))
      }
    } finally {
      setOccupe(false)
    }
  }

  if (confirme) {
    return (
      <section className="auth" aria-labelledby="titre">
        <div role="status">
          <h1 id="titre">Adresse confirmée</h1>
          <p className="auth-description">Votre compte est actif. Vous pouvez maintenant vous connecter.</p>
        </div>
        <a className="bouton" href="/connexion">Se connecter</a>
      </section>
    )
  }

  return (
    <section className="auth" aria-labelledby="titre">
      <h1 id="titre">Confirmer votre adresse</h1>
      {code ? (
        <form className="auth-form auth-action" onSubmit={confirmer} aria-busy={occupe}>
          <p>Confirmez votre adresse institutionnelle pour activer votre compte étudiant.</p>
          {erreur && <p className="erreur-form" role="alert">{erreur}</p>}
          <button type="submit" className="bouton" disabled={occupe}>
            {occupe ? 'Confirmation en cours…' : 'Confirmer mon adresse'}
          </button>
        </form>
      ) : (
        <>
          <p className="auth-description" role="status">{erreur || 'Le lien de confirmation est incomplet.'}</p>
          <a className="bouton" href="/inscription">Demander un nouveau lien</a>
        </>
      )}
    </section>
  )
}

export function Connexion() {
  const [compte, setCompte] = useState<Compte | null>(null)
  const [verification, setVerification] = useState(true)
  const [occupe, setOccupe] = useState(false)
  const [erreur, setErreur] = useState('')

  useEffect(() => {
    const controleur = new AbortController()
    obtenirCompte(controleur.signal)
      .then((compteActif) => {
        if (!controleur.signal.aborted) setCompte(compteActif)
      })
      .catch(() => {})
      .finally(() => {
        if (!controleur.signal.aborted) setVerification(false)
      })
    return () => controleur.abort()
  }, [])

  async function connecter(evenement: SubmitEvent<HTMLFormElement>) {
    evenement.preventDefault()
    const formulaire = evenement.currentTarget
    const champs = new FormData(formulaire)
    setErreur('')
    setOccupe(true)
    try {
      const reponse = await envoyer('auth/login', {
        email: String(champs.get('email')).trim(),
        password: String(champs.get('password')),
      })
      const compteActif: Compte = await reponse.json()
      formulaire.reset()
      setCompte(compteActif)
    } catch (erreurApi) {
      if (erreurApi instanceof ErreurApi && erreurApi.code === 'ACCOUNT_NOT_ACTIVE') {
        setErreur('Votre compte est inactif. Si vous venez de vous inscrire, vérifiez l’e-mail de confirmation.')
      } else if (erreurApi instanceof ErreurApi && erreurApi.statut === 401) {
        setErreur('L’adresse e-mail ou le mot de passe est incorrect.')
      } else {
        setErreur(messageErreur(erreurApi, 'La connexion a échoué. Vérifiez les informations saisies.'))
      }
    } finally {
      setOccupe(false)
    }
  }

  async function deconnecter(evenement: SubmitEvent<HTMLFormElement>) {
    evenement.preventDefault()
    setErreur('')
    setOccupe(true)
    try {
      await envoyer('auth/logout')
      setCompte(null)
    } catch (erreurApi) {
      if (erreurApi instanceof ErreurApi && erreurApi.statut === 401) {
        setCompte(null)
      } else {
        setErreur(messageErreur(erreurApi, 'La déconnexion a échoué. Réessayez dans un instant.'))
      }
    } finally {
      setOccupe(false)
    }
  }

  if (compte) {
    return (
      <section className="auth" aria-labelledby="titre">
        <h1 id="titre">{compte.role === 'etudiant' ? 'Espace étudiant' : 'Mon compte'}</h1>
        <div className="auth-form auth-action">
          <p className="identite-compte">{compte.first_name} {compte.last_name}</p>
          <p className="adresse-compte">{compte.email}</p>
          <form className="form-deconnexion" onSubmit={deconnecter} aria-busy={occupe}>
            {erreur && <p className="erreur-form" role="alert">{erreur}</p>}
            <button className="bouton" type="submit" disabled={occupe}>
              {occupe ? 'Déconnexion en cours…' : 'Se déconnecter'}
            </button>
          </form>
        </div>
      </section>
    )
  }

  return (
    <section className="auth" aria-labelledby="titre">
      <h1 id="titre">Se connecter</h1>
      {verification ? (
        <p className="auth-description" role="status">Vérification de la session…</p>
      ) : (
        <>
          <form className="auth-form" onSubmit={connecter} aria-busy={occupe}>
            <fieldset disabled={occupe}>
              <div className="champ">
                <label htmlFor="courriel">Adresse e-mail</label>
                <input id="courriel" name="email" type="email" autoComplete="username" maxLength={254} required />
              </div>
              <div className="champ">
                <label htmlFor="mot-de-passe">Mot de passe</label>
                <input id="mot-de-passe" name="password" type="password" autoComplete="current-password" maxLength={128} required />
              </div>
              {erreur && <p className="erreur-form" role="alert">{erreur}</p>}
              <button className="bouton" type="submit">{occupe ? 'Connexion en cours…' : 'Se connecter'}</button>
            </fieldset>
          </form>
          <p className="auth-renvoi">Pas encore de compte étudiant ? <a href="/inscription">S’inscrire</a></p>
        </>
      )}
    </section>
  )
}
