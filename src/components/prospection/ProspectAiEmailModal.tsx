"use client";

import React, { useState, useMemo } from "react";
import {
  Sparkles,
  Mail,
  Copy,
  Check,
  Send,
  ExternalLink,
} from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { OfferType } from "@prisma/client";
import { logActivityAction } from "@/actions/activities";
import { updateProspectField } from "@/actions/prospects";
import { sendProspectPresentationEmailAction } from "@/actions/prospectEmail";

interface ProspectAiEmailModalProps {
  isOpen: boolean;
  onClose: () => void;
  prospect: {
    id: string;
    companyName: string;
    contactName?: string | null;
    phone: string;
    email?: string | null;
    sector: string;
    wilaya?: string | null;
    notes?: string | null;
  } | null;
}

const PACK_RECOMMENDATIONS: Record<
  string,
  {
    recommendedPack: OfferType;
    reason: string;
  }
> = {
  sante: {
    recommendedPack: "SILVER",
    reason: "Idéal pour rassurer les patients, valoriser le cabinet/praticien avec des Reels éducatifs et booster la prise de rendez-vous.",
  },
  medical: {
    recommendedPack: "SILVER",
    reason: "Valorisation de l'expertise médicale, témoignages et visibilité auprès d'une patientèle locale qualifiée.",
  },
  dentaire: {
    recommendedPack: "SILVER",
    reason: "Mise en avant des soins, des technologies du cabinet et acquisition continue de nouveaux patients.",
  },
  restauration: {
    recommendedPack: "SILVER",
    reason: "Parfait pour capter les gourmands avec des vidéos Reels de plats appétissants et dynamiser la fréquentation.",
  },
  immobilier: {
    recommendedPack: "GOLD",
    reason: "Présentation vidéo immersive des biens immobiliers, couverture maximale et ciblage d'acquéreurs sérieux.",
  },
  commerce: {
    recommendedPack: "SILVER",
    reason: "Mise en avant dynamique des produits, promotions hebdomadaires et campagnes sponsorisées convertissantes.",
  },
  auto: {
    recommendedPack: "SILVER",
    reason: "Présentation soignée des véhicules, ateliers et services avec vidéo promotionnelle percutante.",
  },
  b2b: {
    recommendedPack: "STARTER",
    reason: "Assure une présence digitale professionnelle et continue avec site web inclus et visuels soignés.",
  },
};

interface EmailDraft {
  prospectId: string;
  pack: OfferType;
  email: string;
  subject: string;
  body: string;
}

