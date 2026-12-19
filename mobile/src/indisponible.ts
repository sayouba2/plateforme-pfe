import { Alert } from 'react-native';

export const MESSAGE_INDISPONIBLE =
  'Cette fonctionnalité n’est pas encore disponible : l’API de la plateforme ne la propose pas pour le moment.';

/** Fenêtre d'information pour les éléments de la maquette qui n'ont pas encore de service côté API. */
export function bientot(titre = 'Bientôt disponible') {
  Alert.alert(titre, MESSAGE_INDISPONIBLE);
}
