"use client";

import React, { useState, useEffect, useTransition } from "react";
import { formatAuditSentence } from "@/lib/auditFormat";
import { useRouter } from "next/navigation";
import {
  Settings,
  Users,
  Shield,
  Percent,
  Building2,
  History,
  Plus,
  CheckCircle2,
  XCircle,
  Edit2,
  X,
  Lock,
  Save,
  Clock,
  Download,
  Trash2,
  Search,
  Filter,
  Calendar,
  UserCheck,
  UserX,
  RefreshCw,
  AlertTriangle,
  Clock3,
  CalendarDays,
  FileSpreadsheet,
  Database,
  KeyRound,
  Mail,
  UserPlus,
  Check,
  ShieldCheck,
} from "lucide-react";
import {
  createUserAction,
  updateUserAction,
  createCommissionRuleAction,
  updateCommissionRuleAction,
  adminSaveAttendanceAction,
  adminDeleteAttendanceAction,
  createNotificationRoutingAction,
  updateNotificationRoutingAction,
  deleteNotificationRoutingAction,
  saveDirectionAccessConfigAction,
} from "@/actions/settings";
import {
  adminDirectSetUserPasswordAction,
  adminTriggerPasswordResetAction,
  approveRegistrationRequestAction,
  rejectRegistrationRequestAction,
} from "@/actions/users-management";
import { autoSyncDailyAbsencesAction } from "@/actions/attendance";
import { Role, CommissionRuleType, AttendanceStatus, DepartmentType } from "@prisma/client";
import { SystemUpdatesTab } from "./SystemUpdatesTab";
import { DatabaseBackupTab } from "./DatabaseBackupTab";
import { Button } from "@/components/ui/Button";
import { CRM_PAGE_OPTIONS, QUICK_ACCESS_OPTIONS } from "@/lib/constants";
import { visibleDirectionPageKeys, visibleQuickActionKeys } from "@/lib/directionAccessShared";
import { WhatsAppIcon } from "@/components/common/WhatsAppIcon";
import {
  saveEmailTemplateAction,
  saveWhatsAppTemplateAction,
  uploadWhatsAppPresentationAction,
} from "@/actions/agency-outreach";
import {
  DEFAULT_OUTREACH_TEMPLATES,
  type OutreachTemplates,
} from "@/lib/outreach-templates";

type NotificationCategoryKey =
  | "APPOINTMENT"
  | "CLIENT"
  | "TASK"
  | "ATTENDANCE"
  | "STATS"
  | "MONTHLY_OBJECTIVES"
  | "PAYMENT"
  | "FOLLOWUP"
  | "CALL"
  | "SYSTEM";

export interface NotificationRoutingItem {
  id: string;
  label?: string;
  email: string;
  role?: Role | null;
  categories: NotificationCategoryKey[];
  isActive: boolean;
  createdAt?: string | null;
}

export interface NotificationRoutingDefaults {
  defaultEmails: string[];
  roleDefaults: Record<string, NotificationCategoryKey[]>;
  categoryLabels: Record<NotificationCategoryKey, string>;
}

export interface RegistrationRequestItem {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: Role;
  status: string;
  emailVerified: boolean;
  createdAt: string;
  employee?: {
    firstName: string;
    lastName: string;
    position: string;
    department: DepartmentType;
  } | null;
}

interface UserItem {
  id: string;
  name: string;
  email: string;
  role: Role;
  phone?: string | null;
  isActive: boolean;
  createdAt: Date | string;
}

interface CommissionRuleItem {
  id: string;
  name: string;
  ruleType: CommissionRuleType;
  ratePercentage: number;
  isActive: boolean;
  description?: string | null;
}

interface AuditLogItem {
  id: string;
  action: string;
  module: string;
  details?: string | null;
  createdAt: Date | string;
  user?: { name: string; email: string } | null;
}

export interface AttendanceItem {
  id: string;
  employeeId: string;
  date: string;
  clockIn: string | null;
  clockOut: string | null;
  status: AttendanceStatus;
  notes?: string | null;
  durationMinutes: number;
  employee: {
    id: string;
    firstName: string;
    lastName: string;
    position: string;
    department: DepartmentType;
    phone?: string | null;
    email?: string | null;
  };
}

export interface EmployeeOption {
  id: string;
  firstName: string;
  lastName: string;
  position: string;
  department: DepartmentType;
}

export interface AttendanceStats {
  totalRecorded: number;
  todayCount: number;
  todayCompleted: number;
  todayLates: number;
  todayAbsents?: number;
}

export interface DirectionAccessConfigItem {
  id?: string;
  profileId: string;
  pageKeys: string[];
  quickActionKeys?: string[];
  canAttend: boolean;
  attendeeIds: string[];
}

interface ParametresClientProps {
  users: UserItem[];
  commissionRules: CommissionRuleItem[];
  auditLogs: AuditLogItem[];
  agencyConfig: {
    name: string;
    address: string;
    phone: string;
    email: string;
    currency: string;
    defaultVatRate: number;
    baridiMobRip: string;
  };
  outreachTemplates?: OutreachTemplates;
  attendances?: AttendanceItem[];
  employees?: EmployeeOption[];
  attendanceStats?: AttendanceStats;
  registrationRequests?: RegistrationRequestItem[];
  initialTab?: string;
  standalone?: boolean;
  sectionTitle?: string;
  sectionDescription?: string;
  notificationRoutings?: NotificationRoutingItem[];
  notificationRoutingDefaults?: NotificationRoutingDefaults;
  directionAccessConfigs?: DirectionAccessConfigItem[];
}

const ROLES: { key: Role; label: string }[] = [
  { key: "ADMIN", label: "Administrateur" },
  { key: "SALES_DIRECTOR", label: "Directeur Commercial" },
  { key: "SALES_REP", label: "Commercial / Ventes" },
  { key: "TECH_LEAD", label: "Chef Technique (Tech Lead)" },
  { key: "DEVELOPER", label: "Développeur Web" },
  { key: "DESIGNER", label: "Designer UI/UX" },
  { key: "VIDEO_EDITOR", label: "Monteur Vidéo" },
  { key: "ACCOUNTANT", label: "Comptable & Finance" },
  { key: "HR", label: "Ressources Humaines" },
];

