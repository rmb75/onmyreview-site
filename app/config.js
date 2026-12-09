/* config.js — connexion de OnMyReview à Supabase.
   Collez ici les deux valeurs de votre projet Supabase
   (Supabase > Project Settings > API) :
   - url : « Project URL », par exemple https://abcdefgh.supabase.co
   - key : la clé publique « publishable » (sb_publishable_…) ou « anon ».
   Ces deux valeurs peuvent être publiques : les règles de sécurité de la base
   (voir supabase-setup.sql) décident qui peut lire et écrire.
   Ne mettez JAMAIS ici la clé « secret » ou « service_role ».
   Laissez url vide pour utiliser l'outil sans connexion (données sur cet appareil). */
window.OMR_CONFIG = {
  url: 'https://ppfzsekvkisncibwihtt.supabase.co',
  key: 'sb_publishable_HaOjQfHxR6-lHaiPBwsbPg_NIO45IG_',
  // Boutons de connexion proposés : 'azure' = Microsoft (Entra ID / Microsoft 365), 'google' = Google Workspace
  providers: ['google']  // ajouter 'azure' quand Microsoft Entra ID est configuré dans Supabase
};
