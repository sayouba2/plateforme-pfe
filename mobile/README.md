# Application mobile étudiante (Jôbizz / Plateforme PFE)

React Native 0.86, Expo SDK 57 et TypeScript strict. Application dédiée au rôle **Étudiant** :
parcours d'accueil, inscription, connexion, catalogue et recherche d'offres, suggestions IA, candidatures avec
dépôt de CV PDF, suivi de stage/rapports, assistant réglementaire et profil.

## Prérequis

- Node.js 24 LTS (`.nvmrc`)
- SDK Android (`ANDROID_HOME`) + émulateur Android (AVD) ou appareil physique, et **JDK 21** (`JAVA_HOME`)
- Pour iOS : macOS et Xcode (`npx expo run:ios`)

> **Important** : le module natif `react-native-ssl-public-key-pinning` exige un build natif (`expo run:android` / `expo run:ios`). **Expo Go ne peut pas ouvrir cette application.**

## Configuration locale

Copier le modèle public [config.local.example](config.local.example) vers `mobile/.env.local` (ignoré par Git) :

```bash
cp -n mobile/config.local.example mobile/.env.local
```

| Variable | Valeur attendue |
| --- | --- |
| `EXPO_PUBLIC_API_URL` | Origine **HTTPS** de l'API avec nom de domaine (ex. `https://api.example.org/api/v1`). HTTP en clair, IP et `localhost` sont refusés. |
| `EXPO_PUBLIC_API_SPKI_PINS` | Au moins **2 empreintes SPKI SHA-256 distinctes** en Base64 (44 caractères terminant par `=`), séparées par une virgule, sans préfixe `sha256/`. |

Les empreintes sont calculées à partir des clés **publiques** de la chaîne TLS. Aucun secret ne doit être placé dans `EXPO_PUBLIC_*` ni dans `app.json`.

## Développement

Depuis `mobile/` :

```bash
npm ci
JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 npx expo run:android
```

Pour relancer uniquement Metro après le premier build natif :

```bash
adb reverse tcp:8081 tcp:8081
npx expo start --clear
```

En développement local sans domaine public, voir la procédure de tunnel HTTPS temporaire dans le [README racine](../README.md#démarrer-lapplication-mobile-android-natif).

## Sécurité et session étudiante

- L'inscription depuis l'application utilise `POST /api/v1/auth/mobile/register/student` avec une adresse `@uca.ac.ma`. Le lien reçu par e-mail confirme l'adresse et active le compte avant la première connexion.
- Authentification JWT dédiée : `POST /api/v1/auth/mobile/login`, `POST /api/v1/auth/mobile/refresh`, `POST /api/v1/auth/mobile/logout`, `GET /api/v1/auth/mobile/me`.
- Le jeton d'accès reste en mémoire ; le jeton de renouvellement est stocké dans `expo-secure-store` (Keychain / Keystore, exclu des sauvegardes Android) avec rotation à chaque rafraîchissement.
- Le transport initialise le pinning natif avant la première requête et refuse de démarrer si la configuration HTTPS, les empreintes ou le module natif sont absents.
- `app.json` interdit le trafic en clair (`usesCleartextTraffic: false`), bloque les permissions inutiles et désactive les sauvegardes Android (`allowBackup: false`).

## Vérifications

```bash
npm run lint
npm run typecheck
npm run check:dependencies
npm run build
npm audit --audit-level=high
```

Références : [Expo SecureStore SDK 57](https://docs.expo.dev/versions/v57.0.0/sdk/securestore.md),
[SSL public key pinning](https://github.com/frw/react-native-ssl-public-key-pinning).
