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
  providers: ['google'],  // ajouter 'azure' quand Microsoft Entra ID est configuré dans Supabase
  // Inscription libre : une personne dont le compte n'est rattaché à aucune entreprise peut créer l'espace de la sienne
  // (elle en devient l'administrateur, avec une période d'essai). false = accès uniquement sur invitation.
  signup: true,
  trialDays: 30,  // affichage seulement : la durée réelle est fixée dans la base (omr_orgs.trial_ends_at)
  // Abonnement Stripe (facultatif) : lien de paiement Stripe et lien du portail client Stripe.
  // Vides = bouton « Nous contacter pour s'abonner ».
  stripe: { paymentLink: 'https://buy.stripe.com/test_eVqaEZ1E47XD7Rzf15cV200', portalUrl: 'https://billing.stripe.com/p/login/test_eVqaEZ1E47XD7Rzf15cV200' }  // liens de TEST : à remplacer par les liens live avant la vente
};
