import * as SecureStore from 'expo-secure-store';

const CLE = 'pfe.onboarding.vu';

export async function onboardingVu(): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(CLE)) === '1';
  } catch {
    return false;
  }
}

export function marquerOnboardingVu(): void {
  void SecureStore.setItemAsync(CLE, '1').catch(() => undefined);
}
