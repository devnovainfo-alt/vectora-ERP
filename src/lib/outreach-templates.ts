export const OUTREACH_SETTINGS_KEY = "default";
export const PRESENTATION_PUBLIC_PATH = "/presentation-vectora-digital.pdf";
export const MAX_PRESENTATION_BYTES = 8 * 1024 * 1024;

export interface OutreachTemplates {
  whatsappMessage: string;
  emailSubject: string;
  emailBody: string;
  presentationFileName: string;
  hasCustomPresentation: boolean;
}

export const DEFAULT_WHATSAPP_MESSAGE = `{{salutation}}

Nous vous contactons au nom de Vectora Digital, une agence spécialisée en stratégie digitale, communication et développement web.

Nous accompagnons les entreprises dans le développement de leur présence en ligne, l'amélioration de leur visibilité et l'augmentation de leurs ventes grâce à plusieurs solutions :

🔹 Visibilité sur Google : Création et optimisation de fiches Google Business Profile et référencement local.

🔹 Réseaux sociaux : Stratégie de communication, création de contenu et gestion de vos pages.

🔹 Publicité digitale (Ads) : Création et gestion de campagnes publicitaires ciblées sur Facebook, Instagram, TikTok et Google.

🔹 Développement web : Conception de sites vitrines et de boutiques e-commerce sur mesure.

🔹 Shooting professionnel : Réalisation de séances photo et vidéo pour mettre en valeur votre entreprise et vos produits.

📎 Vous trouverez notre présentation commerciale (détaillant nos différentes offres et solutions d'accompagnement) ici :
{{lien_presentation}}

Nous serions ravis d'échanger avec vous afin d'identifier les solutions les mieux adaptées à vos besoins.

Seriez-vous disponible pour un bref appel ou un rendez-vous ?

Au plaisir d'échanger avec vous !

Vectora Digital
https://vectora-portfolio.vercel.app/`;

export const DEFAULT_EMAIL_SUBJECT = `Développez votre visibilité et votre activité avec Vectora Digital`;

export const DEFAULT_EMAIL_BODY = `{{salutation}}

Nous avons le plaisir de vous contacter au nom de Vectora Digital, une agence spécialisée en stratégie digitale, communication et développement web.

Nous accompagnons les entreprises dans leur transformation digitale en leur proposant des solutions adaptées pour renforcer leur présence en ligne, développer leur notoriété et attirer de nouveaux clients.

Nos principaux domaines d'intervention :

1. Visibilité sur Google
- Création et optimisation de fiches Google Business Profile.
- Référencement local pour améliorer votre visibilité sur Google Maps.

2. Communication sur les réseaux sociaux
- Élaboration de stratégies de communication.
- Création de contenus visuels et rédactionnels.
- Gestion et animation de vos pages professionnelles.

3. Publicité digitale (Ads)
- Création et gestion de campagnes publicitaires ciblées sur Meta (Facebook & Instagram), TikTok et Google Ads.
- Optimisation des campagnes pour maximiser votre retour sur investissement.

4. Développement web
- Conception de sites vitrines professionnels.
- Création de boutiques e-commerce sur mesure.

5. Production photo et vidéo
- Shooting photo et vidéo professionnel.
- Création de contenus visuels pour valoriser votre entreprise, vos produits et vos services.

Vous trouverez en pièce jointe notre présentation commerciale, comprenant nos différentes offres et solutions d'accompagnement.

Nous serions ravis d'échanger avec vous afin de mieux comprendre vos objectifs et vous proposer des solutions adaptées aux besoins de votre entreprise.

Seriez-vous disponible pour un bref échange téléphonique ou un rendez-vous ?

Dans l'attente de votre retour, nous vous remercions pour votre attention.

Bien cordialement,

L'équipe Vectora Digital
Stratégie digitale | Communication | Développement web
https://vectora-portfolio.vercel.app/`;

export const DEFAULT_OUTREACH_TEMPLATES: OutreachTemplates = {
  whatsappMessage: DEFAULT_WHATSAPP_MESSAGE,
  emailSubject: DEFAULT_EMAIL_SUBJECT,
  emailBody: DEFAULT_EMAIL_BODY,
  presentationFileName: "presentation-vectora-digital.pdf",
  hasCustomPresentation: false,
};

export function applyOutreachTemplate(
  template: string,
  vars: { nom?: string | null; entreprise?: string | null; lienPresentation: string }
): string {
  const nom = vars.nom?.trim() || "";
  const entreprise = vars.entreprise?.trim() || "";
  const salutation = nom ? `Bonjour ${nom},` : "Bonjour,";

  return template
    .replaceAll("{{salutation}}", salutation)
    .replaceAll("{{nom}}", nom)
    .replaceAll("{{entreprise}}", entreprise)
    .replaceAll("{{lien_presentation}}", vars.lienPresentation);
}

let cachedTemplates: OutreachTemplates = DEFAULT_OUTREACH_TEMPLATES;

export function setCachedOutreachTemplates(templates: OutreachTemplates) {
  cachedTemplates = templates;
}

export function getCachedOutreachTemplates(): OutreachTemplates {
  return cachedTemplates;
}