function buildEmailDraft(
  prospect: NonNullable<ProspectAiEmailModalProps["prospect"]>,
  pack: OfferType
): EmailDraft {
  const targetName = prospect.contactName?.trim() || prospect.companyName?.trim() || "";
  const greeting = targetName ? `Bonjour ${targetName},` : "Bonjour,";
  const subject = `Développez votre visibilité et votre activité avec Vectora Digital`;

  const body = `${greeting}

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

  return { prospectId: prospect.id, pack, email: prospect.email || "", subject, body };
}

export function ProspectAiEmailModal({
  isOpen,
  onClose,
  prospect,
}: ProspectAiEmailModalProps) {
  // Determine smart recommendation based on sector
  const defaultRecommendation = useMemo(() => {
    const s = (prospect?.sector || "").toLowerCase();
    for (const key of Object.keys(PACK_RECOMMENDATIONS)) {
      if (s.includes(key)) {
        return PACK_RECOMMENDATIONS[key];
      }
    }
    return {
      recommendedPack: "SILVER" as OfferType,
      reason: "La formule la plus équilibrée pour développer votre notoriété et convertir vos abonnés en clients fidèles.",
    };
  }, [prospect?.sector]);

  const [draft, setDraft] = useState<EmailDraft | null>(null);
  const fallbackDraft = useMemo(
    () => (prospect ? buildEmailDraft(prospect, defaultRecommendation.recommendedPack) : null),
    [prospect, defaultRecommendation.recommendedPack]
  );
  const activeDraft = draft?.prospectId === prospect?.id ? draft : fallbackDraft;

  const [copied, setCopied] = useState(false);
  const [isSavingEmail, setIsSavingEmail] = useState(false);
  const [emailSavedFeedback, setEmailSavedFeedback] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const selectedPack = activeDraft?.pack ?? defaultRecommendation.recommendedPack;
  const recipientEmail = activeDraft?.email ?? "";
  const emailSubject = activeDraft?.subject ?? "";
  const emailBody = activeDraft?.body ?? "";

  const updateDraft = (patch: Partial<EmailDraft>) => {
    if (!activeDraft) return;
    setDraft({ ...activeDraft, ...patch });
  };

  const setSelectedPack = (pack: OfferType) => {
    if (!prospect || !activeDraft) return;
    const next = buildEmailDraft(prospect, pack);
    setDraft({ ...next, email: activeDraft.email });
  };

  const setRecipientEmail = (email: string) => updateDraft({ email });
  const setEmailSubject = (subject: string) => updateDraft({ subject });
  const setEmailBody = (body: string) => updateDraft({ body });

  if (!prospect || !activeDraft) return null;

  // Handle Save Email to prospect profile
  const handleSaveEmail = async () => {
    if (!prospect || !recipientEmail.trim() || recipientEmail === prospect.email) return;
    setIsSavingEmail(true);
    try {
      await updateProspectField(prospect.id, "email", recipientEmail.trim());
      setEmailSavedFeedback(true);
      setTimeout(() => setEmailSavedFeedback(false), 3000);
    } catch (e) {
      console.error(e);
    } finally {
      setIsSavingEmail(false);
    }
  };

  // Handle Copy
  const handleCopy = async () => {
    const fullText = `Objet: ${emailSubject}\n\n${emailBody}`;
    await navigator.clipboard.writeText(fullText);
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);

    // Track activity
    logActivityAction({
      action: "COPY_AI_EMAIL_PROPOSAL",
      module: "COMMUNICATION",
      entityId: prospect.id,
      details: {
        title: "Email de proposition commerciale copié",
        description: `Proposition IA générée (${selectedPack}) copiée pour ${prospect.companyName}`,
        prospectId: prospect.id,
        prospectName: prospect.companyName,
        pack: selectedPack,
      },
    }).catch(() => {});
  };

  // Handle direct send
  const handleDirectSend = async () => {
    const to = recipientEmail.trim();
    if (!to) {
      setSendFeedback({ type: "error", text: "Veuillez renseigner l'adresse e-mail du destinataire." });
      return;
    }
    setIsSending(true);
    setSendFeedback(null);
    try {
      const res = await sendProspectPresentationEmailAction({
        prospectId: prospect.id,
        companyName: prospect.companyName,
        contactName: prospect.contactName,
        to,
        subject: emailSubject,
        body: emailBody,
      });
      if (res.success) {
        const simulatedNote = res.simulated ? " (mode simulation SMTP)" : "";
        const attachNote = res.attachmentIncluded ? " avec la présentation PDF en pièce jointe" : "";
        setSendFeedback({ type: "success", text: `E-mail envoyé à ${to}${attachNote}${simulatedNote}.` });
      } else {
        setSendFeedback({ type: "error", text: res.error || "Échec de l'envoi de l'e-mail." });
      }
    } catch (e: any) {
      setSendFeedback({ type: "error", text: e?.message || "Erreur inattendue lors de l'envoi." });
    } finally {
      setIsSending(false);
    }
  };

  // Handle Mailto Link (fallback)
  const handleMailto = () => {
    const to = recipientEmail.trim();
    const mailtoUrl = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(
      emailSubject
    )}&body=${encodeURIComponent(emailBody)}`;

    // Track activity
    logActivityAction({
      action: "SEND_AI_EMAIL_PROPOSAL",
      module: "COMMUNICATION",
      entityId: prospect.id,
      details: {
        title: "Email de proposition commerciale ouvert (mailto)",
        description: `Email ouvert dans le client mail pour ${prospect.companyName} (${to || "sans email renseigné"})`,
        prospectId: prospect.id,
        prospectName: prospect.companyName,
        recipientEmail: to,
        pack: selectedPack,
      },
    }).catch(() => {});

    window.open(mailtoUrl, "_blank");
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Envoi direct – Présentation commerciale Vectora Digital"
    >
      <div className="space-y-4 text-xs">
        {/* Prospect Header Card */}
        <div className="p-3 rounded-xl bg-neutral-950 border border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500/20 to-purple-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-300 font-bold shrink-0">
              <Sparkles className="w-5 h-5 text-indigo-400" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-neutral-100">
                  {prospect.companyName}
                </h3>
                {prospect.wilaya && (
                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-neutral-900 text-neutral-400 border border-neutral-800">
                    📍 {prospect.wilaya}
                  </span>
                )}
              </div>
              <p className="text-xs text-neutral-400 mt-0.5 flex items-center gap-2">
                <span>Secteur : <strong className="text-neutral-200">{prospect.sector || "Non spécifié"}</strong></span>
                <span>•</span>
                <span>Tél : <strong className="text-emerald-400">{prospect.phone}</strong></span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 self-start sm:self-auto">
            <span className="px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-300 text-[10px] font-bold border border-purple-500/30 flex items-center gap-1">
              <Sparkles className="w-3 h-3" />
              Prêt à envoyer
            </span>
          </div>
        </div>

        {/* AI Recommendation Banner */}
        <div className="p-3 rounded-xl bg-gradient-to-r from-indigo-950/30 via-neutral-900 to-neutral-900 border border-indigo-500/25">
          <div className="flex items-start gap-2">
            <span className="text-base shrink-0">💡</span>
            <div>
              <div className="text-xs font-bold text-indigo-300 flex items-center gap-2">
                <span>Analyse sectorielle : Pack Recommandé</span>
                <span className="px-2 py-0.2 rounded-md bg-indigo-500/20 text-indigo-200 font-bold text-[11px] border border-indigo-500/30">
                  {selectedPack}
                </span>
              </div>
              <p className="text-[11px] text-neutral-300 mt-0.5 leading-snug">
                {defaultRecommendation.reason}
              </p>
            </div>
          </div>
        </div>

        {/* Pack Selector Switcher */}
        <div>
          <label className="block text-neutral-400 font-semibold mb-1.5 text-[11px]">
            Changer le Pack Recommandé dans l'Email :
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                { id: "STARTER", label: "Pack Starter", price: "9 000 DA" },
                { id: "SILVER", label: "Pack Silver", price: "26 000 DA" },
                { id: "GOLD", label: "Pack Gold", price: "42 000 DA" },
                { id: "CUSTOM", label: "Sur-Mesure", price: "Devis" },
              ] as const
            ).map((p) => {
              const isSelected = selectedPack === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPack(p.id)}
                  className={`p-2 rounded-xl text-left border transition cursor-pointer flex flex-col justify-between ${
                    isSelected
                      ? "bg-indigo-600 text-white border-indigo-500 shadow-sm"
                      : "bg-neutral-950 text-neutral-300 border-neutral-800 hover:border-neutral-700 hover:bg-neutral-900"
                  }`}
                >
                  <span className="text-xs font-bold">{p.label}</span>
                  <span
                    className={`text-[10px] mt-0.5 font-medium ${
                      isSelected ? "text-indigo-100" : "text-neutral-400"
                    }`}
                  >
                    {p.price}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Recipient Email Input */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-neutral-300 font-semibold">
              Adresse Email Destinataire
            </label>
            {recipientEmail && recipientEmail !== prospect.email && (
              <button
                type="button"
                onClick={handleSaveEmail}
                disabled={isSavingEmail}
                className="text-[11px] text-indigo-400 hover:underline flex items-center gap-1"
              >
                <span>{isSavingEmail ? "Enregistrement..." : "Enregistrer dans la fiche"}</span>
                {emailSavedFeedback && <span className="text-emerald-400 font-bold">✓ Enregistré</span>}
              </button>
            )}
          </div>
          <div className="relative">
            <Mail className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              type="email"
              value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
              placeholder="ex: contact@entreprise.dz ou email personnel..."
              className="w-full bg-neutral-950 border border-neutral-800 rounded-xl pl-9 pr-3 py-2 text-xs text-neutral-200 placeholder-neutral-500 focus:outline-hidden focus:border-indigo-500"
            />
          </div>
        </div>

        {/* Email Subject */}
        <div>
          <label className="block text-neutral-300 font-semibold mb-1">
            Objet de l'Email
          </label>
          <input
            type="text"
            value={emailSubject}
            onChange={(e) => setEmailSubject(e.target.value)}
            className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-xs text-neutral-200 focus:outline-hidden focus:border-indigo-500"
          />
        </div>

        {/* Email Body */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-neutral-300 font-semibold">
              Corps du Message (modifiable à volonté)
            </label>
            <span className="text-[10px] text-neutral-500">
              Envoi direct avec pièce jointe PDF
            </span>
          </div>
          <textarea
            value={emailBody}
            onChange={(e) => setEmailBody(e.target.value)}
            rows={10}
            className="w-full bg-neutral-950 border border-neutral-800 rounded-xl p-3 text-xs text-neutral-200 focus:outline-hidden focus:border-indigo-500 font-mono leading-relaxed resize-y"
          />
        </div>

        {/* Send feedback */}
        {sendFeedback && (
          <div className={`p-3 rounded-xl text-xs border ${sendFeedback.type === "success" ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300" : "bg-rose-500/10 border-rose-500/30 text-rose-300"}`}>
            {sendFeedback.text}
          </div>
        )}

        {/* Bottom Actions */}
        <div className="flex flex-col gap-2.5 pt-2 border-t border-neutral-800">
          <div className="text-[11px] text-neutral-400">
            {copied ? (
              <span className="text-emerald-400 font-semibold flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                Email complet copié dans le presse-papier !
              </span>
            ) : (
              <span>Envoyez l'e-mail directement (avec la présentation PDF en pièce jointe) ou ouvrez-le dans votre boîte mail.</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 justify-end">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleCopy}
              className="gap-1.5 border-neutral-700 hover:border-neutral-600"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? "Copié !" : "Copier le texte"}</span>
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleMailto}
              className="gap-1.5 border-neutral-700 hover:border-neutral-600"
              title="Ouvrir dans votre client mail (sans pièce jointe automatique)"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Ouvrir dans Mail</span>
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={handleDirectSend}
              disabled={isSending}
              className="gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/25 disabled:opacity-60"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{isSending ? "Envoi en cours..." : "Envoyer l'e-mail (avec PDF)"}</span>
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