const DEPARTMENT_LABELS: Record<string, { label: string; color: string }> = {
  COMMERCIAL: { label: "Commercial", color: "bg-blue-500/10 text-blue-400 border-blue-500/20" },
  PROSPECTION: { label: "Prospection", color: "bg-sky-500/10 text-sky-400 border-sky-500/20" },
  SALES: { label: "Ventes", color: "bg-indigo-500/10 text-indigo-400 border-indigo-500/20" },
  CUSTOMER_RELATIONS: { label: "Relation Client", color: "bg-cyan-500/10 text-cyan-400 border-cyan-500/20" },
  MARKETING: { label: "Marketing", color: "bg-purple-500/10 text-purple-400 border-purple-500/20" },
  SOCIAL_MEDIA: { label: "Social Media", color: "bg-pink-500/10 text-pink-400 border-pink-500/20" },
  ADS: { label: "Ads / Média", color: "bg-rose-500/10 text-rose-400 border-rose-500/20" },
  CONTENT: { label: "Création Contenu", color: "bg-fuchsia-500/10 text-fuchsia-400 border-fuchsia-500/20" },
  TECHNICAL: { label: "Technique", color: "bg-amber-500/10 text-amber-400 border-amber-500/20" },
  DESIGN: { label: "Design UI/UX", color: "bg-teal-500/10 text-teal-400 border-teal-500/20" },
  VIDEO: { label: "Monteur Vidéo", color: "bg-orange-500/10 text-orange-400 border-orange-500/20" },
  DEVELOPMENT: { label: "Dév Web / IT", color: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" },
  ADMINISTRATION: { label: "Direction / Admin", color: "bg-violet-500/10 text-violet-400 border-violet-500/20" },
  FINANCE: { label: "Finance & Compta", color: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20" },
  HR: { label: "Ressources Humaines", color: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" },
};

const STATUS_BADGES: Record<AttendanceStatus, { label: string; bg: string; text: string }> = {
  PRESENT: { label: "Présent", bg: "bg-emerald-500/10 border-emerald-500/30", text: "text-emerald-400" },
  LATE: { label: "En Retard", bg: "bg-amber-500/10 border-amber-500/30", text: "text-amber-400" },
  ABSENT: { label: "Absent (Non pointé)", bg: "bg-rose-500/10 border-rose-500/30", text: "text-rose-400" },
  ON_LEAVE: { label: "En Congé", bg: "bg-blue-500/10 border-blue-500/30", text: "text-blue-400" },
  HALF_DAY: { label: "Demi-Journée", bg: "bg-purple-500/10 border-purple-500/30", text: "text-purple-400" },
};

export function ParametresClient({
  users,
  commissionRules,
  auditLogs,
  agencyConfig,
  outreachTemplates = DEFAULT_OUTREACH_TEMPLATES,
  attendances = [],
  employees = [],
  attendanceStats = { totalRecorded: 0, todayCount: 0, todayCompleted: 0, todayLates: 0 },
  registrationRequests = [],
  initialTab,
  standalone = false,
  sectionTitle,
  sectionDescription,
  notificationRoutings = [],
  notificationRoutingDefaults,
  directionAccessConfigs = [],
}: ParametresClientProps) {
  const router = useRouter();
  type TabType = "USERS" | "COMMISSIONS" | "AGENCY" | "AUDIT" | "ATTENDANCE" | "UPDATES" | "BACKUP" | "NOTIFICATIONS" | "DIRECTION";
  const validTabs: TabType[] = ["ATTENDANCE", "USERS", "COMMISSIONS", "AGENCY", "AUDIT", "UPDATES", "BACKUP", "NOTIFICATIONS", "DIRECTION"];

  const getInitialTab = (): TabType => {
    if (initialTab && validTabs.includes(initialTab as TabType)) {
      return initialTab as TabType;
    }
    return "ATTENDANCE";
  };

  const [activeTab, setActiveTab] = useState<TabType>(getInitialTab());
  const [userSubTab, setUserSubTab] = useState<"COLLABORATORS" | "REQUESTS">("COLLABORATORS");
  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [requestActionLoadingId, setRequestActionLoadingId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (!standalone) {
        const tabFromUrl = params.get("tab") as any;
        if (tabFromUrl && validTabs.includes(tabFromUrl)) {
          setActiveTab(tabFromUrl);
        }
      }
      const sub = params.get("subtab");
      if (sub === "REQUESTS" || sub === "DEMANDES") {
        setUserSubTab("REQUESTS");
      }
    } catch {}
  }, [standalone]);

  const handleSelectTab = (tab: TabType) => {
    setActiveTab(tab);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", tab);
      window.history.replaceState(null, "", url.toString());
    } catch {}
  };

  const handleApproveRequest = async (userId: string, userName: string) => {
    if (!confirm(`Confirmer l'approbation du compte pour ${userName} ?`)) return;
    setRequestActionLoadingId(userId);
    try {
      await approveRegistrationRequestAction(userId);
      router.refresh();
    } catch (err: any) {
      alert(err.message || "Erreur lors de l'approbation");
    } finally {
      setRequestActionLoadingId(null);
    }
  };

  const handleRejectRequest = async (userId: string, userName: string) => {
    const reason = prompt(`Motif du refus pour ${userName} (optionnel) :`, "Critères d'accès non remplis");
    if (reason === null) return;
    setRequestActionLoadingId(userId);
    try {
      await rejectRegistrationRequestAction(userId, reason);
      router.refresh();
    } catch (err: any) {
      alert(err.message || "Erreur lors du rejet");
    } finally {
      setRequestActionLoadingId(null);
    }
  };

  // Modals
  const [showUserModal, setShowUserModal] = useState(false);
  const [showRuleModal, setShowRuleModal] = useState(false);
  const [passwordModalUser, setPasswordModalUser] = useState<UserItem | null>(null);
  const [newDirectPassword, setNewDirectPassword] = useState("");
  const [passwordActionLoading, setPasswordActionLoading] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const handleAdminDirectSetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordModalUser || !newDirectPassword) return;
    if (newDirectPassword.length < 6) {
      setPasswordFeedback({ type: "error", message: "Le mot de passe doit comporter au moins 6 caractères." });
      return;
    }
    try {
      setPasswordActionLoading(true);
      setPasswordFeedback(null);
      await adminDirectSetUserPasswordAction(passwordModalUser.id, newDirectPassword);
      setPasswordFeedback({ type: "success", message: `Nouveau mot de passe enregistré avec succès pour ${passwordModalUser.name} !` });
      setNewDirectPassword("");
    } catch (err: any) {
      setPasswordFeedback({ type: "error", message: err.message || "Erreur lors de la mise à jour du mot de passe." });
    } finally {
      setPasswordActionLoading(false);
    }
  };

  const handleAdminSendResetEmail = async () => {
    if (!passwordModalUser) return;
    try {
      setPasswordActionLoading(true);
      setPasswordFeedback(null);
      await adminTriggerPasswordResetAction(passwordModalUser.id);
      setPasswordFeedback({ type: "success", message: `Lien de réinitialisation sécurisé envoyé à ${passwordModalUser.email} !` });
    } catch (err: any) {
      setPasswordFeedback({ type: "error", message: err.message || "Erreur lors de l'envoi de l'e-mail." });
    } finally {
      setPasswordActionLoading(false);
    }
  };

  // New User Form
  const [newUserName, setNewUserName] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserRole, setNewUserRole] = useState<Role>("SALES_REP");
  const [newUserPhone, setNewUserPhone] = useState("");

  // New Rule Form
  const [newRuleName, setNewRuleName] = useState("");
  const [newRuleType, setNewRuleType] = useState<CommissionRuleType>(
    "NEW_CLIENT_PERCENTAGE"
  );
  const [newRuleRate, setNewRuleRate] = useState<number>(10);
  const [newRuleDesc, setNewRuleDesc] = useState("");

  // Attendance Filters
  const [attSearch, setAttSearch] = useState("");
  const [attDeptFilter, setAttDeptFilter] = useState<string>("ALL");
  const [attStatusFilter, setAttStatusFilter] = useState<string>("ALL");
  const [attDateFilter, setAttDateFilter] = useState<"ALL" | "TODAY" | "THIS_WEEK" | "CUSTOM">("ALL");
  const [attCustomDate, setAttCustomDate] = useState("");

  // Attendance Modal state
  const [showAttendanceModal, setShowAttendanceModal] = useState(false);
  const [editingAttendance, setEditingAttendance] = useState<AttendanceItem | null>(null);
  const [formEmployeeId, setFormEmployeeId] = useState("");
  const [formDate, setFormDate] = useState(new Date().toISOString().split("T")[0]);
  const [formClockIn, setFormClockIn] = useState("09:00");
  const [formClockOut, setFormClockOut] = useState("17:00");
  const [formStatus, setFormStatus] = useState<AttendanceStatus>("PRESENT");
  const [formNotes, setFormNotes] = useState("");

  // Agency Config (Local state)
  const [agencyName, setAgencyName] = useState(agencyConfig.name);
  const [agencyAddress, setAgencyAddress] = useState(agencyConfig.address);
  const [agencyPhone, setAgencyPhone] = useState(agencyConfig.phone);
  const [agencyEmail, setAgencyEmail] = useState(agencyConfig.email);
  const [agencyRip, setAgencyRip] = useState(agencyConfig.baridiMobRip);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [whatsappMessage, setWhatsappMessage] = useState(outreachTemplates.whatsappMessage);
  const [emailSubject, setEmailSubject] = useState(outreachTemplates.emailSubject);
  const [emailBody, setEmailBody] = useState(outreachTemplates.emailBody);
  const [presentationFileName, setPresentationFileName] = useState(outreachTemplates.presentationFileName);
  const [whatsappSaved, setWhatsappSaved] = useState(false);
  const [emailSaved, setEmailSaved] = useState(false);
  const [outreachError, setOutreachError] = useState<string | null>(null);
  const [presentationUploading, setPresentationUploading] = useState(false);

  // Notification email routing
  const categoryLabels: Record<NotificationCategoryKey, string> = notificationRoutingDefaults?.categoryLabels || {
    APPOINTMENT: "Rendez-vous",
    CLIENT: "Nouveaux clients",
    TASK: "T?ches / Production",
    ATTENDANCE: "Pointages / Pr?sences",
    STATS: "Statistiques & rapports",
    MONTHLY_OBJECTIVES: "Objectifs d?but de mois",
    PAYMENT: "Paiements & facturation",
    FOLLOWUP: "Relances clients",
    CALL: "Appels commerciaux",
    SYSTEM: "Syst?me / Alertes importantes",
  };
  const roleDefaults = notificationRoutingDefaults?.roleDefaults || {};
  const defaultRoutingEmails = notificationRoutingDefaults?.defaultEmails || ["zidanesidahmed18@gmail.com", "toufikzidane325@gmail.com"];
  const [routingLabel, setRoutingLabel] = useState("");
  const [routingEmail, setRoutingEmail] = useState("");
  const [routingRole, setRoutingRole] = useState<string>("ALL");
  const [routingCategories, setRoutingCategories] = useState<NotificationCategoryKey[]>(["APPOINTMENT", "CLIENT"]);
  const [routingIsActive, setRoutingIsActive] = useState(true);
  const [routingSaving, setRoutingSaving] = useState(false);
  const [routingFeedback, setRoutingFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const toggleRoutingCategory = (cat: NotificationCategoryKey) => {
    setRoutingCategories((prev) => prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]);
  };
  const applyRoleDefaultsToRouting = (roleKey: string) => {
    setRoutingRole(roleKey);
    if (roleKey !== "ALL" && (roleDefaults as any)[roleKey]?.length) {
      setRoutingCategories((roleDefaults as any)[roleKey] as NotificationCategoryKey[]);
    }
  };
  const handleCreateRouting = async (e: React.FormEvent) => {
    e.preventDefault();
    setRoutingFeedback(null);
    if (!routingEmail.trim()) { setRoutingFeedback({ type: "error", message: "Veuillez saisir une adresse e-mail." }); return; }
    if (routingCategories.length === 0) { setRoutingFeedback({ type: "error", message: "S?lectionnez au moins un type de notification." }); return; }
    try {
      setRoutingSaving(true);
      await createNotificationRoutingAction({
        label: routingLabel.trim() || undefined,
        email: routingEmail.trim(),
        role: routingRole === "ALL" ? null : (routingRole as Role),
        categories: routingCategories,
        isActive: routingIsActive,
      });
      setRoutingLabel(""); setRoutingEmail(""); setRoutingRole("ALL"); setRoutingCategories(["APPOINTMENT","CLIENT"]); setRoutingIsActive(true);
      setRoutingFeedback({ type: "success", message: "Destinataire ajout? avec succ?s. Les notifications s?lectionn?es lui seront envoy?es par e-mail." });
      router.refresh();
    } catch (err: any) {
      setRoutingFeedback({ type: "error", message: err?.message || "Erreur lors de l'ajout du destinataire." });
    } finally { setRoutingSaving(false); }
  };
  const handleToggleRoutingActive = async (item: NotificationRoutingItem) => {
    try { setRoutingSaving(true); await updateNotificationRoutingAction(item.id, { isActive: !item.isActive }); router.refresh(); }
    catch (err:any) { alert(err?.message || "Erreur lors de la mise ? jour"); } finally { setRoutingSaving(false); }
  };
  const handleDeleteRouting = async (item: NotificationRoutingItem) => {
    if (!confirm(`Supprimer le routage e-mail pour ${item.email} ?`)) return;
    try { setRoutingSaving(true); await deleteNotificationRoutingAction(item.id); router.refresh(); }
    catch (err:any) { alert(err?.message || "Erreur lors de la suppression"); } finally { setRoutingSaving(false); }
  };

  // Direction principale
  const activeDirectionUsers = users.filter((user) => user.isActive);
  const [directionProfileId, setDirectionProfileId] = useState<string>(() => {
    const configured = activeDirectionUsers.find((user) =>
      (directionAccessConfigs || []).some((config) => config.profileId === user.id)
    );
    return configured?.id || activeDirectionUsers[0]?.id || "";
  });
  const [directionForm, setDirectionForm] = useState<{ pageKeys: string[]; quickActionKeys: string[]; canAttend: boolean; attendeeIds: string[] }>({
    pageKeys: [],
    quickActionKeys: [],
    canAttend: false,
    attendeeIds: [],
  });
  const [directionFeedback, setDirectionFeedback] = useState<string | null>(null);
  const [directionFeedbackError, setDirectionFeedbackError] = useState(false);

  useEffect(() => {
    const cfg = (directionAccessConfigs || []).find((c: any) => c.profileId === directionProfileId);
    setDirectionForm({
      pageKeys: cfg ? visibleDirectionPageKeys(cfg.pageKeys || []) : [],
      quickActionKeys: visibleQuickActionKeys(cfg?.quickActionKeys),
      canAttend: !!cfg?.canAttend,
      attendeeIds: cfg?.attendeeIds || [],
    });
  }, [directionProfileId, directionAccessConfigs]);

  const handleSaveDirectionConfig = () => {
    if (!directionProfileId) return;
    startTransition(async () => {
      try {
        await saveDirectionAccessConfigAction({
          profileId: directionProfileId,
          ...directionForm,
        });
        setDirectionFeedbackError(false);
        setDirectionFeedback("Configuration enregistrée. Les pages, les accès rapides et les autorisations de réunion s'appliquent à ce profil.");
        router.refresh();
      } catch (err: any) {
        setDirectionFeedbackError(true);
        setDirectionFeedback(err?.message || "Erreur lors de l'enregistrement.");
      }
    });
  };

  const handleOpenNewAttendance = () => {
    setEditingAttendance(null);
    setFormEmployeeId(employees[0]?.id || "");
    setFormDate(new Date().toISOString().split("T")[0]);
    setFormClockIn("09:00");
    setFormClockOut("17:00");
    setFormStatus("PRESENT");
    setFormNotes("");
    setShowAttendanceModal(true);
  };

  const handleEditAttendance = (item: AttendanceItem) => {
    setEditingAttendance(item);
    setFormEmployeeId(item.employeeId);
    setFormDate(new Date(item.date).toISOString().split("T")[0]);
    setFormClockIn(
      item.clockIn
        ? new Date(item.clockIn).toLocaleTimeString("fr-FR", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })
        : ""
    );
    setFormClockOut(
      item.clockOut
        ? new Date(item.clockOut).toLocaleTimeString("fr-FR", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })
        : ""
    );
    setFormStatus(item.status);
    setFormNotes(item.notes || "");
    setShowAttendanceModal(true);
  };

  const handleSaveAttendance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formEmployeeId || !formDate) {
      alert("Veuillez sélectionner un collaborateur et une date.");
      return;
    }

    startTransition(async () => {
      try {
        await adminSaveAttendanceAction({
          employeeId: formEmployeeId,
          date: formDate,
          clockInTime: formClockIn || undefined,
          clockOutTime: formClockOut || undefined,
          status: formStatus,
          notes: formNotes,
        });
        setShowAttendanceModal(false);
        router.refresh();
      } catch (err: any) {
        alert(err.message || "Erreur lors de l'enregistrement du pointage");
      }
    });
  };

  const handleDeleteAttendance = (id: string, name: string) => {
    if (!confirm(`Confirmer la suppression du pointage pour ${name} ?`)) {
      return;
    }

    startTransition(async () => {
      try {
        await adminDeleteAttendanceAction(id);
        router.refresh();
      } catch (err: any) {
        alert(err.message || "Erreur lors de la suppression");
      }
    });
  };

  const handleSyncAbsences = () => {
    startTransition(async () => {
      try {
        const res = await autoSyncDailyAbsencesAction({ daysBack: 7, includeToday: true });
        alert(res.message);
        router.refresh();
      } catch (err: any) {
        alert(err.message || "Erreur de synchronisation des absences");
      }
    });
  };

  const formatDuration = (mins: number) => {
    if (mins <= 0) return "—";
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m} min`;
    return `${h}h ${m.toString().padStart(2, "0")}m`;
  };

  // Filtered attendances
  const filteredAttendances = attendances.filter((a) => {
    if (attSearch.trim()) {
      const q = attSearch.toLowerCase();
      const matchName = `${a.employee.firstName} ${a.employee.lastName}`.toLowerCase().includes(q);
      const matchPos = (a.employee.position || "").toLowerCase().includes(q);
      const matchDept = (a.employee.department || "").toLowerCase().includes(q);
      const matchNotes = (a.notes || "").toLowerCase().includes(q);
      if (!matchName && !matchPos && !matchDept && !matchNotes) return false;
    }

    if (attDeptFilter !== "ALL" && a.employee.department !== attDeptFilter) {
      return false;
    }

    if (attStatusFilter !== "ALL" && a.status !== attStatusFilter) {
      return false;
    }

    const attDateObj = new Date(a.date);
    const today = new Date();
    const todayStr = new Date(today.getFullYear(), today.getMonth(), today.getDate()).toDateString();

    if (attDateFilter === "TODAY") {
      if (attDateObj.toDateString() !== todayStr) return false;
    } else if (attDateFilter === "THIS_WEEK") {
      const nowMs = today.getTime();
      const diffDays = (nowMs - attDateObj.getTime()) / (1000 * 3600 * 24);
      if (diffDays < 0 || diffDays > 7) return false;
    } else if (attDateFilter === "CUSTOM" && attCustomDate) {
      const cDate = new Date(attCustomDate);
      if (attDateObj.toDateString() !== cDate.toDateString()) return false;
    }

    return true;
  });

  const handleExportCSV = () => {
    if (filteredAttendances.length === 0) {
      alert("Aucune donnée de pointage à exporter selon vos critères.");
      return;
    }

    const headers = [
      "Date",
      "Collaborateur",
      "Departement",
      "Poste",
      "Heure Arrivee",
      "Heure Sortie",
      "Duree (Minutes)",
      "Duree (Heures)",
      "Statut",
      "Notes",
    ];

    const rows = filteredAttendances.map((a) => {
      const dateStr = new Date(a.date).toLocaleDateString("fr-FR");
      const fullName = `${a.employee.firstName} ${a.employee.lastName}`;
      const clockInStr = a.clockIn
        ? new Date(a.clockIn).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
        : "—";
      const clockOutStr = a.clockOut
        ? new Date(a.clockOut).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
        : "—";
      const hours = (a.durationMinutes / 60).toFixed(2);
      const escape = (val: string) => `"${val.replace(/"/g, '""')}"`;

      return [
        escape(dateStr),
        escape(fullName),
        escape(a.employee.department),
        escape(a.employee.position),
        escape(clockInStr),
        escape(clockOutStr),
        a.durationMinutes,
        hours,
        escape(a.status),
        escape(a.notes || ""),
      ].join(";");
    });

    const csvContent = "\uFEFF" + [headers.join(";"), ...rows].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute(
      "download",
      `registre_pointages_vectora_digital_${new Date().toISOString().split("T")[0]}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserName.trim() || !newUserEmail.trim()) {
      alert("Nom et email requis");
      return;
    }

    startTransition(async () => {
      try {
        await createUserAction({
          name: newUserName,
          email: newUserEmail,
          role: newUserRole,
          phone: newUserPhone,
        });
        setShowUserModal(false);
        router.refresh();
      } catch (err: any) {
        alert(err.message || "Erreur de création d'utilisateur");
      }
    });
  };

  const handleUpdateUserRole = (id: string, role: Role) => {
    startTransition(async () => {
      try {
        await updateUserAction(id, { role });
        router.refresh();
      } catch (err: any) {
        alert(err.message || "Erreur");
      }
    });
  };

  const handleToggleUserActive = (id: string, current: boolean) => {
    startTransition(async () => {
      try {
        await updateUserAction(id, { isActive: !current });
        router.refresh();
      } catch (err: any) {
        alert(err.message || "Erreur");
      }
    });
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRuleName.trim() || newRuleRate <= 0) {
      alert("Champs requis manquants");
      return;
    }

    startTransition(async () => {
      try {
        await createCommissionRuleAction({
          name: newRuleName,
          ruleType: newRuleType,
          ratePercentage: newRuleRate,
          description: newRuleDesc,
        });
        setShowRuleModal(false);
        router.refresh();
      } catch (err: any) {
        alert(err.message || "Erreur de création de règle");
      }
    });
  };

  const handleToggleRuleActive = (id: string, current: boolean) => {
    startTransition(async () => {
      try {
        await updateCommissionRuleAction(id, { isActive: !current });
        router.refresh();
      } catch (err: any) {
        alert(err.message || "Erreur");
      }
    });
  };

  const handleSaveAgency = (e: React.FormEvent) => {
    e.preventDefault();
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 3000);
  };

  const handleSaveWhatsApp = () => {
    setOutreachError(null);
    startTransition(async () => {
      try {
        await saveWhatsAppTemplateAction(whatsappMessage);
        setWhatsappSaved(true);
        setTimeout(() => setWhatsappSaved(false), 3000);
        router.refresh();
      } catch (err: any) {
        setOutreachError(err?.message || "Erreur lors de l'enregistrement du message WhatsApp.");
      }
    });
  };

  const handleSaveEmailTemplate = () => {
    setOutreachError(null);
    startTransition(async () => {
      try {
        await saveEmailTemplateAction(emailSubject, emailBody);
        setEmailSaved(true);
        setTimeout(() => setEmailSaved(false), 3000);
        router.refresh();
      } catch (err: any) {
        setOutreachError(err?.message || "Erreur lors de l'enregistrement de l'e-mail standard.");
      }
    });
  };

  const handleUploadPresentation = (file: File | null) => {
    if (!file) return;
    setOutreachError(null);
    setPresentationUploading(true);
    startTransition(async () => {
      try {
        const formData = new FormData();
        formData.append("file", file);
        const result = await uploadWhatsAppPresentationAction(formData);
        setPresentationFileName(result.filename);
        router.refresh();
      } catch (err: any) {
        setOutreachError(err?.message || "Erreur lors du remplacement du fichier.");
      } finally {
        setPresentationUploading(false);
      }
    });
  };

  const SectionIcon = (() => {
    switch (activeTab) {
      case "ATTENDANCE": return Clock;
      case "USERS": return Users;
      case "DIRECTION": return ShieldCheck;
      case "COMMISSIONS": return Percent;
      case "NOTIFICATIONS": return Mail;
      case "AGENCY": return Building2;
      case "AUDIT": return History;
      case "BACKUP": return Database;
      case "UPDATES": return RefreshCw;
      default: return Settings;
    }
  })();

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-100 flex items-center gap-2.5">
            <SectionIcon className="w-7 h-7 text-indigo-400" />
            {standalone && sectionTitle ? sectionTitle : "Configuration Système & Paramètres Agence"}
          </h1>
          <p className="text-sm text-neutral-400 mt-1">
            {standalone && sectionDescription
              ? sectionDescription
              : "Administration des comptes RBAC, barèmes de commissions commerciales et traçabilité."}
          </p>
        </div>
      </div>

      {/* Tabs (masqués quand chaque page de paramètres est autonome dans le sidebar) */}
      {!standalone && (
      <div className="flex flex-wrap items-center gap-2 border-b border-neutral-800 pb-3">
        <button
          onClick={() => handleSelectTab("ATTENDANCE")}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-2 ${
            activeTab === "ATTENDANCE"
              ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
              : "text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/50"
          }`}
        >
          <Clock className="w-4 h-4" />
          Pointages & Émargement ({attendances.length})
        </button>
        <button
          onClick={() => handleSelectTab("USERS")}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-2 ${
            activeTab === "USERS"
              ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
              : "text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/50"
          }`}
        >
          <Users className="w-4 h-4" />
          Rôles & Permissions ({users.length})
          {registrationRequests.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-amber-500 text-[10px] font-bold text-neutral-950 animate-pulse">
              {registrationRequests.length}
            </span>
          )}
        </button>
        <button
          onClick={() => handleSelectTab("COMMISSIONS")}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-2 ${
            activeTab === "COMMISSIONS"
              ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
              : "text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/50"
          }`}
        >
          <Percent className="w-4 h-4" />
          Barèmes de Commissions ({commissionRules.length})
        </button>
        <button
          onClick={() => handleSelectTab("AGENCY")}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-2 ${
            activeTab === "AGENCY"
              ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
              : "text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/50"
          }`}
        >
          <Building2 className="w-4 h-4" />
          Identité Agence & RIB
        </button>
        <button
          onClick={() => handleSelectTab("AUDIT")}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-2 ${
            activeTab === "AUDIT"
              ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
              : "text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/50"
          }`}
        >
          <History className="w-4 h-4" />
          Journal d'Audit ({auditLogs.length})
        </button>
        <button
          onClick={() => handleSelectTab("UPDATES")}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-2 ${
            activeTab === "UPDATES"
              ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
              : "text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/50"
          }`}
        >
          <RefreshCw className="w-4 h-4" />
          Mises à jour & Déploiement
        </button>
        <button
          onClick={() => handleSelectTab("NOTIFICATIONS")}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-2 ${
            activeTab === "NOTIFICATIONS"
              ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
              : "text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/50"
          }`}
        >
          <Mail className="w-4 h-4" />
          Notifications & Emails
        </button>
        <button
          onClick={() => handleSelectTab("DIRECTION")}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-2 ${
            activeTab === "DIRECTION"
              ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
              : "text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/50"
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          Direction principale
        </button>
        <button
          onClick={() => handleSelectTab("BACKUP")}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-2 ${
            activeTab === "BACKUP"
              ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
              : "text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/50"
          }`}
        >
          <Database className="w-4 h-4" />
          Sauvegardes BD
        </button>
      </div>
      )}

      {/* TAB 0: ATTENDANCE (Registre des Pointages & Émargements) */}
      {activeTab === "ATTENDANCE" && (
        <div className="space-y-6">
          {/* Top KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-neutral-900/80 border border-neutral-800 rounded-2xl p-4 flex items-center gap-3.5 shadow-sm">
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                <UserCheck className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">Pointés Présents</p>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-2xl font-bold text-neutral-100 font-mono">{attendanceStats.todayCount}</span>
                  <span className="text-xs text-neutral-500">aujourd'hui</span>
                </div>
              </div>
            </div>

            <div className="bg-neutral-900/80 border border-neutral-800 rounded-2xl p-4 flex items-center gap-3.5 shadow-sm">
              <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">Départs Validés</p>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-2xl font-bold text-neutral-100 font-mono">{attendanceStats.todayCompleted}</span>
                  <span className="text-xs text-neutral-500">journées finies</span>
                </div>
              </div>
            </div>

            <div className="bg-neutral-900/80 border border-neutral-800 rounded-2xl p-4 flex items-center gap-3.5 shadow-sm">
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400">
                <UserX className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">Absents Automatiques</p>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-2xl font-bold text-rose-400 font-mono">{attendanceStats.todayAbsents ?? 0}</span>
                  <span className="text-xs text-neutral-500">sans pointage</span>
                </div>
              </div>
            </div>

            <div className="bg-neutral-900/80 border border-neutral-800 rounded-2xl p-4 flex items-center gap-3.5 shadow-sm">
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">Retards Constatés</p>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-2xl font-bold text-amber-400 font-mono">{attendanceStats.todayLates}</span>
                  <span className="text-xs text-neutral-500">aujourd'hui</span>
                </div>
              </div>
            </div>
          </div>

          {/* Search & Filter Bar */}
          <div className="bg-neutral-900/60 border border-neutral-800 p-4 rounded-2xl flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 flex-1">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Rechercher collaborateur, poste, pôle, notes..."
                  value={attSearch}
                  onChange={(e) => setAttSearch(e.target.value)}
                  className="w-full bg-neutral-950/80 border border-neutral-800 rounded-xl pl-10 pr-3.5 py-2 text-sm text-neutral-200 placeholder:text-neutral-500 focus:outline-none focus:border-indigo-500 transition"
                />
              </div>

              {/* Date Filter */}
              <select
                value={attDateFilter}
                onChange={(e) => setAttDateFilter(e.target.value as any)}
                className="bg-neutral-950/80 border border-neutral-800 rounded-xl px-3 py-2 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500"
              >
                <option value="ALL">Toutes les dates</option>
                <option value="TODAY">Aujourd'hui</option>
                <option value="THIS_WEEK">7 derniers jours</option>
                <option value="CUSTOM">Date spécifique...</option>
              </select>

              {attDateFilter === "CUSTOM" && (
                <input
                  type="date"
                  value={attCustomDate}
                  onChange={(e) => setAttCustomDate(e.target.value)}
                  className="bg-neutral-950/80 border border-neutral-800 rounded-xl px-3 py-2 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500"
                />
              )}

              {/* Department Filter */}
              <select
                value={attDeptFilter}
                onChange={(e) => setAttDeptFilter(e.target.value)}
                className="bg-neutral-950/80 border border-neutral-800 rounded-xl px-3 py-2 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500"
              >
                <option value="ALL">Tous les pôles</option>
                {Object.entries(DEPARTMENT_LABELS).map(([key, info]) => (
                  <option key={key} value={key}>
                    {info.label}
                  </option>
                ))}
              </select>

              {/* Status Filter */}
              <select
                value={attStatusFilter}
                onChange={(e) => setAttStatusFilter(e.target.value)}
                className="bg-neutral-950/80 border border-neutral-800 rounded-xl px-3 py-2 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500"
              >
                <option value="ALL">Tous statuts</option>
                <option value="PRESENT">Présent</option>
                <option value="LATE">En retard</option>
                <option value="ABSENT">Absent (Non pointé)</option>
                <option value="ON_LEAVE">En congé</option>
                <option value="HALF_DAY">Demi-journée</option>
              </select>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-2.5">
              <button
                onClick={handleSyncAbsences}
                disabled={isPending}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 font-medium text-sm transition border border-neutral-700/50 disabled:opacity-50"
                title="Vérifier et synchroniser immédiatement les absences pour les collaborateurs n'ayant pas pointé"
              >
                <RefreshCw className={`w-4 h-4 text-rose-400 ${isPending ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">Sync Absences</span>
              </button>

              <button
                onClick={handleExportCSV}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 font-medium text-sm transition border border-neutral-700/50"
                title="Exporter le registre en fichier Excel/CSV"
              >
                <Download className="w-4 h-4 text-emerald-400" />
                <span className="hidden sm:inline">Export CSV</span>
              </button>

              <button
                onClick={handleOpenNewAttendance}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm transition shadow-lg shadow-indigo-600/20"
              >
                <Plus className="w-4 h-4" />
                <span>Nouveau Pointage</span>
              </button>
            </div>
          </div>

          {/* Table */}
          <div className="bg-neutral-900/70 border border-neutral-800 rounded-2xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-neutral-800 bg-neutral-950/40 text-neutral-400 text-xs uppercase font-semibold">
                    <th className="py-3.5 px-4">Date</th>
                    <th className="py-3.5 px-4">Collaborateur</th>
                    <th className="py-3.5 px-4">Pôle / Département</th>
                    <th className="py-3.5 px-4 text-center">Arrivée</th>
                    <th className="py-3.5 px-4 text-center">Sortie</th>
                    <th className="py-3.5 px-4 text-center">Durée</th>
                    <th className="py-3.5 px-4 text-center">Statut</th>
                    <th className="py-3.5 px-4">Notes / Motif</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800/60">
                  {filteredAttendances.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-neutral-400">
                        <Clock className="w-8 h-8 text-neutral-600 mx-auto mb-2 opacity-50" />
                        <p className="text-sm font-medium">Aucun pointage trouvé pour ces critères.</p>
                        <p className="text-xs text-neutral-500 mt-1">
                          Les collaborateurs pointent depuis leur dashboard ou vous pouvez créer un pointage manuellement.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    filteredAttendances.map((att) => {
                      const dept = DEPARTMENT_LABELS[att.employee.department] || {
                        label: att.employee.department,
                        color: "bg-neutral-800 text-neutral-300 border-neutral-700",
                      };
                      const isWeekendDay = [5, 6].includes(new Date(att.date).getDay());
                      const isWeekend = isWeekendDay && att.status === "ABSENT" && !att.clockIn && !att.clockOut;
                      const statusInfo = isWeekend
                        ? { label: "Week-end (Chômé & payé)", bg: "bg-blue-500/10 border-blue-500/30", text: "text-blue-400" }
                        : STATUS_BADGES[att.status] || {
                            label: att.status,
                            bg: "bg-neutral-800 border-neutral-700",
                            text: "text-neutral-300",
                          };
                      const clockInDate = att.clockIn ? new Date(att.clockIn) : null;
                      const clockOutDate = att.clockOut ? new Date(att.clockOut) : null;
                      const isToday =
                        new Date(att.date).toDateString() === new Date().toDateString();

                      return (
                        <tr key={att.id} className="hover:bg-neutral-800/30 transition">
                          {/* Date */}
                          <td className="py-3.5 px-4 font-mono text-xs text-neutral-300 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <Calendar className="w-3.5 h-3.5 text-neutral-500" />
                              <span>{new Date(att.date).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</span>
                            </div>
                          </td>

                          {/* Collaborateur */}
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-indigo-600 to-purple-600 flex items-center justify-center text-white text-xs font-bold shrink-0">
                                {att.employee.firstName.charAt(0)}
                                {att.employee.lastName.charAt(0)}
                              </div>
                              <div>
                                <p className="font-semibold text-neutral-200">
                                  {att.employee.firstName} {att.employee.lastName}
                                </p>
                                <p className="text-xs text-neutral-400">
                                  {att.employee.position}
                                </p>
                              </div>
                            </div>
                          </td>

                          {/* Pôle / Département */}
                          <td className="py-3.5 px-4">
                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${dept.color}`}>
                              {dept.label}
                            </span>
                          </td>

                          {/* Heure d'Arrivée */}
                          <td className="py-3.5 px-4 text-center whitespace-nowrap">
                            {clockInDate ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 font-mono text-xs font-semibold">
                                <Clock className="w-3 h-3" />
                                {clockInDate.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
                              </span>
                            ) : isWeekend ? (
                              <span className="text-xs text-neutral-500 italic">Repos</span>
                            ) : att.status === "ABSENT" ? (
                              <span className="text-xs text-rose-400/80 font-medium italic">Non pointé</span>
                            ) : (
                              <span className="text-xs text-neutral-500">—</span>
                            )}
                          </td>

                          {/* Heure de Sortie */}
                          <td className="py-3.5 px-4 text-center whitespace-nowrap">
                            {clockOutDate ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/10 border border-blue-500/20 text-blue-400 font-mono text-xs font-semibold">
                                <Clock className="w-3 h-3" />
                                {clockOutDate.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
                              </span>
                            ) : clockInDate && isToday ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs font-medium animate-pulse">
                                En poste...
                              </span>
                            ) : isWeekend ? (
                              <span className="text-xs text-neutral-500 italic">Repos</span>
                            ) : att.status === "ABSENT" ? (
                              <span className="text-xs text-rose-400/80 font-medium italic">Non pointé</span>
                            ) : (
                              <span className="text-xs text-neutral-500">—</span>
                            )}
                          </td>

                          {/* Durée */}
                          <td className="py-3.5 px-4 text-center whitespace-nowrap">
                            <span
                              className={`font-mono text-xs font-bold ${
                                isWeekend ? "text-neutral-500" : att.status === "ABSENT" ? "text-rose-400/60" : "text-neutral-300"
                              }`}
                            >
                              {isWeekend ? "Repos" : att.status === "ABSENT" ? "0 min" : formatDuration(att.durationMinutes)}
                            </span>
                          </td>

                          {/* Statut */}
                          <td className="py-3.5 px-4 text-center whitespace-nowrap">
                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusInfo.bg} ${statusInfo.text}`}>
                              {statusInfo.label}
                            </span>
                          </td>

                          {/* Notes */}
                          <td className="py-3.5 px-4 text-xs text-neutral-400 max-w-xs truncate" title={att.notes || undefined}>
                            {att.notes || <span className="text-neutral-600">—</span>}
                          </td>

                          {/* Actions */}
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => handleEditAttendance(att)}
                                className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-indigo-400 transition"
                                title="Modifier ce pointage"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() =>
                                  handleDeleteAttendance(
                                    att.id,
                                    `${att.employee.firstName} ${att.employee.lastName}`
                                  )
                                }
                                className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-rose-400 transition"
                                title="Supprimer ce pointage"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: USERS / ROLES & PERMISSIONS */}
      {activeTab === "USERS" && (
        <div className="space-y-4">
          {/* Sous-onglets : Tous les Collaborateurs & Demandes d'inscription */}
          <div className="flex items-center gap-2 border-b border-neutral-800 pb-2">
            <button
              type="button"
              onClick={() => setUserSubTab("COLLABORATORS")}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                userSubTab === "COLLABORATORS"
                  ? "bg-amber-600 text-white shadow-md shadow-amber-600/20"
                  : "text-neutral-400 hover:text-neutral-200 hover:bg-neutral-900"
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Tous les Collaborateurs</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                userSubTab === "COLLABORATORS" ? "bg-white/20 text-white" : "bg-neutral-800 text-neutral-300"
              }`}>
                {users.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setUserSubTab("REQUESTS")}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                userSubTab === "REQUESTS"
                  ? "bg-amber-600 text-white shadow-md shadow-amber-600/20"
                  : "text-neutral-400 hover:text-neutral-200 hover:bg-neutral-900"
              }`}
            >
              <UserPlus className="w-4 h-4" />
              <span>Demandes d'inscription</span>
              {registrationRequests.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-[10px] font-bold text-neutral-950 animate-pulse">
                  {registrationRequests.length}
                </span>
              )}
            </button>
          </div>

          {/* SOUS-PARTIE 1 : TOUS LES COLLABORATEURS */}
          {userSubTab === "COLLABORATORS" && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="relative w-full sm:w-80">
                  <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Rechercher par nom, e-mail, rôle..."
                    value={userSearchQuery}
                    onChange={(e) => setUserSearchQuery(e.target.value)}
                    className="w-full h-9 pl-9 pr-4 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-200 text-xs focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                </div>
                <button
                  onClick={() => setShowUserModal(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs transition shadow-lg shadow-indigo-600/20 shrink-0 w-full sm:w-auto justify-center"
                >
                  <Plus className="w-4 h-4" /> Créer un Utilisateur
                </button>
              </div>

              <div className="bg-neutral-900/70 border border-neutral-800 rounded-2xl overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm border-collapse">
                    <thead>
                      <tr className="border-b border-neutral-800 bg-neutral-950/40 text-neutral-400 text-xs uppercase font-semibold">
                        <th className="py-3.5 px-4">Utilisateur</th>
                        <th className="py-3.5 px-4">Email</th>
                        <th className="py-3.5 px-4">Téléphone</th>
                        <th className="py-3.5 px-4">Rôle Attribué</th>
                        <th className="py-3.5 px-4 text-center">Statut</th>
                        <th className="py-3.5 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-800/60">
                      {users
                        .filter((u) => {
                          if (!userSearchQuery) return true;
                          const q = userSearchQuery.toLowerCase();
                          return (
                            u.name.toLowerCase().includes(q) ||
                            u.email.toLowerCase().includes(q) ||
                            (u.phone && u.phone.toLowerCase().includes(q)) ||
                            u.role.toLowerCase().includes(q)
                          );
                        })
                        .map((u) => (
                          <tr key={u.id} className="hover:bg-neutral-800/30 transition">
                            <td className="py-3 px-4 font-semibold text-neutral-200">
                              {u.name}
                            </td>
                            <td className="py-3 px-4 text-xs font-mono text-neutral-300">
                              {u.email}
                            </td>
                            <td className="py-3 px-4 text-xs font-mono text-neutral-400">
                              {u.phone || "—"}
                            </td>
                            <td className="py-3 px-4">
                              {u.role === "ADMIN" || u.email === "admin@boostera.dz" ? (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-950/40 border border-indigo-800/40 text-xs font-medium text-indigo-300">
                                  <Shield className="w-3 h-3 text-indigo-400" /> Administrateur
                                </span>
                              ) : (
                                <select
                                  value={u.role}
                                  onChange={(e) => handleUpdateUserRole(u.id, e.target.value as Role)}
                                  className="bg-neutral-950 border border-neutral-800 rounded-lg px-2.5 py-1 text-xs text-neutral-200 focus:outline-none focus:border-indigo-500"
                                >
                                  {ROLES.map((r) => (
                                    <option key={r.key} value={r.key}>
                                      {r.label}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </td>
                            <td className="py-3 px-4 text-center">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold ${
                                  u.isActive
                                    ? "bg-emerald-950/60 text-emerald-400 border border-emerald-800/40"
                                    : "bg-neutral-800 text-neutral-400"
                                }`}
                              >
                                {u.isActive ? "Actif" : "Désactivé"}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  onClick={() => {
                                    setPasswordModalUser(u);
                                    setNewDirectPassword("");
                                    setPasswordFeedback(null);
                                  }}
                                  title="Gérer le mot de passe de cet utilisateur"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold bg-indigo-950/40 hover:bg-indigo-900/60 text-indigo-300 border border-indigo-800/40 transition"
                                >
                                  <KeyRound className="w-3 h-3 text-indigo-400" />
                                  <span>Mot de passe</span>
                                </button>

                                {u.role === "ADMIN" || u.email === "admin@boostera.dz" ? (
                                  <span
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium text-neutral-400 bg-neutral-800/60 border border-neutral-700/40"
                                    title="Compte administrateur protégé : impossible à désactiver"
                                  >
                                    <Lock className="w-3 h-3 text-amber-400" />
                                    Protégé
                                  </span>
                                ) : (
                                  <button
                                    onClick={() => handleToggleUserActive(u.id, u.isActive)}
                                    className={`px-2.5 py-1 rounded text-xs font-semibold transition ${
                                      u.isActive
                                        ? "bg-rose-950/40 hover:bg-rose-900 text-rose-400 border border-rose-800/40"
                                        : "bg-emerald-950/50 hover:bg-emerald-900 text-emerald-400 border border-emerald-800/40"
                                    }`}
                                  >
                                    {u.isActive ? "Désactiver" : "Réactiver"}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* SOUS-PARTIE 2 : DEMANDES D'INSCRIPTION */}
          {userSubTab === "REQUESTS" && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-neutral-900/60 border border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-neutral-300">
                  <strong className="text-amber-400 font-bold">{registrationRequests.length}</strong> demande(s) d'inscription en attente d'approbation administrative.
                </div>
                <button
                  onClick={() => router.push("/register")}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 font-medium text-xs transition border border-neutral-700/60"
                >
                  <UserPlus className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Créer une Demande</span>
                </button>
              </div>

              <div className="bg-neutral-900/70 border border-neutral-800 rounded-2xl overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-neutral-800 bg-neutral-950/60 text-[11px] font-bold text-neutral-400 uppercase tracking-wider">
                        <th className="py-3 px-4">Collaborateur</th>
                        <th className="py-3 px-4">Adresse E-mail</th>
                        <th className="py-3 px-4">Département / Poste</th>
                        <th className="py-3 px-4">Date de Demande</th>
                        <th className="py-3 px-4 text-center">Statut</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-800/80">
                      {registrationRequests.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-12 text-center text-neutral-500">
                            Aucune demande d'inscription en attente. Tous les comptes ont été validés.
                          </td>
                        </tr>
                      ) : (
                        registrationRequests.map((r) => (
                          <tr key={r.id} className="hover:bg-neutral-800/30 transition-colors">
                            <td className="py-3 px-4">
                              <div className="font-semibold text-neutral-200">{r.name}</div>
                              {r.phone && <div className="text-[11px] text-neutral-400 font-mono">{r.phone}</div>}
                            </td>
                            <td className="py-3 px-4 text-neutral-300 font-mono text-[11px]">
                              {r.email}
                            </td>
                            <td className="py-3 px-4 text-neutral-300">
                              <div>{r.employee?.position || r.role}</div>
                              {r.employee?.department && (
                                <span className="text-[10px] text-neutral-500">{r.employee.department}</span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-neutral-400 text-[11px]">
                              {new Date(r.createdAt).toLocaleDateString("fr-FR", {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              })}
                            </td>
                            <td className="py-3 px-4 text-center">
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-950/60 text-amber-400 border border-amber-800/40">
                                En attente
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleApproveRequest(r.id, r.name)}
                                  disabled={requestActionLoadingId === r.id}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 font-semibold text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  title="Approuver cette demande"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>Accepter</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRejectRequest(r.id, r.name)}
                                  disabled={requestActionLoadingId === r.id}
                                  className="px-2.5 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30 font-semibold text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  title="Refuser cette demande"
                                >
                                  <X className="w-3 h-3" />
                                  <span>Refuser</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: COMMISSION RULES */}
      {activeTab === "COMMISSIONS" && (
        <div className="space-y-4">
          <div className="flex justify-between items-center bg-neutral-900/70 border border-neutral-800 rounded-2xl p-4">
            <p className="text-xs text-neutral-400">
              Barèmes automatiques appliqués au calcul mensuel des commissions de l'équipe commerciale.
            </p>
            <button
              onClick={() => setShowRuleModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition"
            >
              <Plus className="w-3.5 h-3.5" /> Nouvelle Règle
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {commissionRules.map((rule) => (
              <div
                key={rule.id}
                className="bg-neutral-900/70 border border-neutral-800 rounded-2xl p-5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-neutral-100 text-base">{rule.name}</h3>
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold ${
                      rule.isActive
                        ? "bg-emerald-950/60 text-emerald-400"
                        : "bg-neutral-800 text-neutral-400"
                    }`}
                  >
                    {rule.isActive ? "Active" : "Désactivée"}
                  </span>
                </div>

                <div className="text-2xl font-black font-mono text-indigo-400">
                  {rule.ratePercentage}%
                </div>

                <p className="text-xs text-neutral-400">
                  {rule.description || "Règle de commissionnement standard."}
                </p>

                <div className="pt-3 border-t border-neutral-800 flex justify-end">
                  <button
                    onClick={() => handleToggleRuleActive(rule.id, rule.isActive)}
                    className="text-xs text-neutral-400 hover:text-white transition"
                  >
                    {rule.isActive ? "Désactiver la règle" : "Activer la règle"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: AGENCY IDENTITY */}
      {activeTab === "AGENCY" && (
        <div className="space-y-5 max-w-3xl">
        <div className="bg-neutral-900/70 border border-neutral-800 rounded-2xl p-6">
          <h3 className="font-bold text-neutral-100 text-base mb-4 flex items-center gap-2">
            <Building2 className="w-5 h-5 text-indigo-400" />
            Paramètres de l'Agence & Mentions Légales
          </h3>

          <form onSubmit={handleSaveAgency} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                Raison Sociale de l'Agence
              </label>
              <input
                type="text"
                value={agencyName}
                onChange={(e) => setAgencyName(e.target.value)}
                className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                Adresse du Siège
              </label>
              <input
                type="text"
                value={agencyAddress}
                onChange={(e) => setAgencyAddress(e.target.value)}
                className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                  Téléphone Standard
                </label>
                <input
                  type="text"
                  value={agencyPhone}
                  onChange={(e) => setAgencyPhone(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                  Email de Contact
                </label>
                <input
                  type="email"
                  value={agencyEmail}
                  onChange={(e) => setAgencyEmail(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                Coordonnées RIP BaridiMob (pour factures)
              </label>
              <input
                type="text"
                value={agencyRip}
                onChange={(e) => setAgencyRip(e.target.value)}
                className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 font-mono"
              />
            </div>

            <div className="pt-3 flex items-center justify-between">
              {savedSuccess && (
                <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" /> Paramètres enregistrés avec succès
                </span>
              )}
              <div className="ml-auto">
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition"
                >
                  <Save className="w-4 h-4" /> Enregistrer les Modifications
                </button>
              </div>
            </div>
          </form>
        </div>

        {outreachError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
            {outreachError}
          </div>
        )}

        <div className="bg-neutral-900/70 border border-neutral-800 rounded-2xl p-6 space-y-4">
          <h3 className="font-bold text-neutral-100 text-base flex items-center gap-2">
            <WhatsAppIcon className="w-5 h-5 text-emerald-400" />
            WhatsApp standard
          </h3>
          <p className="text-xs text-neutral-400">
            Ce fichier et ce message sont utilisés lors de l&apos;envoi WhatsApp aux prospects. Variables : {"{{salutation}}"}, {"{{nom}}"}, {"{{entreprise}}"}, {"{{lien_presentation}}"}.
          </p>

          <div className="rounded-xl border border-neutral-800 bg-neutral-950 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">Fichier de présentation</p>
              <p className="text-sm text-neutral-100 mt-1">{presentationFileName}</p>
              <a
                href="/presentation-vectora-digital.pdf"
                target="_blank"
                rel="noreferrer"
                className="text-xs text-emerald-400 hover:text-emerald-300"
              >
                Ouvrir le fichier actuel
              </a>
            </div>
            <label className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold cursor-pointer">
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                disabled={presentationUploading || isPending}
                onChange={(e) => {
                  handleUploadPresentation(e.target.files?.[0] || null);
                  e.target.value = "";
                }}
              />
              {presentationUploading ? "Envoi..." : "Modifier le fichier"}
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
              Message standard WhatsApp
            </label>
            <textarea
              value={whatsappMessage}
              onChange={(e) => setWhatsappMessage(e.target.value)}
              rows={14}
              className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 leading-relaxed"
            />
          </div>

          <div className="flex items-center justify-between">
            {whatsappSaved && (
              <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="w-4 h-4" /> Message WhatsApp enregistré
              </span>
            )}
            <button
              type="button"
              onClick={handleSaveWhatsApp}
              disabled={isPending}
              className="ml-auto inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition disabled:opacity-60"
            >
              <Save className="w-4 h-4" /> Enregistrer le message WhatsApp
            </button>
          </div>
        </div>

        <div className="bg-neutral-900/70 border border-neutral-800 rounded-2xl p-6 space-y-4">
          <h3 className="font-bold text-neutral-100 text-base flex items-center gap-2">
            <Mail className="w-5 h-5 text-blue-400" />
            E-mail standard
          </h3>
          <p className="text-xs text-neutral-400">
            Cet objet et ce message sont utilisés pour l&apos;e-mail de présentation envoyé aux prospects. Les mêmes variables peuvent être utilisées.
          </p>

          <div>
            <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
              Objet de l&apos;e-mail
            </label>
            <input
              type="text"
              value={emailSubject}
              onChange={(e) => setEmailSubject(e.target.value)}
              className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
              Message standard e-mail
            </label>
            <textarea
              value={emailBody}
              onChange={(e) => setEmailBody(e.target.value)}
              rows={14}
              className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 leading-relaxed"
            />
          </div>

          <div className="flex items-center justify-between">
            {emailSaved && (
              <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="w-4 h-4" /> E-mail standard enregistré
              </span>
            )}
            <button
              type="button"
              onClick={handleSaveEmailTemplate}
              disabled={isPending}
              className="ml-auto inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition disabled:opacity-60"
            >
              <Save className="w-4 h-4" /> Enregistrer l&apos;e-mail standard
            </button>
          </div>
        </div>
        </div>
      )}

      {/* TAB 4: AUDIT LOGS */}
      {activeTab === "AUDIT" && (
        <div className="bg-neutral-900/70 border border-neutral-800 rounded-2xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-neutral-800 bg-neutral-950/40 text-neutral-400 text-xs uppercase font-semibold">
                  <th className="py-3 px-4">Date & Heure</th>
                  <th className="py-3 px-4">Utilisateur</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Module</th>
                  <th className="py-3 px-4">Détails de l'opération</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-800/60">
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-neutral-400">
                      Aucune opération journalisée.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((log) => (
                    <React.Fragment key={log.id}>
                    <tr className="hover:bg-neutral-800/30 transition">
                      <td className="py-3 px-4 font-mono text-xs text-neutral-400 whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString("fr-FR")}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold text-neutral-200">
                        {log.user?.name || "Système"}
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-mono font-bold bg-neutral-800 text-neutral-300">
                          {log.action}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-neutral-400">
                        {log.module}
                      </td>
                      <td className="py-3 px-4 text-xs text-neutral-200 max-w-md">
                        <div className="flex items-start justify-between gap-2">
                          <span>
                            {formatAuditSentence({
                              action: log.action,
                              module: log.module,
                              details: log.details,
                              userName: log.user?.name,
                            })}
                          </span>
                          {log.details && (
                            <button
                              type="button"
                              onClick={() => setExpandedAuditId(expandedAuditId === log.id ? null : log.id)}
                              className="shrink-0 text-[11px] font-semibold text-blue-400 hover:text-blue-300"
                            >
                              {expandedAuditId === log.id ? "Masquer" : "Détail"}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {expandedAuditId === log.id && log.details && (
                      <tr>
                        <td colSpan={5} className="px-4 pb-3">
                          <pre className="p-3 rounded-xl bg-neutral-950 text-[11px] font-mono text-neutral-300 overflow-x-auto border border-neutral-800">
                            {(() => {
                              try {
                                return JSON.stringify(JSON.parse(log.details), null, 2);
                              } catch {
                                return log.details;
                              }
                            })()}
                          </pre>
                        </td>
                      </tr>
                    )}
                    </React.Fragment>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: SYSTEM UPDATES & DEPLOYMENT */}
      {activeTab === "UPDATES" && <SystemUpdatesTab />}

      {/* TAB DIRECTION PRINCIPALE */}
      {activeTab === "DIRECTION" && (
        <div className="space-y-5">
          <div className="bg-neutral-900/80 border border-neutral-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h2 className="text-base font-bold text-neutral-100">Direction principale — accès, options & réunions</h2>
                <p className="text-xs text-neutral-400 mt-0.5">
                  Sélectionnez un collaborateur actif. Les pages cochées limitent son menu. Les accès rapides choisissent les options du bouton Action Rapide. Le rôle peut encore bloquer une page. Les personnes cochées sont celles qui peuvent être assignées à ses réunions.
                </p>
              </div>
              <Button onClick={handleSaveDirectionConfig} disabled={isPending || !directionProfileId} className="h-9 text-xs">
                <CheckCircle2 className="w-4 h-4 mr-1.5" />
                {isPending ? "Enregistrement..." : "Enregistrer"}
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-neutral-300">Profil / Collaborateur</label>
                <select
                  value={directionProfileId}
                  onChange={(e) => setDirectionProfileId(e.target.value)}
                  className="w-full h-9 px-3 text-sm bg-neutral-950 border border-neutral-800 rounded-xl text-neutral-200 cursor-pointer"
                >
                  {activeDirectionUsers.map((u) => (
                    <option key={u.id} value={u.id} className="bg-neutral-900">
                      {u.name} — {ROLES.find((r) => r.key === u.role)?.label || u.role}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center gap-2 text-sm text-neutral-200 cursor-pointer mt-6">
                <input
                  type="checkbox"
                  checked={directionForm.canAttend}
                  onChange={(e) => setDirectionForm({ ...directionForm, canAttend: e.target.checked })}
                  className="accent-indigo-500"
                />
                Ce profil peut assister aux réunions / rendez-vous
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-xs font-semibold text-neutral-300">Pages CRM autorisées</label>
                <div className="max-h-[28rem] overflow-y-auto space-y-3 p-3 rounded-xl bg-neutral-950/60 border border-neutral-800">
                  {Array.from(new Set(CRM_PAGE_OPTIONS.map((page) => page.group))).map((group) => (
                    <div key={group} className="space-y-1.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">{group}</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {CRM_PAGE_OPTIONS.filter((page) => page.group === group).map((p) => {
                          const checked = directionForm.pageKeys.includes(p.key);
                          return (
                            <label key={p.key} className="flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const next = e.target.checked
                                    ? Array.from(new Set([...directionForm.pageKeys, p.key]))
                                    : directionForm.pageKeys.filter((k) => k !== p.key);
                                  setDirectionForm({ ...directionForm, pageKeys: next });
                                }}
                                className="accent-indigo-500"
                              />
                              <span>{p.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2 md:col-span-2">
                <div className="flex items-center justify-between gap-3">
                  <label className="text-xs font-semibold text-neutral-300">Options et accès rapides</label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDirectionForm({ ...directionForm, quickActionKeys: QUICK_ACCESS_OPTIONS.map((option) => option.key) })}
                      className="text-[11px] font-semibold text-indigo-400 hover:text-indigo-300"
                    >
                      Tout cocher
                    </button>
                    <button
                      type="button"
                      onClick={() => setDirectionForm({ ...directionForm, quickActionKeys: [] })}
                      className="text-[11px] font-semibold text-neutral-400 hover:text-neutral-200"
                    >
                      Tout décocher
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-neutral-500">
                  Ces choix apparaissent dans le menu Action Rapide de ce collaborateur. Une option reste masquée si la page correspondante n&apos;est pas autorisée.
                </p>
                <div className="max-h-72 overflow-y-auto space-y-3 p-3 rounded-xl bg-neutral-950/60 border border-neutral-800">
                  {Array.from(new Set(QUICK_ACCESS_OPTIONS.map((option) => option.group))).map((group) => (
                    <div key={group} className="space-y-1.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">{group}</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {QUICK_ACCESS_OPTIONS.filter((option) => option.group === group).map((option) => {
                          const checked = directionForm.quickActionKeys.includes(option.key);
                          return (
                            <label key={option.key} className="flex items-start gap-2 text-xs text-neutral-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const next = e.target.checked
                                    ? Array.from(new Set([...directionForm.quickActionKeys, option.key]))
                                    : directionForm.quickActionKeys.filter((key) => key !== option.key);
                                  setDirectionForm({ ...directionForm, quickActionKeys: next });
                                }}
                                className="accent-indigo-500 mt-0.5"
                              />
                              <span>
                                <span className="block">{option.label}</span>
                                <span className="block text-[10px] text-neutral-500">{option.description}</span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-neutral-300">Personnes pouvant assister (réunions)</label>
                <div className="max-h-56 overflow-y-auto p-3 rounded-xl bg-neutral-950/60 border border-neutral-800 space-y-2">
                  {activeDirectionUsers.map((u) => {
                    const checked = directionForm.attendeeIds.includes(u.id);
                    return (
                      <label key={u.id} className="flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? Array.from(new Set([...directionForm.attendeeIds, u.id]))
                              : directionForm.attendeeIds.filter((id) => id !== u.id);
                            setDirectionForm({ ...directionForm, attendeeIds: next });
                          }}
                          className="accent-indigo-500"
                        />
                        <span>{u.name}</span>
                        <span className="text-[10px] text-neutral-500">({ROLES.find((r) => r.key === u.role)?.label || u.role})</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            {directionFeedback && (
              <p className={`text-xs ${directionFeedbackError ? "text-rose-400" : "text-emerald-600"}`}>{directionFeedback}</p>
            )}
          </div>
        </div>
      )}

      {/* TAB NOTIFICATIONS & EMAILS */}
      {activeTab === "NOTIFICATIONS" && (
        <div className="space-y-6">
          <div className="bg-neutral-900/70 border border-neutral-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-neutral-100 flex items-center gap-2">
                  <Mail className="w-5 h-5 text-indigo-400" />
                  Routage des notifications par e-mail (selon le r?le)
                </h3>
                <p className="text-xs text-neutral-400 mt-1 leading-relaxed">
                  Ajoutez des adresses e-mail qui recevront automatiquement les notifications selon le r?le et le type d'?v?nement (rendez-vous, pointages, statistiques, objectifs, nouveaux clients, etc.).
                </p>
              </div>
              <div className="px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs">
                <div className="font-semibold">Destinataires par d?faut actifs</div>
                <div className="mt-1 space-y-0.5">
                  {defaultRoutingEmails.map((em) => (<div key={em} className="font-mono text-[11px]">{em}</div>))}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              {(Object.keys(categoryLabels) as NotificationCategoryKey[]).map((cat) => (
                <div key={cat} className="rounded-xl border border-neutral-800 bg-neutral-950/50 p-3">
                  <p className="text-xs font-semibold text-neutral-200">{categoryLabels[cat]}</p>
                  <p className="text-[11px] text-neutral-500 mt-1">
                    {cat === "APPOINTMENT" && "Nouveaux RDV et rappels."}
                    {cat === "CLIENT" && "Cr?ation / conversion de clients."}
                    {cat === "TASK" && "T?ches assign?es et production."}
                    {cat === "ATTENDANCE" && "Pointages, retards, absences."}
                    {cat === "STATS" && "Rapports et statistiques."}
                    {cat === "MONTHLY_OBJECTIVES" && "Objectifs fix?s d?but de mois."}
                    {cat === "PAYMENT" && "Paiements et facturation."}
                    {cat === "FOLLOWUP" && "Relances clients/prospects."}
                    {cat === "CALL" && "Appels commerciaux."}
                    {cat === "SYSTEM" && "Alertes syst?me importantes."}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-[420px_1fr] gap-6">
            <div className="bg-neutral-900/70 border border-neutral-800 rounded-2xl p-5">
              <h4 className="text-sm font-bold text-neutral-100 mb-3">Ajouter un destinataire e-mail</h4>
              <form onSubmit={handleCreateRouting} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-neutral-400 mb-1.5">Nom / Libell? (optionnel)</label>
                  <input value={routingLabel} onChange={(e) => setRoutingLabel(e.target.value)} placeholder="Ex: Direction, Manager Commercial..." className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-400 mb-1.5">Adresse e-mail *</label>
                  <input type="email" value={routingEmail} onChange={(e) => setRoutingEmail(e.target.value)} placeholder="exemple@domaine.com" required className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-400 mb-1.5">R?le concern? (filtre)</label>
                  <select value={routingRole} onChange={(e) => applyRoleDefaultsToRouting(e.target.value)} className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500">
                    <option value="ALL">Tous les r?les (global)</option>
                    {ROLES.map((r) => (<option key={r.key} value={r.key}>{r.label}</option>))}
                  </select>
                  <p className="text-[11px] text-neutral-500 mt-1">Choisir un r?le pr?-remplit les types recommand?s (modifiable).</p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-400 mb-2">Types de notifications ? recevoir *</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(Object.keys(categoryLabels) as NotificationCategoryKey[]).map((cat) => (
                      <label key={cat} className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs cursor-pointer transition ${routingCategories.includes(cat) ? "bg-indigo-500/10 border-indigo-500/30 text-indigo-200" : "bg-neutral-950 border-neutral-800 text-neutral-300 hover:border-neutral-700"}`}>
                        <input type="checkbox" checked={routingCategories.includes(cat)} onChange={() => toggleRoutingCategory(cat)} className="rounded border-neutral-600 bg-neutral-900 text-indigo-500 focus:ring-indigo-500" />
                        <span>{categoryLabels[cat]}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-neutral-300">
                  <input type="checkbox" checked={routingIsActive} onChange={(e) => setRoutingIsActive(e.target.checked)} className="rounded border-neutral-600 bg-neutral-900 text-indigo-500 focus:ring-indigo-500" />
                  Routage actif
                </label>
                {routingFeedback && (<div className={`p-2.5 rounded-xl text-xs border ${routingFeedback.type === "success" ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300" : "bg-rose-500/10 border-rose-500/30 text-rose-300"}`}>{routingFeedback.message}</div>)}
                <button type="submit" disabled={routingSaving} className="w-full px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition disabled:opacity-50">{routingSaving ? "Enregistrement..." : "Ajouter le destinataire"}</button>
              </form>
            </div>

            <div className="bg-neutral-900/70 border border-neutral-800 rounded-2xl overflow-hidden">
              <div className="p-4 border-b border-neutral-800 flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-neutral-100">Destinataires configur?s</h4>
                  <p className="text-[11px] text-neutral-400 mt-0.5">Liste des e-mails qui re?oivent les notifications selon les r?gles choisies.</p>
                </div>
                <span className="text-xs px-2 py-1 rounded-lg bg-neutral-800 text-neutral-300 border border-neutral-700">{notificationRoutings.length}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-neutral-800 bg-neutral-950/40 text-neutral-400 text-xs uppercase font-semibold">
                      <th className="py-3 px-4">Destinataire</th>
                      <th className="py-3 px-4">R?le</th>
                      <th className="py-3 px-4">Types de notifications</th>
                      <th className="py-3 px-4 text-center">Statut</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-800/60">
                    {notificationRoutings.length === 0 ? (
                      <tr><td colSpan={5} className="py-10 px-4 text-center text-neutral-400"><div className="space-y-1"><p className="font-medium text-neutral-300">Aucun routage personnalis? pour le moment.</p><p className="text-xs text-neutral-500">Les deux e-mails par d?faut de la direction recevront d?j? les notifications principales.</p></div></td></tr>
                    ) : (
                      notificationRoutings.map((r) => (
                        <tr key={r.id} className="hover:bg-neutral-800/20 align-top">
                          <td className="py-3 px-4"><div className="font-semibold text-neutral-200">{r.label || "Sans libell?"}</div><div className="text-xs text-neutral-400 font-mono break-all">{r.email}</div></td>
                          <td className="py-3 px-4 text-xs text-neutral-300">{r.role ? (ROLES.find((x) => x.key === r.role)?.label || r.role) : <span className="text-indigo-300 font-medium">Tous les r?les</span>}</td>
                          <td className="py-3 px-4"><div className="flex flex-wrap gap-1.5">{(r.categories || []).map((c) => (<span key={c} className="px-2 py-0.5 rounded-md bg-neutral-800 border border-neutral-700 text-[11px] text-neutral-300">{categoryLabels[c as NotificationCategoryKey] || c}</span>))}</div></td>
                          <td className="py-3 px-4 text-center"><span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold border ${r.isActive ? "bg-emerald-950/60 text-emerald-400 border-emerald-800/40" : "bg-neutral-800 text-neutral-400 border-neutral-700"}`}>{r.isActive ? "Actif" : "Inactif"}</span></td>
                          <td className="py-3 px-4"><div className="flex items-center justify-end gap-2">
                            <button onClick={() => handleToggleRoutingActive(r)} disabled={routingSaving} className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-neutral-700 disabled:opacity-50">{r.isActive ? "D?sactiver" : "Activer"}</button>
                            <button onClick={() => handleDeleteRouting(r)} disabled={routingSaving} className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-rose-950/40 hover:bg-rose-900/50 text-rose-300 border border-rose-800/40 disabled:opacity-50">Supprimer</button>
                          </div></td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: DATABASE BACKUP */}
      {activeTab === "BACKUP" && <DatabaseBackupTab />}

      {/* MODAL: CREATE USER */}
      {showUserModal && (
        <div
          onClick={() => setShowUserModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cursor-default bg-neutral-900 border border-neutral-800 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl"
          >
            <div className="p-6 border-b border-neutral-800 flex items-center justify-between bg-neutral-950/50">
              <div className="flex items-center gap-2.5">
                <Users className="w-5 h-5 text-indigo-400" />
                <h3 className="text-lg font-bold text-neutral-100">
                  Créer un Compte Collaborateur
                </h3>
              </div>
              <button
                onClick={() => setShowUserModal(false)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                  Nom Complet *
                </label>
                <input
                  type="text"
                  required
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                  Adresse Email *
                </label>
                <input
                  type="email"
                  required
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                  Rôle RBAC *
                </label>
                <select
                  value={newUserRole}
                  onChange={(e) => setNewUserRole(e.target.value as Role)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500"
                >
                  {ROLES.map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                  Téléphone
                </label>
                <input
                  type="text"
                  placeholder="05 / 06 / 07..."
                  value={newUserPhone}
                  onChange={(e) => setNewUserPhone(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setShowUserModal(false)}
                  className="px-4 py-2 rounded-xl text-neutral-400 hover:text-white text-sm"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition shadow-lg shadow-indigo-600/20 disabled:opacity-50"
                >
                  {isPending ? "Création..." : "Créer le Compte"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CREATE COMMISSION RULE */}
      {showRuleModal && (
        <div
          onClick={() => setShowRuleModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cursor-default bg-neutral-900 border border-neutral-800 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl"
          >
            <div className="p-6 border-b border-neutral-800 flex items-center justify-between bg-neutral-950/50">
              <div className="flex items-center gap-2.5">
                <Percent className="w-5 h-5 text-indigo-400" />
                <h3 className="text-lg font-bold text-neutral-100">
                  Nouvelle Règle de Commission
                </h3>
              </div>
              <button
                onClick={() => setShowRuleModal(false)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateRule} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                  Libellé de la Règle *
                </label>
                <input
                  type="text"
                  placeholder="Ex: Nouveau Client Signé, Abonnement Récurrent..."
                  value={newRuleName}
                  onChange={(e) => setNewRuleName(e.target.value)}
                  required
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                    Type *
                  </label>
                  <select
                    value={newRuleType}
                    onChange={(e) =>
                      setNewRuleType(e.target.value as CommissionRuleType)
                    }
                    className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="NEW_CLIENT_PERCENTAGE">% Nouveau Client</option>
                    <option value="RECURRING_MONTHLY_PERCENTAGE">% Abonnement Mensuel</option>
                    <option value="SPONSOR_PERCENTAGE">% Sponsor Ads</option>
                    <option value="FIXED_AMOUNT">Montant Fixe</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                    Taux (%) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    step="0.5"
                    value={newRuleRate}
                    onChange={(e) => setNewRuleRate(Number(e.target.value))}
                    required
                    className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 font-mono text-center focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={newRuleDesc}
                  onChange={(e) => setNewRuleDesc(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setShowRuleModal(false)}
                  className="px-4 py-2 rounded-xl text-neutral-400 hover:text-white text-sm"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition shadow-lg shadow-indigo-600/20 disabled:opacity-50"
                >
                  {isPending ? "Création..." : "Ajouter Règle"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: AJOUTER / MODIFIER UN POINTAGE */}
      {showAttendanceModal && (
        <div
          onClick={() => setShowAttendanceModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cursor-default bg-neutral-900 border border-neutral-800 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl"
          >
            <div className="p-5 border-b border-neutral-800 flex items-center justify-between bg-neutral-950/50">
              <div className="flex items-center gap-2.5">
                <Clock className="w-5 h-5 text-indigo-400" />
                <h3 className="text-lg font-bold text-neutral-100">
                  {editingAttendance ? "Modifier le Pointage Collaborateur" : "Ajouter un Pointage Collaborateur"}
                </h3>
              </div>
              <button
                onClick={() => setShowAttendanceModal(false)}
                className="text-neutral-400 hover:text-white transition p-1 hover:bg-neutral-800 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAttendance} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                  Collaborateur *
                </label>
                <select
                  value={formEmployeeId}
                  onChange={(e) => setFormEmployeeId(e.target.value)}
                  required
                  disabled={editingAttendance !== null}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2.5 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500 disabled:opacity-60"
                >
                  <option value="">Sélectionner un collaborateur...</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.firstName} {emp.lastName} — {emp.position} ({DEPARTMENT_LABELS[emp.department]?.label || emp.department})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                    Date du Pointage *
                  </label>
                  <input
                    type="date"
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    required
                    className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                    Statut du Pointage *
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as AttendanceStatus)}
                    required
                    className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="PRESENT">Présent (Journée standard)</option>
                    <option value="LATE">En Retard</option>
                    <option value="ABSENT">Absent Non Justifié</option>
                    <option value="ON_LEAVE">En Congé / Permission</option>
                    <option value="HALF_DAY">Demi-Journée</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                    Heure d'Arrivée (Clock-In)
                  </label>
                  <input
                    type="time"
                    value={formClockIn}
                    onChange={(e) => setFormClockIn(e.target.value)}
                    className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                    Heure de Sortie (Clock-Out)
                  </label>
                  <input
                    type="time"
                    value={formClockOut}
                    onChange={(e) => setFormClockOut(e.target.value)}
                    className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                  Notes & Justification (Optionnel)
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Ex: Mission extérieure chez client, retard justifié, oubli de validation..."
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-sm text-neutral-200 focus:outline-none focus:border-indigo-500 placeholder:text-neutral-600"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setShowAttendanceModal(false)}
                  className="px-4 py-2 rounded-xl text-neutral-400 hover:text-white text-sm"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition shadow-lg shadow-indigo-600/20 disabled:opacity-50"
                >
                  {isPending ? "Enregistrement..." : editingAttendance ? "Mettre à jour" : "Valider le Pointage"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL GESTION DU MOT DE PASSE UTILISATEUR */}
      {passwordModalUser && (
        <div
          onClick={() => {
            setPasswordModalUser(null);
            setPasswordFeedback(null);
            setNewDirectPassword("");
          }}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cursor-default bg-neutral-900 border border-neutral-800 rounded-3xl max-w-md w-full p-6 space-y-5 shadow-2xl relative"
          >
            <button
              onClick={() => {
                setPasswordModalUser(null);
                setPasswordFeedback(null);
                setNewDirectPassword("");
              }}
              className="absolute top-5 right-5 text-neutral-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-400 flex items-center justify-center">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">Gérer le mot de passe</h3>
                <p className="text-xs text-neutral-400">
                  {passwordModalUser.name} ({passwordModalUser.email})
                </p>
              </div>
            </div>

            {passwordFeedback && (
              <div
                className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
                  passwordFeedback.type === "success"
                    ? "bg-emerald-500/10 border border-emerald-500/30 text-emerald-300"
                    : "bg-rose-500/10 border border-rose-500/30 text-rose-300"
                }`}
              >
                {passwordFeedback.type === "success" ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <span>{passwordFeedback.message}</span>
              </div>
            )}

            {/* Option 1: Définition directe */}
            <form onSubmit={handleAdminDirectSetPassword} className="space-y-3 bg-neutral-950/60 border border-neutral-800/80 p-4 rounded-2xl">
              <label className="block text-xs font-semibold text-neutral-200">
                1. Définir un nouveau mot de passe directement
              </label>
              <p className="text-[11px] text-neutral-400 leading-relaxed">
                Applique immédiatement le nouveau mot de passe sans nécessiter d'accès aux e-mails.
              </p>
              <div className="space-y-2">
                <input
                  type="password"
                  value={newDirectPassword}
                  onChange={(e) => setNewDirectPassword(e.target.value)}
                  placeholder="Nouveau mot de passe (min. 6 caract.)"
                  minLength={6}
                  required
                  className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-3.5 py-2 text-xs text-neutral-200 focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="submit"
                  disabled={passwordActionLoading || !newDirectPassword}
                  className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs transition disabled:opacity-50 cursor-pointer"
                >
                  {passwordActionLoading ? "Enregistrement..." : "Appliquer ce mot de passe"}
                </button>
              </div>
            </form>

            {/* Option 2: Envoi de lien par e-mail */}
            <div className="space-y-2 bg-neutral-950/60 border border-neutral-800/80 p-4 rounded-2xl">
              <label className="block text-xs font-semibold text-neutral-200">
                2. Envoyer un lien de réinitialisation sécurisé
              </label>
              <p className="text-[11px] text-neutral-400 leading-relaxed">
                Envoie un e-mail officiel à <b>{passwordModalUser.email}</b> contenant un lien à usage unique valable 1 heure.
              </p>
              <button
                type="button"
                onClick={handleAdminSendResetEmail}
                disabled={passwordActionLoading}
                className="w-full py-2 px-3 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 font-semibold text-xs border border-neutral-700 flex items-center justify-center gap-1.5 transition disabled:opacity-50 cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5 text-neutral-400" />
                <span>Envoyer l'e-mail de réinitialisation</span>
              </button>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => {
                  setPasswordModalUser(null);
                  setPasswordFeedback(null);
                  setNewDirectPassword("");
                }}
                className="px-4 py-2 rounded-xl text-neutral-400 hover:text-white text-xs font-medium cursor-pointer"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
