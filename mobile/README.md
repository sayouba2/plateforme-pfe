# Application mobile étudiante

React Native 0.86, Expo SDK 57 et TypeScript strict. Le parcours étudiant permet de se
connecter, d’afficher le profil de la session et de se déconnecter. L’inscription et la
confirmation de l’adresse institutionnelle se font sur le web.

## Développement

Utiliser Node.js 24 LTS conformément à `.nvmrc`. Depuis `mobile/` :

```bash
export EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1
npm ci
npx expo run:android
```

`npx expo run:ios` nécessite macOS et Xcode. Le module de pinning exige un nouveau build
natif. Expo Go ne peut pas ouvrir la session de cette application.

Fournir au build les variables publiques suivantes :

| Variable | Valeur |
| --- | --- |
| `EXPO_PUBLIC_API_URL` | Origine HTTPS de l’API, avec ou sans le préfixe `/api/v1`. |
| `EXPO_PUBLIC_API_SPKI_PINS` | Empreintes SPKI SHA-256 encodées en Base64 et séparées par des virgules. Fournir l’empreinte active et au moins une empreinte de secours distincte. |

Les empreintes sont calculées à partir des clés **publiques** et vérifiées par l’exploitant
avant le build. Aucun secret ne doit être placé dans les variables `EXPO_PUBLIC_*` ou dans
`app.json`.

## Session étudiante

Les routes `POST /api/v1/auth/mobile/login`, `POST /api/v1/auth/mobile/refresh` et
`POST /api/v1/auth/mobile/logout` ouvrent, renouvellent ou révoquent la session mobile. Le profil utilise
`GET /api/v1/auth/mobile/me` avec l’en-tête `Authorization: Bearer …`.

Le jeton d’accès reste en mémoire. Le jeton de renouvellement est conservé dans SecureStore,
remplacé après chaque rotation. L’application l’efface après confirmation de la révocation
ou si le serveur répond que la session n’est plus valide. Si la requête échoue autrement, le
jeton reste dans SecureStore et l’application propose de réessayer.

Le transport initialise le pinning natif avant la première requête et refuse de démarrer si
la configuration HTTPS, les empreintes ou le module natif sont absents. L’API configurée
doit servir toutes les routes d’authentification directement. Le transport React Native
peut suivre une redirection avant que l’application vérifie l’URL de réponse.

`app.json` refuse le trafic HTTP en clair dans la configuration native, bloque les
permissions de microphone et d’ancien stockage externe et exclut SecureStore des sauvegardes
Android. L’inspection réseau Expo est désactivée.

## Vérifications

```bash
npm run lint
npm run typecheck
npm run check:dependencies
npm run build
npm audit --audit-level=high
```

`npm run build` exporte les bundles Android et iOS. Vérifier le pinning avec des empreintes
valides et invalides sur un build natif Android et iOS avant livraison. L’APK de release est
également analysé avec MobSF.

Références : [Expo SecureStore SDK 57](https://docs.expo.dev/versions/v57.0.0/sdk/securestore.md),
[SSL public key pinning](https://github.com/frw/react-native-ssl-public-key-pinning).
