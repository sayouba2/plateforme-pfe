# Application web

React 19, Vite 8 et TypeScript, à partir du modèle officiel `create-vite` 9.2.1.
Le web permet de se connecter et d’inscrire une entreprise. Les étudiants créent leur compte dans
l’application mobile et peuvent ensuite se connecter sur le web.

## Développement

Node.js 24 LTS est la version utilisée en CI et indiquée dans `.nvmrc` à la racine.
Depuis `web/` :

```bash
npm ci
npm run dev
```

Le serveur de développement écoute sur `http://localhost:5173`. Vite transmet `/api/` à
`http://127.0.0.1:8000`. Lancez le backend Django sur ce port ou définissez
`VITE_API_PROXY_TARGET` dans l’environnement du processus Vite.

## Vérifications

```bash
npm run lint
npm run typecheck
npm run build
npm audit --audit-level=high   # la CI audite le verrou avec OSV-Scanner, toutes sévérités
```

`npm run build` produit les fichiers statiques dans `dist/`. `npm run preview` permet de les
vérifier localement ; le serveur de production sera Nginx. Ces contrôles sont exécutés en CI
avec les versions de `package-lock.json`.

## Intégration avec Django

Le client appelle `/api/v1` sur la même origine. `VITE_API_URL` permet de configurer ce chemin.
En production, le serveur web transmet `/api/` à Django et sert `index.html` pour les routes
de l’application. La route `/confirmation` reste accessible pour les liens étudiants déjà envoyés.
Définissez l’origine publique dans `PUBLIC_WEB_URL` côté Django pour les liens de confirmation
de compte et de réinitialisation de mot de passe.

L’authentification utilise les cookies de session Django et la protection CSRF, conformément à
[RULES.md](../docs/RULES.md). Les réglages de l’envoi d’e-mails de développement figurent
dans le [guide backend](../backend/README.md#envoi-des-e-mails-en-production).

Référence : [guide officiel Vite](https://vite.dev/guide/).
