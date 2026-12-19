import {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
  useFonts,
} from '@expo-google-fonts/poppins';
import { StatusBar } from 'expo-status-bar';
import { useCallback } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { DonneesProvider } from './src/donnees';
import { MenuLateral } from './src/Menu';
import { NavProvider, Routeur, useNav, type Ecrans, type NomRoute } from './src/nav';
import { onboardingVu } from './src/onboarding';
import { HomeEcran } from './src/screens/Accueil';
import {
  ForgotEcran,
  LoginEcran,
  RegisterEcran,
  ResetDoneEcran,
  ResetEcran,
  VerifyEcran,
} from './src/screens/Auth';
import { ApplicationDetailEcran, ApplicationsEcran } from './src/screens/Candidatures';
import { OnboardingEcran, SplashEcran } from './src/screens/Entree';
import {
  CategoriesEcran,
  CategoryEcran,
  CompaniesEcran,
  CompanyEcran,
  SavedEcran,
} from './src/screens/Explorer';
import { AssistantEcran, MessagesEcran } from './src/screens/Messagerie';
import { ApplyEcran, ApplySuccessEcran, JobEcran } from './src/screens/Offre';
import { EditProfileEcran, ProfileEcran, ResumeEcran } from './src/screens/Profil';
import { QuizRolesEcran, QuizTypesEcran } from './src/screens/Quiz';
import { FiltersEcran, ResultsEcran, SearchEcran } from './src/screens/Recherche';
import { ChangePasswordEcran, PreferencesEcran, SettingsEcran } from './src/screens/Reglages';
import { StageEcran } from './src/screens/Stage';
import { SessionProvider, useSession } from './src/session-context';

const ECRANS: Ecrans = {
  splash: SplashEcran,
  onboarding: OnboardingEcran,
  login: LoginEcran,
  register: RegisterEcran,
  forgot: ForgotEcran,
  verify: VerifyEcran,
  reset: ResetEcran,
  resetDone: ResetDoneEcran,
  quizRoles: QuizRolesEcran,
  quizTypes: QuizTypesEcran,
  home: HomeEcran,
  messages: MessagesEcran,
  saved: SavedEcran,
  categories: CategoriesEcran,
  search: SearchEcran,
  filters: FiltersEcran,
  results: ResultsEcran,
  job: JobEcran,
  apply: ApplyEcran,
  applySuccess: ApplySuccessEcran,
  applications: ApplicationsEcran,
  applicationDetail: ApplicationDetailEcran,
  assistant: AssistantEcran,
  companies: CompaniesEcran,
  company: CompanyEcran,
  category: CategoryEcran,
  profile: ProfileEcran,
  editProfile: EditProfileEcran,
  resume: ResumeEcran,
  preferences: PreferencesEcran,
  settings: SettingsEcran,
  changePassword: ChangePasswordEcran,
  stage: StageEcran,
};

const ROUTES_BARRE_CLAIRE: ReadonlySet<NomRoute> = new Set(['splash', 'job', 'filters']);
const ROUTES_PUBLIQUES: ReadonlySet<NomRoute> = new Set([
  'splash',
  'onboarding',
  'login',
  'register',
  'forgot',
  'verify',
  'reset',
  'resetDone',
]);

function Contenu() {
  const { route } = useNav();
  const { etat, profil } = useSession();
  const styleBarre = ROUTES_BARRE_CLAIRE.has(route.name) ? 'light' : 'dark';

  if (profil) {
    return (
      <DonneesProvider key={profil.id} utilisateur={profil.id}>
        <StatusBar style={styleBarre} />
        <Routeur ecrans={ECRANS} />
        <MenuLateral />
      </DonneesProvider>
    );
  }

  if (!ROUTES_PUBLIQUES.has(route.name)) {
    return etat === 'deconnecte' ? (
      <>
        <StatusBar style="dark" />
        <LoginEcran />
      </>
    ) : (
      <>
        <StatusBar style="light" />
        <SplashEcran />
      </>
    );
  }

  return (
    <>
      <StatusBar style={styleBarre} />
      <Routeur ecrans={ECRANS} />
    </>
  );
}

function Application() {
  const { reset } = useNav();

  const surResolution = useCallback((connecte: boolean) => {
    if (connecte) {
      reset('home');
      return;
    }
    void onboardingVu().then((vu) => {
      reset(vu ? 'login' : 'onboarding');
    });
  }, [reset]);

  return (
    <SessionProvider surResolution={surResolution}>
      <Contenu />
    </SessionProvider>
  );
}

export default function App() {
  const [policesChargees] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
  });

  if (!policesChargees) return null;

  return (
    <SafeAreaProvider>
      <NavProvider initial="splash">
        <Application />
      </NavProvider>
    </SafeAreaProvider>
  );
}
