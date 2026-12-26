"use client";
import { usePacks } from "@/components/common/PacksProvider";

import React, { useState, useMemo, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  APPOINTMENT_TYPES,
  APPOINTMENT_STATUSES,
  OFFER_TYPES,
  OFFER_DETAILS,
  CALL_RESULTS,
  ROLES,
} from "@/lib/constants";
import {
  AppointmentType,
  AppointmentStatus,
  OfferType,
  CallResult,
} from "@prisma/client";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { formatDateTime, formatDate, toLocalDateString, formatCurrency, buildWhatsAppUrl } from "@/lib/utils";
import { trackCommunicationClick } from "@/lib/tracking";
import { WhatsAppIcon } from "@/components/common/WhatsAppIcon";
import { LocationLink } from "@/components/common/LocationLink";
import { RemarkHistory } from "@/components/common/RemarkHistory";
import { RemarksSidebar } from "@/components/common/RemarksSidebar";
import { getLatestRemarkText } from "@/lib/remarks";
import {
  createAppointmentAction,
  updateAppointmentStatus,
  updateAppointmentAction,
  updateAppointmentRemarksAction,
  rescheduleAppointmentAction,
  deleteAppointmentAction,
  sendAppointmentCalendarInviteAction,
} from "@/actions/appointments";
import { createTaskAction } from "@/actions/production";
import { CalendarTaskDetails } from "@/components/appointments/CalendarTaskDetails";
import { CreateCalendarTask } from "@/components/appointments/CreateCalendarTask";
import { CalendarCreateChoices, type CalendarCreateKind } from "@/components/appointments/CalendarCreateChoices";
import { CalendarCommercialContactDialog } from "@/components/appointments/CalendarCommercialContactDialog";
import type { CalendarCommercialContactItem } from "@/lib/commercialContactShared";
import { getCalendarCommercialContacts } from "@/actions/calendarCommercialContacts";
import { TaskAssigneePicker } from "@/components/production/TaskAssigneePicker";
import { convertProspectToClient, searchProspectPickerAction } from "@/actions/prospects";
import {
  CustomOfferConfigurator,
  CustomOfferCalculationResult,
  mergeRemarkWithSummary,
} from "@/components/clients/CustomOfferConfigurator";
import { buildGoogleCalendarUrl, downloadIcsFile } from "@/lib/googleCalendar";
import {
  Calendar as CalendarIcon,
  Calendar,
  Clock,
  MapPin,
  Plus,
  Building,
  Phone,
  PhoneCall,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  UserCheck,
  User,
  List,
  CalendarDays,
  Sparkles,
  Search,
  RefreshCw,
  Globe,
  Check,
  CreditCard,
  AlertTriangle,
  Users,
  Trash2,
  ExternalLink,
  Download,
  Pencil,
  PenLine,
  Camera,
  KeyRound,
} from "lucide-react";

const getCommercialBadgeStyle = (name?: string, id?: string) => {
  const palettes = [
    { bg: "bg-blue-500/15", text: "text-blue-300", border: "border-blue-500/30", dot: "bg-blue-400" },
    { bg: "bg-emerald-500/15", text: "text-emerald-300", border: "border-emerald-500/30", dot: "bg-emerald-400" },
    { bg: "bg-purple-500/15", text: "text-purple-300", border: "border-purple-500/30", dot: "bg-purple-400" },
    { bg: "bg-amber-500/15", text: "text-amber-300", border: "border-amber-500/30", dot: "bg-amber-400" },
    { bg: "bg-rose-500/15", text: "text-rose-300", border: "border-rose-500/30", dot: "bg-rose-400" },
    { bg: "bg-cyan-500/15", text: "text-cyan-300", border: "border-cyan-500/30", dot: "bg-cyan-400" },
    { bg: "bg-indigo-500/15", text: "text-indigo-300", border: "border-indigo-500/30", dot: "bg-indigo-400" },
  ];
  if (!name && !id) return palettes[0];
  const str = name || id || "";
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % palettes.length;
  return palettes[index];
};

interface CalendarTaskItem {
  id: string;
  title: string;
  domain?: string;
  status: string;
  dueDate: string | null;
  createdAt: string;
  clientId: string | null;
  clientName: string | null;
}

function calendarTaskDate(task: CalendarTaskItem) {
  return toLocalDateString(task.dueDate || task.createdAt);
}

interface AppointmentItem {
  id: string;
  title: string;
  type: AppointmentType;
  status: AppointmentStatus;
  startTime: Date;
  endTime: Date;
  durationMin: number;
  location: string | null;
  notes: string | null;
  user: { id: string; name: string };
  prospect: {
    id: string;
    companyName: string;
    phone: string;
    sector: string;
    status: string;
    address?: string | null;
    email?: string | null;
    notes?: string | null;
    response?: string | null;
    callStatus?: string | null;
  } | null;
  client: { id: string; companyName: string; phone: string } | null;
}

interface Props {
  initialAppointments: AppointmentItem[];
  postAppointmentFollowUpsCount?: number;
  prospectsList: {
    id: string;
    companyName: string;
    phone?: string;
    sector?: string;
    status?: string;
  }[];
  prospectsTotal?: number;
  clientsList: { id: string; companyName: string; phone?: string }[];
  salesUsers?: { id: string; name: string; role?: string }[];
  currentUserId?: string;
  canCreateMeeting?: boolean;
  canManageCalendarTasks?: boolean;
  isAdmin?: boolean;
  isCommercial?: boolean;
  calendarTasks?: CalendarTaskItem[];
  calendarTaskDomains?: ("TECH" | "COMMERCIAL")[];
  canManageCommercialContacts?: boolean;
  initialCommercialContacts?: CalendarCommercialContactItem[];
}

const MONTH_NAMES = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
];

const WEEK_DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

const MANUAL_APPOINTMENT_PRESETS = [
  {
    type: "SIGNATURE" as AppointmentType,
    label: "Passage signature",
    icon: PenLine,
    notes: "Passage pour signature des documents contractuels.",
  },
  {
    type: "PHOTOGRAPHER" as AppointmentType,
    label: "Passage photographe",
    icon: Camera,
    notes: "Séance photo / shooting sur site.",
  },
  {
    type: "SOCIAL_ACCESS" as AppointmentType,
    label: "Ajout accès FB & Insta",
    icon: KeyRound,
    notes: "Ajout / configuration des accès Facebook et Instagram.",
  },
];

export function AppointmentsClient({
  initialAppointments,
  postAppointmentFollowUpsCount = 0,
  prospectsList,
  prospectsTotal,
  clientsList,
  salesUsers = [],
  currentUserId,
  canCreateMeeting = true,
  canManageCalendarTasks = false,
  isAdmin = false,
  isCommercial = false,
  calendarTasks = [],
  calendarTaskDomains = [],
  canManageCommercialContacts = false,
  initialCommercialContacts = [],
}: Props) {
  usePacks();
  const [commercialDialog, setCommercialDialog] = useState<{
    date: string;
    contact?: CalendarCommercialContactItem;
  } | null>(null);
  const [storedCommercialContacts, setStoredCommercialContacts] = useState(initialCommercialContacts);
  useEffect(() => {
    setStoredCommercialContacts(initialCommercialContacts);
  }, [initialCommercialContacts]);
  const showCalendarTasks = calendarTaskDomains.length > 0 || canManageCalendarTasks || isAdmin;
  const [newCalendarTaskDate, setNewCalendarTaskDate] = useState<string | null>(null);
  const appointmentTaskDomain = calendarTaskDomains.includes(isCommercial ? "COMMERCIAL" : "TECH")
    ? (isCommercial ? "COMMERCIAL" : "TECH")
    : calendarTaskDomains[0];
  const [tasks, setTasks] = useState<CalendarTaskItem[]>(calendarTasks);
  const [selectedTask, setSelectedTask] = useState<CalendarTaskItem | null>(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskAssigneeIds, setTaskAssigneeIds] = useState<string[]>([]);
  const [taskClientId, setTaskClientId] = useState("");
  const [taskFeedback, setTaskFeedback] = useState<string | null>(null);
  const [taskSaving, setTaskSaving] = useState(false);

  useEffect(() => {
    setTasks(calendarTasks);
  }, [calendarTasks]);
  const router = useRouter();
  const [appointments, setAppointments] = useState<AppointmentItem[]>(initialAppointments);
  const [viewMode, setViewMode] = useState<"calendar" | "list">("calendar");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("crm_appointments_view_mode");
      if (saved === "calendar" || saved === "list") {
        setViewMode(saved);
      } else if (typeof window !== "undefined" && window.innerWidth < 768) {
        setViewMode("list");
      }
    } catch {}
  }, []);

  const handleSetViewMode = (mode: "calendar" | "list") => {
    setViewMode(mode);
    try {
      localStorage.setItem("crm_appointments_view_mode", mode);
    } catch {}
  };

  // Commercial Filter: "ALL" for all commercials, or specific user ID
  const [selectedCommercialId, setSelectedCommercialId] = useState<string>("ALL");

  // Current Calendar Month & Year
  const [currentDate, setCurrentDate] = useState(() => new Date());

  // Modals state
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [remarksOpen, setRemarksOpen] = useState(false);

  useEffect(() => {
    if (!(remarksOpen && detailModalOpen)) return;
    document.body.dataset.appointmentRemarks = "true";
    return () => {
      delete document.body.dataset.appointmentRemarks;
    };
  }, [remarksOpen, detailModalOpen]);
  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [selectedAppointment, setSelectedAppointment] = useState<AppointmentItem | null>(null);

  // Modal pour afficher tous les rendez-vous d'une journée spécifique (au clic sur le calendrier)
  const [dayDetailsModalOpen, setDayDetailsModalOpen] = useState(false);
  const [selectedDayDateStr, setSelectedDayDateStr] = useState<string | null>(null);

  const handleOpenDayDetails = (dateStr: string) => {
    setSelectedDayDateStr(dateStr);
    setDayDetailsModalOpen(true);
  };
  // Reschedule inline state in detail modal
  const [isRescheduling, setIsRescheduling] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduleStartTime, setRescheduleStartTime] = useState("14:00");
  const [rescheduleEndTime, setRescheduleEndTime] = useState("15:00");

  // Remark / Cancellation reason in detail modal
  const [statusRemark, setStatusRemark] = useState("");

  // Edit general appointment info state
  const [isEditingInfo, setIsEditingInfo] = useState(false);
  const [editForm, setEditForm] = useState({
    title: "",
    type: "COMMERCIAL_VISIT" as AppointmentType,
    assignedUserId: "",
    date: "",
    startTime: "14:00",
    endTime: "15:00",
    durationMin: 60,
    location: "",
    notes: "",
    status: "SCHEDULED" as AppointmentStatus,
  });

  const [isLoading, setIsLoading] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // New Appointment Form State
  const [form, setForm] = useState({
    title: "",
    type: "COMMERCIAL_VISIT" as AppointmentType,
    targetType: "prospect" as "prospect" | "client",
    targetId: prospectsList[0]?.id || "",
    assignedUserId: currentUserId || salesUsers[0]?.id || "",
    date: toLocalDateString(new Date()),
    startTime: "14:00",
    endTime: "15:00",
    location: "",
    notes: "",
  });

  const applyManualAppointmentPreset = (preset: (typeof MANUAL_APPOINTMENT_PRESETS)[number]) => {
    setForm((prev) => ({
      ...prev,
      type: preset.type,
      title: prev.title.trim() ? prev.title : preset.label,
      notes: prev.notes.trim() ? prev.notes : preset.notes,
    }));
  };


  // Search state for prospect/client selection in New Appointment modal
  const [targetSearchQuery, setTargetSearchQuery] = useState("");
  const [prospectOptions, setProspectOptions] = useState(prospectsList);
  const [availableProspectCount, setAvailableProspectCount] = useState(prospectsTotal ?? prospectsList.length);
  const [isTargetDropdownOpen, setIsTargetDropdownOpen] = useState(false);
  const targetDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        targetDropdownRef.current &&
        !targetDropdownRef.current.contains(event.target as Node)
      ) {
        setIsTargetDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (form.targetType !== "prospect") return;
    const handle = window.setTimeout(() => {
      void searchProspectPickerAction(targetSearchQuery, 60).then((result) => {
        setProspectOptions(result.items);
        setAvailableProspectCount(result.total);
      });
    }, 200);
    return () => window.clearTimeout(handle);
  }, [form.targetType, targetSearchQuery]);

  const selectedTarget = useMemo(() => {
    if (form.targetType === "prospect") {
      return prospectOptions.find((p) => p.id === form.targetId) || prospectsList.find((p) => p.id === form.targetId);
    }
    return clientsList.find((c) => c.id === form.targetId);
  }, [form.targetType, form.targetId, prospectOptions, prospectsList, clientsList]);

  const filteredTargets = useMemo(() => {
    if (form.targetType === "prospect") {
      return prospectOptions.slice(0, 60);
    }
    if (!targetSearchQuery.trim()) {
      return clientsList.slice(0, 60);
    }
    const q = targetSearchQuery.toLowerCase().trim();
    return clientsList.filter((item) => {
      const name = (item.companyName || "").toLowerCase();
      const phone = (item.phone || "").toLowerCase();
      return name.includes(q) || phone.includes(q);
    }).slice(0, 60);
  }, [form.targetType, prospectOptions, clientsList, targetSearchQuery]);

  // Helper to calculate end date from start date and duration
  const calculateEndDate = (startDate: string, months: number) => {
    if (!startDate) return "";
    const d = new Date(startDate);
    d.setMonth(d.getMonth() + months);
    return toLocalDateString(d);
  };

  // Conversion Form State (Only in Rendez-vous section!)
  const [baseRemark, setBaseRemark] = useState("");
  const [customQuoteSummary, setCustomQuoteSummary] = useState("");

  const [convertForm, setConvertForm] = useState({
    offerType: "STARTER" as OfferType,
    hasWebsite: OFFER_DETAILS.STARTER.hasWebsiteIncluded,
    durationMonths: 6,
    monthlyFee: OFFER_DETAILS.STARTER.monthlyPrice,
    contractValue: OFFER_DETAILS.STARTER.monthlyPrice * 6,
    contractStart: toLocalDateString(new Date()),
    contractEnd: calculateEndDate(toLocalDateString(new Date()), 6),
    notes: "Conversion suite à rendez-vous commercial",
  });

  const openConvertModal = (appt: AppointmentItem) => {
    setSelectedAppointment(appt);

    // Synchronisation automatique avec la remarque existante du prospect et du RDV
    const remarksParts: string[] = [];
    const prospectRemark = getLatestRemarkText(appt.prospect?.notes).trim();
    const appointmentRemark = getLatestRemarkText(appt.notes).trim();
    if (prospectRemark) {
      remarksParts.push(`[Remarque Prospection] : ${prospectRemark}`);
    }
    if (appointmentRemark && appointmentRemark !== prospectRemark) {
      remarksParts.push(`[Remarque RDV] : ${appointmentRemark}`);
    }
    const initialRemark =
      remarksParts.length > 0
        ? remarksParts.join("\n\n")
        : `Accord validé lors du rendez-vous "${appt.title}"`;

    setBaseRemark(initialRemark);
    setCustomQuoteSummary("");

    setConvertForm({
      offerType: "STARTER",
      hasWebsite: OFFER_DETAILS.STARTER.hasWebsiteIncluded,
      monthlyFee: OFFER_DETAILS.STARTER.monthlyPrice,
      durationMonths: 6,
      contractValue: OFFER_DETAILS.STARTER.monthlyPrice * 6,
      contractStart: toLocalDateString(new Date()),
      contractEnd: calculateEndDate(toLocalDateString(new Date()), 6),
      notes: initialRemark,
    });
    setConvertModalOpen(true);
  };

  const handleCustomCalculationChange = (result: CustomOfferCalculationResult) => {
    setCustomQuoteSummary(result.summaryText);
    setConvertForm((prev) => {
      const combinedNotes = mergeRemarkWithSummary(baseRemark || prev.notes, result.summaryText);
      const fee = result.monthlyRecurring > 0 ? result.monthlyRecurring : result.recommendedMonthlyFee;

      return {
        ...prev,
        monthlyFee: fee,
        contractValue: result.totalContractValue,
        hasWebsite: result.hasWebsite,
        notes: combinedNotes,
      };
    });
  };

  const handleConvertOfferSelect = (newOffer: OfferType) => {
    let fee = OFFER_DETAILS.STARTER.monthlyPrice;
    let websiteOpt = false;
    if (newOffer !== "CUSTOM") {
      fee = OFFER_DETAILS[newOffer].monthlyPrice;
      websiteOpt = OFFER_DETAILS[newOffer].hasWebsiteIncluded;
    } else {
      fee = convertForm.monthlyFee || OFFER_DETAILS.CUSTOM.monthlyPrice || 0;
      websiteOpt = OFFER_DETAILS.CUSTOM.hasWebsiteIncluded;
    }

    setConvertForm((prev) => ({
      ...prev,
      offerType: newOffer,
      hasWebsite: websiteOpt,
      monthlyFee: fee,
      contractValue: fee * prev.durationMonths,
      notes: newOffer === "CUSTOM" && customQuoteSummary
        ? mergeRemarkWithSummary(baseRemark || prev.notes, customQuoteSummary)
        : baseRemark || prev.notes,
    }));
  };

  const handleConvertWebsiteToggle = (checked: boolean) => {
    setConvertForm((prev) => {
      const selectedPack = OFFER_DETAILS[prev.offerType as keyof typeof OFFER_DETAILS];
      const baseFee = prev.offerType !== "CUSTOM" && selectedPack ? selectedPack.monthlyPrice : prev.monthlyFee;

      const finalFee =
        selectedPack?.canAddWebsiteOption
          ? checked
            ? baseFee + selectedPack.websiteOptionPrice
            : baseFee
          : prev.monthlyFee;

      return {
        ...prev,
        hasWebsite: checked,
        monthlyFee: finalFee,
        contractValue: finalFee * prev.durationMonths,
      };
    });
  };

  const handleConvertDurationChange = (months: number) => {
    setConvertForm((prev) => ({
      ...prev,
      durationMonths: months,
      contractValue: prev.monthlyFee * months,
      contractEnd: calculateEndDate(prev.contractStart, months),
    }));
  };

  const handleConvertMonthlyFeeChange = (fee: number) => {
    setConvertForm((prev) => ({
      ...prev,
      monthlyFee: fee,
      contractValue: fee * prev.durationMonths,
    }));
  };

  // Navigation handlers
  const handlePrevMonth = () => {
    setCurrentDate((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  const handleToday = () => {
    setCurrentDate(new Date());
  };

  // Open modal prefilled with specific date
  const openNewForDate = (dateStr: string) => {
    if (!canCreateMeeting) return;
    setForm((prev) => ({
      ...prev,
      date: dateStr,
      title: "",
    }));
    setNewModalOpen(true);
  };

  // Open Appointment detail modal with prefilled data
  const openAppointmentDetail = (appt: AppointmentItem) => {
    setSelectedAppointment(appt);
    setTaskTitle("");
    setTaskFeedback(null);
    setTaskClientId(appt.client?.id || "");
    setIsRescheduling(false);
    setIsEditingInfo(false);
    setStatusRemark("");
    const d = new Date(appt.startTime);
    setRescheduleDate(toLocalDateString(d));
    const h = String(d.getHours()).padStart(2, "0");
    const m = String(d.getMinutes()).padStart(2, "0");
    setRescheduleStartTime(`${h}:${m}`);
    const endD = new Date(appt.endTime);
    const endH = String(endD.getHours()).padStart(2, "0");
    const endM = String(endD.getMinutes()).padStart(2, "0");
    setRescheduleEndTime(`${endH}:${endM}`);
    setDetailModalOpen(true);
    setRemarksOpen(true);
  };

  // Start editing general appointment information
  const handleStartEdit = () => {
    if (!selectedAppointment) return;
    const start = new Date(selectedAppointment.startTime);
    const end = new Date(selectedAppointment.endTime);
    const dateStr = toLocalDateString(start);
    const startHours = String(start.getHours()).padStart(2, "0");
    const startMinutes = String(start.getMinutes()).padStart(2, "0");
    const endHours = String(end.getHours()).padStart(2, "0");
    const endMinutes = String(end.getMinutes()).padStart(2, "0");

    setEditForm({
      title: selectedAppointment.title || "",
      type: selectedAppointment.type || "COMMERCIAL_VISIT",
      assignedUserId: selectedAppointment.user?.id || "",
      date: dateStr,
      startTime: `${startHours}:${startMinutes}`,
      endTime: `${endHours}:${endMinutes}`,
      durationMin: selectedAppointment.durationMin || 60,
      location: selectedAppointment.location || "",
      notes: selectedAppointment.notes || "",
      status: selectedAppointment.status,
    });
    setIsEditingInfo(true);
    setIsRescheduling(false);
  };

  // Save edited general appointment information
  const handleSaveEdit = async () => {
    if (!selectedAppointment) return;
    setIsLoading(true);
    try {
      const startDateTime = new Date(`${editForm.date}T${editForm.startTime}:00`);
      const endDateTime = editForm.endTime
        ? new Date(`${editForm.date}T${editForm.endTime}:00`)
        : new Date(startDateTime.getTime() + (editForm.durationMin || 60) * 60 * 1000);

      const res = await updateAppointmentAction({
        id: selectedAppointment.id,
        title: editForm.title || selectedAppointment.title,
        type: editForm.type,
        startTime: startDateTime.toISOString(),
        endTime: endDateTime.toISOString(),
        durationMin: Number(editForm.durationMin) || 60,
        location: editForm.location,
        notes: editForm.notes,
        assignedUserId: editForm.assignedUserId,
        status: editForm.status,
      });

      if (res.success && res.appointment) {
        const updated = res.appointment as any;
        setSelectedAppointment(updated);
        setAppointments((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
        setIsEditingInfo(false);
        setFeedbackMessage({
          type: "success",
          text: "Les informations du rendez-vous ont été mises à jour avec succès !",
        });
        router.refresh();
      } else {
        setFeedbackMessage({
          type: "error",
          text: res.error || "Erreur lors de la modification du rendez-vous.",
        });
      }
    } catch (err: any) {
      setFeedbackMessage({
        type: "error",
        text: err?.message || "Erreur lors de l'enregistrement des modifications.",
      });
    } finally {
      setIsLoading(false);
    }
  };

  // Handle Reschedule submit
  const handleRescheduleSubmit = async () => {
    if (!selectedAppointment) return;
    setIsLoading(true);
    try {
      const res = await rescheduleAppointmentAction({
        id: selectedAppointment.id,
        date: rescheduleDate,
        startTime: rescheduleStartTime,
        endTime: rescheduleEndTime,
        notes: statusRemark.trim() !== "" ? statusRemark.trim() : undefined,
      });
      if (res.success && res.appointment) {
        setAppointments((prev) =>
          prev.map((a) => (a.id === selectedAppointment.id ? (res.appointment as any) : a))
        );
        setSelectedAppointment(res.appointment as any);
        setIsRescheduling(false);
        setStatusRemark("");
        setFeedbackMessage({
          type: "success",
          text: `Rendez-vous reporté avec succès au ${formatDate(res.appointment.startTime)} !`,
        });
      }
    } catch (err: any) {
      setFeedbackMessage({
        type: "error",
        text: err?.message || "Erreur lors du report du rendez-vous",
      });
    } finally {
      setIsLoading(false);
    }
  };

  // Create Appointment
  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    const startDateTime = `${form.date}T${form.startTime}:00`;
    const endDateTime = `${form.date}T${form.endTime}:00`;

    const res = await createAppointmentAction({
      title: form.title,
      type: form.type,
      startTime: startDateTime,
      endTime: endDateTime,
      location: form.location,
      notes: form.notes,
      prospectId: form.targetType === "prospect" ? form.targetId : undefined,
      clientId: form.targetType === "client" ? form.targetId : undefined,
      assignedUserId: form.assignedUserId,
    });

    setIsLoading(false);
    setNewModalOpen(false);

    if (res.success && res.appointment) {
      setAppointments((prev) => [...prev, res.appointment as any]);
      setFeedbackMessage({
        type: (res as any).calendarInvitesSent ? "success" : "error",
        text: (res as any).calendarInvitesSent
          ? `Rendez-vous "${form.title}" planifié. L'invitation Google Agenda a été envoyée.`
          : `Rendez-vous "${form.title}" planifié, mais l'invitation Google Agenda n'a pas pu être envoyée.`,
      });
      router.refresh();
    }
  };

  // Update Status with remark & automatic follow-up creation
  const handleStatusChange = async (
    id: string,
    newStatus: AppointmentStatus,
    customRemark?: string
  ) => {
    setIsLoading(true);
    try {
      const remarkToSave = customRemark !== undefined ? customRemark : statusRemark;
      const res = await updateAppointmentStatus(id, newStatus, remarkToSave);
      const updated = res?.success && res.appointment ? (res.appointment as any) : null;
      setAppointments((prev) =>
        prev.map((a) =>
          a.id === id
            ? { ...a, ...(updated || { status: newStatus }), notes: updated?.notes ?? a.notes }
            : a
        )
      );
      if (selectedAppointment && selectedAppointment.id === id) {
        setSelectedAppointment((prev) => (prev ? { ...prev, ...(updated || { status: newStatus }) } : null));
      }
      setStatusRemark("");

      const isCompleted = newStatus === AppointmentStatus.COMPLETED;
      const isCancelled = newStatus === AppointmentStatus.CANCELLED;

      setFeedbackMessage({
        type: "success",
        text: isCompleted
          ? `Rendez-vous marqué "Effectué" ! Les relances automatiques (+1 semaine, +1 mois, +3 mois) ont été programmées dans la section Relances.`
          : isCancelled
          ? `Rendez-vous Annulé (Motif enregistré). Les relances automatiques (+1j, +2j, +3j) ont été programmées dans la section Relances.`
          : `Statut du rendez-vous mis à jour : ${APPOINTMENT_STATUSES[newStatus]?.label}`,
      });
      router.refresh();
    } catch (err: any) {
      setFeedbackMessage({
        type: "error",
        text: err?.message || "Erreur lors de la mise à jour du statut",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteAppointment = async (id: string, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
    }
    const confirmed = window.confirm("Voulez-vous vraiment supprimer définitivement ce rendez-vous ?");
    if (!confirmed) return;

    setIsLoading(true);
    try {
      const res = await deleteAppointmentAction(id);
      if (res && "error" in res && res.error) {
        setFeedbackMessage({
          type: "error",
          text: res.error,
        });
        return;
      }
      setAppointments((prev) => prev.filter((a) => a.id !== id));
      if (selectedAppointment && selectedAppointment.id === id) {
        setDetailModalOpen(false);
        setSelectedAppointment(null);
      }
      setFeedbackMessage({
        type: "success",
        text: "Rendez-vous supprimé avec succès.",
      });
      router.refresh();
    } catch (err: any) {
      setFeedbackMessage({
        type: "error",
        text: err?.message || "Erreur lors de la suppression du rendez-vous",
      });
    } finally {
      setIsLoading(false);
    }
  };

  // Convert Prospect to Client (Directly from Rendez-vous!)
  const handleConvertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAppointment?.prospect) return;
    setIsLoading(true);

    const res = await convertProspectToClient({
      prospectId: selectedAppointment.prospect.id,
      offerType: convertForm.offerType,
      hasWebsite: convertForm.hasWebsite,
      contractValue: Number(convertForm.contractValue),
      monthlyFee: Number(convertForm.monthlyFee),
      contractStart: convertForm.contractStart,
      contractEnd: convertForm.contractEnd,
      notes: convertForm.notes,
    });

    setIsLoading(false);
    if (res.error) {
      setFeedbackMessage({ type: "error", text: res.error });
      return;
    }

    // Mark appointment completed
    await updateAppointmentStatus(selectedAppointment.id, AppointmentStatus.COMPLETED);

    setConvertModalOpen(false);
    setDetailModalOpen(false);
    setFeedbackMessage({
      type: "success",
      text: `Félicitations ! Le prospect "${selectedAppointment.prospect.companyName}" a été officiellement converti en client avec succès !`,
    });
    window.location.reload();
  };

  const filteredAppointments = useMemo(() => {
    const isCallRelance = (a: AppointmentItem) => {
      const title = (a.title || "").toLowerCase();
      return title.startsWith("relance rdv") || (a.type === "PHONE" && title.includes("relance"));
    };
    return appointments.filter((a) => {
      if (isCallRelance(a)) return false;
      if (!selectedCommercialId || selectedCommercialId === "ALL") return true;
      return a.user?.id === selectedCommercialId;
    });
  }, [appointments, selectedCommercialId]);

  // Today's Appointments Computation
  const todayStr = toLocalDateString(new Date());

  const todayFormatted = useMemo(() => {
    try {
      return new Intl.DateTimeFormat("fr-FR", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(new Date());
    } catch {
      return "Aujourd'hui";
    }
  }, []);

  const todayAppointments = useMemo(() => {
    return filteredAppointments
      .filter((a) => toLocalDateString(a.startTime) === todayStr)
      .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
  }, [filteredAppointments, todayStr]);

  // Calendar Grid Computations
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const calendarDays = useMemo(() => {
    const firstDayOfMonth = new Date(year, month, 1);
    const lastDayOfMonth = new Date(year, month + 1, 0);

    // Monday-based index: 0 = Mon, 6 = Sun
    let startDayOfWeek = firstDayOfMonth.getDay() - 1;
    if (startDayOfWeek === -1) startDayOfWeek = 6;

    const days: {
      date: Date;
      dateStr: string;
      isCurrentMonth: boolean;
      isToday: boolean;
      appointments: AppointmentItem[];
      tasks: CalendarTaskItem[];
    }[] = [];

    // Previous month padding days
    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = startDayOfWeek - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, prevMonthLastDay - i);
      const dateStr = toLocalDateString(d);
      days.push({
        date: d,
        dateStr,
        isCurrentMonth: false,
        isToday: dateStr === todayStr,
        appointments: filteredAppointments.filter(
          (a) => toLocalDateString(a.startTime) === dateStr
        ),
        tasks: tasks.filter((task) => calendarTaskDate(task) === dateStr),
      });
    }

    // Current month days
    for (let dayNum = 1; dayNum <= lastDayOfMonth.getDate(); dayNum++) {
      const d = new Date(year, month, dayNum);
      const dateStr = toLocalDateString(d);
      days.push({
        date: d,
        dateStr,
        isCurrentMonth: true,
        isToday: dateStr === todayStr,
        appointments: filteredAppointments.filter(
          (a) => toLocalDateString(a.startTime) === dateStr
        ),
        tasks: tasks.filter((task) => calendarTaskDate(task) === dateStr),
      });
    }

    // Next month padding days to complete grid (multiples of 7)
    const remainingDays = (7 - (days.length % 7)) % 7;
    for (let i = 1; i <= remainingDays; i++) {
      const d = new Date(year, month + 1, i);
      const dateStr = toLocalDateString(d);
      days.push({
        date: d,
        dateStr,
        isCurrentMonth: false,
        isToday: dateStr === todayStr,
        appointments: filteredAppointments.filter(
          (a) => toLocalDateString(a.startTime) === dateStr
        ),
        tasks: tasks.filter((task) => calendarTaskDate(task) === dateStr),
      });
    }

    return days;
  }, [year, month, filteredAppointments, tasks]);

  const monthAppointmentsCount = useMemo(() => {
    return filteredAppointments.filter((a) => {
      const d = new Date(a.startTime);
      return d.getFullYear() === year && d.getMonth() === month;
    }).length;
  }, [filteredAppointments, year, month]);

  // Formattage et récupération des rendez-vous pour la journée sélectionnée dans le calendrier
  const selectedDayFormatted = useMemo(() => {
    if (!selectedDayDateStr) return "";
    try {
      const [y, m, d] = selectedDayDateStr.split("-").map(Number);
      const dateObj = new Date(y, m - 1, d);
      const formatted = dateObj.toLocaleDateString("fr-FR", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      });
      return formatted.charAt(0).toUpperCase() + formatted.slice(1);
    } catch {
      return selectedDayDateStr;
    }
  }, [selectedDayDateStr]);

  const selectedDayAppointments = useMemo(() => {
    if (!selectedDayDateStr) return [];
    return filteredAppointments
      .filter((a) => toLocalDateString(a.startTime) === selectedDayDateStr)
      .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
  }, [filteredAppointments, selectedDayDateStr]);

  const selectedDayTasks = useMemo(() => {
    if (!selectedDayDateStr) return [];
    return tasks.filter((task) => calendarTaskDate(task) === selectedDayDateStr);
  }, [tasks, selectedDayDateStr]);

  const handleCreateTaskFromAppointment = async () => {
    if (!selectedAppointment || !showCalendarTasks) return;
    if (!taskTitle.trim()) {
      setTaskFeedback("Indiquez le titre de la tâche.");
      return;
    }
    const clientId = selectedAppointment.client?.id || taskClientId;
    if (!clientId) {
      setTaskFeedback("Choisissez le client auquel rattacher la tâche.");
      return;
    }
    setTaskSaving(true);
    setTaskFeedback(null);
    try {
      const due = toLocalDateString(selectedAppointment.startTime);
      const result = await createTaskAction({
        clientId,
        title: taskTitle.trim(),
        dueDate: due,
        assigneeIds: taskAssigneeIds,
        description: `Tâche ajoutée depuis le rendez-vous « ${selectedAppointment.title} ».`,
        domain: appointmentTaskDomain || (isCommercial ? "COMMERCIAL" : "TECH"),
      });
      if (result.success && result.task) {
        const created = result.task;
        setTasks((prev) => [
          {
            id: created.id,
            title: created.title,
            domain: created.domain,
            status: created.status,
            dueDate: created.dueDate ? new Date(created.dueDate).toISOString() : null,
            createdAt: new Date(created.createdAt).toISOString(),
            clientId: created.project?.client?.id || clientId,
            clientName: created.project?.client?.companyName || selectedAppointment.client?.companyName || null,
          },
          ...prev,
        ]);
        setTaskTitle("");
        setTaskAssigneeIds([]);
        setTaskFeedback("Tâche ajoutée au calendrier.");
        router.refresh();
      }
    } catch (error: any) {
      setTaskFeedback(error?.message || "Impossible d'ajouter la tâche.");
    } finally {
      setTaskSaving(false);
    }
  };

  const commercialContacts = canManageCommercialContacts
    ? storedCommercialContacts.filter(
        (contact) => selectedCommercialId === "ALL" || contact.assignedToId === selectedCommercialId
      )
    : [];
  const contactsForDay = (dateStr: string) =>
    commercialContacts.filter((contact) => toLocalDateString(contact.scheduledAt) === dateStr);
  const contactTime = (iso: string) =>
    new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Algiers" });

  const renderCreateChoices = (dateStr: string, active?: CalendarCreateKind) => (
    <CalendarCreateChoices
      active={active}
      canTask={calendarTaskDomains.length > 0}
      canAppointment={canCreateMeeting}
      canContact={canManageCommercialContacts}
      onSelect={(kind) => {
        if (kind === active) return;
        setDayDetailsModalOpen(false);
        setNewCalendarTaskDate(null);
        setNewModalOpen(false);
        setCommercialDialog(null);
        if (kind === "task") {
          setNewCalendarTaskDate(dateStr);
        } else if (kind === "appointment") {
          openNewForDate(dateStr);
        } else {
          setCommercialDialog({ date: dateStr });
        }
      }}
    />
  );

  const renderContactCard = (contact: CalendarCommercialContactItem, showDate = false) => (
    <button
      key={contact.id}
      type="button"
      onClick={() => setCommercialDialog({ date: toLocalDateString(contact.scheduledAt), contact })}
      className="w-full text-left px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-100 cursor-pointer"
    >
      <span className="block font-semibold">
        {contact.name} · {contact.channel}
      </span>
      <span className="block mt-0.5 opacity-80">
        {showDate ? `${formatDate(toLocalDateString(contact.scheduledAt))} · ` : ""}
        {contactTime(contact.scheduledAt)} · {contact.assignedToName}
        {contact.phone ? ` · ${contact.phone}` : ""}
        {" · "}{contact.completed ? "Effectué" : "À faire"}
      </span>
      {contact.notes && <span className="block mt-1 whitespace-pre-wrap break-words opacity-80">{contact.notes}</span>}
    </button>
  );

  return (
    <div className="space-y-6">
      {/* Top Controls Bar */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-neutral-100 flex items-center gap-2">
              {"Gestion & Organisation des Rendez-vous"}
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-purple-500/10 text-purple-400 border border-purple-500/20 font-semibold">
                {filteredAppointments.length} RDV {selectedCommercialId === "ALL" ? "au total" : "filtré(s)"}
              </span>
            </h1>
            <p className="text-xs text-neutral-400 mt-1">
              {"Rendez-vous, tâches et contacts commerciaux réunis dans un seul calendrier."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full sm:w-auto">
            {/* View Toggle */}
            <div className="flex flex-wrap bg-neutral-900 border border-neutral-800 rounded-xl p-1 text-xs">
              <button
                onClick={() => handleSetViewMode("calendar")}
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1 font-semibold rounded-lg transition-colors cursor-pointer ${
                  viewMode === "calendar"
                    ? "bg-neutral-800 text-white shadow-xs"
                    : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                <CalendarDays className="w-3.5 h-3.5" />
                <span>Calendrier</span>
              </button>
              <button
                onClick={() => handleSetViewMode("list")}
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1 font-semibold rounded-lg transition-colors cursor-pointer ${
                  viewMode === "list"
                    ? "bg-neutral-800 text-white shadow-xs"
                    : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>Liste ({filteredAppointments.length})</span>
              </button>
              <Link
                href="/relances?tab=rdv"
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1 font-semibold rounded-lg transition-colors text-purple-300 hover:text-white hover:bg-purple-500/20"
                title="Ouvrir la partie spéciale Relances RDV dans la section Relances"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Relances RDV ({postAppointmentFollowUpsCount})</span>
              </Link>
            </div>

            <Link
              href="/widget-bureau"
              prefetch={false}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-neutral-800 bg-neutral-900 text-neutral-200 hover:bg-neutral-800 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Widget Windows</span>
            </Link>

            {!canCreateMeeting && (
              <p className="text-xs text-amber-700">Ce profil ne peut pas créer de réunion.</p>
            )}
          </div>
        </div>

        {renderCreateChoices(toLocalDateString(new Date()))}

        {/* Commercial Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-2.5 bg-neutral-900/60 border border-neutral-800 rounded-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 bg-neutral-900 border border-neutral-800 rounded-xl px-3 py-1.5 text-xs shadow-xs">
              <Users className="w-4 h-4 text-purple-400 shrink-0" />
              <span className="text-neutral-400 font-medium whitespace-nowrap">Filtrer par collaborateur :</span>
              <select
                value={selectedCommercialId}
                onChange={(e) => setSelectedCommercialId(e.target.value)}
                className="bg-transparent text-neutral-100 font-semibold focus:outline-none cursor-pointer pr-1"
              >
                <option value="ALL" className="bg-neutral-900 text-neutral-100">
                  Tous les collaborateurs ({appointments.length} RDV)
                </option>
                {salesUsers.map((u) => {
                  const count = appointments.filter((a) => a.user?.id === u.id).length;
                  return (
                    <option key={u.id} value={u.id} className="bg-neutral-900 text-neutral-100">
                      {u.name} {u.id === currentUserId ? "(Moi)" : ""} ({count} RDV)
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Quick Filter Shortcuts */}
            <div className="flex items-center bg-neutral-950/80 border border-neutral-800 rounded-xl p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setSelectedCommercialId("ALL")}
                className={`px-3 py-1 rounded-lg font-medium transition-all cursor-pointer ${
                  selectedCommercialId === "ALL"
                    ? "bg-purple-600 text-white shadow-sm font-semibold"
                    : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                Tous ({appointments.length})
              </button>
              {currentUserId && (
                <button
                  type="button"
                  onClick={() => setSelectedCommercialId(currentUserId)}
                  className={`px-3 py-1 rounded-lg font-medium transition-all cursor-pointer ${
                    selectedCommercialId === currentUserId
                      ? "bg-purple-600 text-white shadow-sm font-semibold"
                      : "text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  Mes RDV ({appointments.filter((a) => a.user?.id === currentUserId).length})
                </button>
              )}
            </div>
          </div>

          {/* Active filter indication */}
          <div className="text-xs text-neutral-400 flex items-center gap-1.5 px-2">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>
              Affichage :{" "}
              <strong className="text-neutral-200">
                {selectedCommercialId === "ALL"
                  ? "Tous les collaborateurs réunis"
                  : salesUsers.find((u) => u.id === selectedCommercialId)?.name || "Collaborateur sélectionné"}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {feedbackMessage && (
        <div
          className={`p-3 text-xs rounded-xl font-medium border flex items-center gap-2 ${
            feedbackMessage.type === "success"
              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
              : "bg-rose-500/10 text-rose-400 border-rose-500/20"
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedbackMessage.text}</span>
        </div>
      )}

      {/* SECTION RENDEZ-VOUS DU JOUR */}
      <div className="bg-gradient-to-br from-neutral-900/90 via-neutral-900/80 to-neutral-950 border border-neutral-800 rounded-2xl p-4 sm:p-5 shadow-xl space-y-3.5">
        {/* En-tête de la section */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-neutral-800/80">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600/20 to-purple-600/20 border border-blue-500/30 text-blue-400 flex items-center justify-center shrink-0 shadow-xs">
              <CalendarDays className="w-5 h-5 text-blue-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-bold text-neutral-100 flex items-center gap-2">
                  <span>Rendez-vous du jour</span>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    {todayAppointments.length} RDV aujourd'hui
                  </span>
                </h3>
              </div>
              <p className="text-xs text-neutral-400 capitalize mt-0.5">
                {todayFormatted}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            {canCreateMeeting && (
            <button
              type="button"
              onClick={() => openNewForDate(todayStr)}
              className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-blue-600/20 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Planifier un RDV aujourd'hui</span>
            </button>
            )}
          </div>
        </div>

        {/* Liste des rendez-vous du jour ou état vide */}
        {todayAppointments.length === 0 ? (
          <div className="py-6 px-4 text-center rounded-xl bg-neutral-950/40 border border-dashed border-neutral-800/80 flex flex-col items-center justify-center gap-2">
            <div className="w-9 h-9 rounded-full bg-neutral-800/60 text-neutral-400 flex items-center justify-center">
              <Clock className="w-4 h-4 text-neutral-400" />
            </div>
            <div>
              <p className="text-xs font-semibold text-neutral-300">
                Aucun rendez-vous planifié pour aujourd'hui
              </p>
              <p className="text-[11px] text-neutral-500 mt-0.5">
                Tous vos créneaux du jour sont libres pour la prospection ou le suivi client.
              </p>
            </div>
            {canCreateMeeting && (
            <button
              type="button"
              onClick={() => openNewForDate(todayStr)}
              className="mt-1 text-xs text-blue-400 hover:text-blue-300 font-semibold cursor-pointer underline"
            >
              + Planifier un rendez-vous maintenant
            </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {todayAppointments.map((appt) => {
              const d = new Date(appt.startTime);
              const endD = new Date(appt.endTime);
              const startH = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
              const endH = `${String(endD.getHours()).padStart(2, "0")}:${String(endD.getMinutes()).padStart(2, "0")}`;
              const targetName = appt.prospect?.companyName || appt.client?.companyName || appt.title;
              const phone = appt.prospect?.phone || appt.client?.phone;
              const sector = appt.prospect?.sector;
              const badge = getCommercialBadgeStyle(appt.user?.name, appt.user?.id);

              const statusBadge =
                appt.status === "COMPLETED"
                  ? { bg: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30", label: "✓ Effectué" }
                  : appt.status === "CANCELLED"
                  ? { bg: "bg-rose-500/15 text-rose-300 border-rose-500/30", label: "✗ Annulé" }
                  : { bg: "bg-blue-500/15 text-blue-300 border-blue-500/30", label: "⏳ Planifié" };

              return (
                <div
                  key={appt.id}
                  onClick={() => openAppointmentDetail(appt)}
                  className="p-3.5 rounded-xl bg-neutral-950/70 border border-neutral-800 hover:border-blue-500/50 hover:bg-neutral-900/90 transition-all cursor-pointer shadow-sm group flex flex-col justify-between relative space-y-3"
                >
                  {/* Ligne 1 : Horaires + Badge statut */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-750 text-blue-400 font-mono text-xs font-bold shrink-0">
                      <Clock className="w-3.5 h-3.5 text-blue-400" />
                      <span>{startH} - {endH}</span>
                    </div>

                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${statusBadge.bg}`}>
                      {statusBadge.label}
                    </span>
                  </div>

                  {/* Ligne 2 : Informations Prospect / Client */}
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-neutral-100 group-hover:text-blue-300 transition-colors line-clamp-1 flex items-center gap-1.5">
                      <Building className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                      <span>{targetName}</span>
                    </h4>

                    {appt.title && appt.title !== targetName && (
                      <p className="text-[11px] text-neutral-400 line-clamp-1 mt-0.5">
                        {appt.title}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 mt-2">
                      {sector && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-neutral-800 text-neutral-400 border border-neutral-750 font-medium">
                          {sector}
                        </span>
                      )}

                      {appt.location && (
                        <span className="text-[10px] text-neutral-400 flex items-center gap-1 min-w-0 max-w-[180px]">
                          <MapPin className="w-3 h-3 text-neutral-500 shrink-0" />
                          <LocationLink location={appt.location} truncate />
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Ligne 3 : Commercial + Actions directes (Appel, WhatsApp, Gérer) */}
                  <div className="pt-2 border-t border-neutral-850 flex items-center justify-between gap-2 text-xs">
                    {/* Badge commercial */}
                    <div className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-medium ${badge.bg} ${badge.border} ${badge.text}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} />
                      <span className="truncate max-w-[110px]">{appt.user?.name || "Assigné"}</span>
                    </div>

                    {/* Raccourcis d'appel & détails */}
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      {phone && (
                        <>
                          <a
                            href={`tel:${phone}`}
                            className="p-1.5 rounded-lg bg-neutral-850 hover:bg-emerald-600/20 text-neutral-300 hover:text-emerald-400 transition"
                            title={`Appeler ${phone}`}
                          >
                            <Phone className="w-3.5 h-3.5" />
                          </a>
                          <a
                            href={`https://wa.me/${phone.replace(/\D/g, "")}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 rounded-lg bg-neutral-850 hover:bg-emerald-600/20 text-neutral-300 hover:text-emerald-400 transition"
                            title="Message WhatsApp"
                          >
                            <Globe className="w-3.5 h-3.5 text-emerald-400" />
                          </a>
                        </>
                      )}
                      <a
                        href={buildGoogleCalendarUrl({
                          title: appt.title,
                          startTime: appt.startTime,
                          endTime: appt.endTime,
                          location: appt.location,
                          description: appt.notes,
                          targetName: appt.prospect?.companyName || appt.client?.companyName || null,
                          targetPhone: phone || null,
                          assignedUserName: appt.user?.name || null,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 rounded-lg bg-neutral-850 hover:bg-blue-600/20 text-neutral-400 hover:text-blue-400 transition"
                        title="Ajouter à Google Agenda (Google Calendar)"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => openAppointmentDetail(appt)}
                        className="px-2 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-[11px] font-semibold transition cursor-pointer"
                      >
                        Gérer →
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteAppointment(appt.id, e)}
                        className="p-1.5 rounded-lg bg-neutral-850 hover:bg-rose-500/20 text-neutral-400 hover:text-rose-400 transition cursor-pointer"
                        title="Supprimer ce rendez-vous"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 1. VUE CALENDRIER INTERACTIF */}
      {viewMode === "calendar" && (
        <div className="bg-neutral-900/80 border border-neutral-800 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4">
          {/* Calendar Header: Month/Year navigation */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-neutral-800">
            <div className="flex items-center gap-3">
              <h2 className="text-lg font-bold text-neutral-100 capitalize flex items-center gap-2">
                <span>{MONTH_NAMES[month]} {year}</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 font-normal">
                  {monthAppointmentsCount} RDV ce mois-ci
                </span>
                {showCalendarTasks && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 font-normal">
                    {tasks.filter((task) => calendarTaskDate(task).startsWith(`${year}-${String(month + 1).padStart(2, "0")}`)).length} tâches
                  </span>
                )}
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handlePrevMonth}
                className="p-1.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded-lg text-xs font-semibold cursor-pointer transition-colors"
                title="Mois précédent"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <button
                onClick={handleToday}
                className="px-3 py-1 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 rounded-lg text-xs font-semibold cursor-pointer transition-colors"
              >
                Aujourd'hui
              </button>

              <button
                onClick={handleNextMonth}
                className="p-1.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded-lg text-xs font-semibold cursor-pointer transition-colors"
                title="Mois suivant"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Calendar Day Grid Scroll Wrapper */}
          <div className="overflow-x-auto scrollbar-thin scrollbar-thumb-neutral-700 pb-2 w-full min-w-0">
            <div className="min-w-[620px] space-y-2">
              {/* Weekday Headers */}
              <div className="grid grid-cols-7 gap-1 text-center">
                {WEEK_DAYS.map((wDay) => (
                  <div
                    key={wDay}
                    className="py-2 text-[11px] font-bold uppercase tracking-wider text-neutral-400 bg-neutral-950/60 rounded-lg border border-neutral-800/50"
                  >
                    {wDay}
                  </div>
                ))}
              </div>

              {/* Calendar Day Cells Grid */}
              <div className="grid grid-cols-7 gap-1.5">
            {calendarDays.map((dayItem, idx) => {
              const dayNum = dayItem.date.getDate();

              return (
                <div
                  key={idx}
                  onClick={() => handleOpenDayDetails(dayItem.dateStr)}
                  className={`min-h-[115px] p-2 rounded-xl border flex flex-col justify-between transition-all group cursor-pointer hover:border-blue-500/50 hover:bg-neutral-900/90 shadow-2xs ${
                    dayItem.isCurrentMonth
                      ? dayItem.isToday
                        ? "bg-blue-950/20 border-blue-500/60 shadow-md shadow-blue-500/10 ring-1 ring-blue-500/30"
                        : "bg-neutral-950/70 border-neutral-800/80 hover:border-neutral-700"
                      : "bg-neutral-950/30 border-neutral-900/60 opacity-40 hover:opacity-75"
                  }`}
                  title={`Cliquer pour voir les tâches et rendez-vous du ${dayItem.dateStr}`}
                >
                  {/* Top Day Header */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenDayDetails(dayItem.dateStr);
                        }}
                        className={`text-xs font-bold w-6 h-6 flex items-center justify-center rounded-full transition-transform hover:scale-110 cursor-pointer ${
                          dayItem.isToday
                            ? "bg-blue-600 text-white shadow-xs"
                            : dayItem.isCurrentMonth
                            ? "text-neutral-200 hover:bg-neutral-800"
                            : "text-neutral-500 hover:bg-neutral-900"
                        }`}
                        title={`Voir les tâches du ${dayItem.dateStr}`}
                      >
                        {dayNum}
                      </button>

                      {dayItem.appointments.length > 0 && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-blue-500/15 text-blue-300 font-semibold border border-blue-500/25">
                          {dayItem.appointments.length}
                        </span>
                      )}
                    </div>

                    {/* Quick Add Button on Hover */}
                    {(canCreateMeeting || canManageCommercialContacts || calendarTaskDomains.length > 0) && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenDayDetails(dayItem.dateStr);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-1 bg-neutral-800 hover:bg-blue-600 hover:text-white rounded-md text-neutral-400 transition-all cursor-pointer"
                      title="Ajouter une tâche, un rendez-vous ou un contact commercial ce jour"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    )}
                  </div>

                  {/* Appointments list inside cell */}
                  <div className="space-y-1.5 my-1 overflow-hidden">
                    {dayItem.appointments.slice(0, 4).map((appt) => {
                      const startTimeStr = new Date(appt.startTime).toLocaleTimeString("fr-FR", {
                        hour: "2-digit",
                        minute: "2-digit",
                      });

                      const targetName =
                        appt.prospect?.companyName || appt.client?.companyName || appt.title;

                      const isCompleted = appt.status === "COMPLETED";
                      const isCancelled = appt.status === "CANCELLED";
                      const isRelance = appt.type === "PHONE" || appt.title.toLowerCase().includes("relance");
                      const commBadge = getCommercialBadgeStyle(appt.user?.name, appt.user?.id);

                      return (
                        <div
                          key={appt.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            openAppointmentDetail(appt);
                          }}
                          className={`group/item relative px-1.5 py-1 rounded-md text-[10px] font-medium border cursor-pointer transition-all hover:scale-[1.02] flex flex-col gap-0.5 ${
                            isCompleted
                              ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                              : isCancelled
                              ? "bg-rose-500/10 text-rose-400 border-rose-500/30 line-through"
                              : isRelance
                              ? "bg-amber-500/15 text-amber-300 border-amber-500/40 hover:bg-amber-500/25"
                              : "bg-purple-500/20 text-purple-300 border-purple-500/40 hover:bg-purple-500/30"
                          }`}
                          title={`${isRelance ? "📞 Relance : " : ""}${startTimeStr} - ${targetName} (${appt.title}) — Commercial : ${appt.user?.name || "Non assigné"}`}
                        >
                          <div className="flex items-center justify-between gap-1 w-full min-w-0">
                            <span className="font-mono font-bold shrink-0 flex items-center gap-1">
                              {isRelance && <Phone className="w-2.5 h-2.5 text-amber-400 shrink-0" />}
                              {startTimeStr}
                            </span>
                            <span className="truncate font-semibold text-neutral-100">{targetName}</span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => handleDeleteAppointment(appt.id, e)}
                                className="opacity-0 group-hover/item:opacity-100 p-0.5 rounded hover:bg-rose-500/20 text-neutral-400 hover:text-rose-400 transition"
                                title="Supprimer ce rendez-vous"
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                              </button>
                              {isRelance ? (
                                <span className="text-[8px] px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 font-bold shrink-0">
                                  Relance
                                </span>
                              ) : appt.prospect ? (
                                <span className="w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0" />
                              ) : null}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 text-[9px] truncate">
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${commBadge.dot}`} />
                            <span className={`truncate ${commBadge.text} font-medium`}>
                              {appt.user?.name ? appt.user.name.replace(/ \([^)]*\)/, "") : "Commercial"}
                            </span>
                          </div>
                        </div>
                      );
                    })}

                    {dayItem.tasks.slice(0, 2).map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedTask(task);
                        }}
                        className={`w-full text-left px-1.5 py-1 rounded-md text-[10px] font-medium border truncate cursor-pointer ${
                          task.domain === "COMMERCIAL"
                            ? "bg-amber-500/15 text-amber-200 border-amber-500/30"
                            : "bg-cyan-500/15 text-cyan-200 border-cyan-500/30"
                        }`}
                        title={`${task.title}${task.clientName ? ` — ${task.clientName}` : ""}`}
                      >
                        {task.domain === "COMMERCIAL" ? "Commercial" : "Tâche"} · {task.title}
                      </button>
                    ))}
                    {dayItem.tasks.length > 2 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenDayDetails(dayItem.dateStr);
                        }}
                        className="w-full text-[9px] font-bold text-cyan-300 text-center cursor-pointer"
                      >
                        +{dayItem.tasks.length - 2} tâches
                      </button>
                    )}

                    {contactsForDay(dayItem.dateStr).slice(0, 2).map((contact) => (
                      <button
                        key={contact.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCommercialDialog({ date: dayItem.dateStr, contact });
                        }}
                        className={`w-full text-left px-1.5 py-1 rounded-md text-[10px] font-medium border bg-emerald-500/15 text-emerald-200 border-emerald-500/30 truncate cursor-pointer ${contact.completed ? "line-through" : ""}`}
                        title={`Contact commercial · ${contactTime(contact.scheduledAt)} · ${contact.name} · ${contact.channel}`}
                      >
                        Contact · {contactTime(contact.scheduledAt)} {contact.name}
                      </button>
                    ))}
                    {contactsForDay(dayItem.dateStr).length > 2 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenDayDetails(dayItem.dateStr);
                        }}
                        className="w-full text-[9px] font-bold text-emerald-300 text-center cursor-pointer"
                      >
                        +{contactsForDay(dayItem.dateStr).length - 2} contacts
                      </button>
                    )}

                    {dayItem.appointments.length > 4 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenDayDetails(dayItem.dateStr);
                        }}
                        className="w-full text-[9px] font-bold text-blue-400 hover:text-blue-300 hover:underline text-center cursor-pointer py-0.5 rounded hover:bg-blue-500/10 transition-colors"
                        title="Ouvrir la liste complète des rendez-vous de cette journée"
                      >
                        +{dayItem.appointments.length - 4} autres (voir tout)
                      </button>
                    )}
                  </div>

                  {/* Empty state bottom hint */}
                  {dayItem.appointments.length === 0 && dayItem.tasks.length === 0 && (
                    <div className="h-4" />
                  )}
                </div>
              );
            })}
              </div>
            </div>
          </div>
        </div>
      )}

      {viewMode === "list" && showCalendarTasks && tasks.length > 0 && (
        <details className="bg-neutral-900/80 border border-neutral-800 rounded-2xl p-4">
          <summary className="cursor-pointer text-sm font-semibold text-neutral-100">
            Tâches ({tasks.length})
          </summary>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 mt-3">
            {tasks.map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={() => setSelectedTask(task)}
                className={`w-full text-left px-3 py-2 rounded-xl border text-xs cursor-pointer ${
                  task.domain === "COMMERCIAL"
                    ? "bg-amber-500/10 border-amber-500/30 text-amber-100"
                    : "bg-cyan-500/10 border-cyan-500/30 text-cyan-100"
                }`}
              >
                <span className="block font-semibold">{task.title}</span>
                <span className="block mt-0.5 opacity-80">
                  {task.domain === "COMMERCIAL" ? "Tâche commerciale" : "Tâche de production"}
                  {" · "}{formatDate(calendarTaskDate(task))}
                  {task.clientName ? ` · ${task.clientName}` : ""}
                </span>
              </button>
            ))}
          </div>
        </details>
      )}

      {viewMode === "list" && canManageCommercialContacts && commercialContacts.length > 0 && (
        <details open className="bg-neutral-900/80 border border-neutral-800 rounded-2xl p-4">
          <summary className="cursor-pointer text-sm font-semibold text-neutral-100">
            Contacts commerciaux ({commercialContacts.length})
          </summary>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 mt-3">
            {commercialContacts.map((contact) => renderContactCard(contact, true))}
          </div>
        </details>
      )}

      {/* 2. VUE LISTE DETAILLEE */}
      {viewMode === "list" && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredAppointments.length === 0 && (
            <div className="col-span-full py-16 text-center text-neutral-500 bg-neutral-900/40 rounded-2xl border border-neutral-800">
              Aucun rendez-vous trouvé pour les filtres sélectionnés.
            </div>
          )}

          {filteredAppointments.map((appt) => {
            const statusConfig = APPOINTMENT_STATUSES[appt.status] || {
              label: appt.status,
              color: "bg-neutral-800 text-neutral-300",
            };
            const commBadge = getCommercialBadgeStyle(appt.user?.name, appt.user?.id);

            const targetName = appt.prospect?.companyName || appt.client?.companyName || "Entreprise";
            const isProspect = !!appt.prospect;
            const isConverted = appt.prospect?.status === "CONVERTED";

            return (
              <div
                key={appt.id}
                className="bg-neutral-900/80 border border-neutral-800 hover:border-neutral-700 rounded-2xl p-5 space-y-4 flex flex-col justify-between transition-all shadow-lg"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${statusConfig.color}`}>
                          {statusConfig.label}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border flex items-center gap-1 ${commBadge.bg} ${commBadge.text} ${commBadge.border}`}>
                          <User className="w-2.5 h-2.5 shrink-0" />
                          <span>{appt.user?.name || "Commercial"}</span>
                        </span>
                        {isProspect && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-blue-500/10 text-blue-400 border border-blue-500/20">
                            Prospect
                          </span>
                        )}
                        {isConverted && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            ✓ Client Signé
                          </span>
                        )}
                      </div>

                      <h3 className="text-sm font-semibold text-neutral-100 mt-2">
                        {appt.title}
                      </h3>
                      <p className="text-xs text-blue-400 font-medium flex items-center gap-1 mt-0.5">
                        <Building className="w-3.5 h-3.5" />
                        <span>{targetName}</span>
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-xs text-neutral-300">
                    <div className="flex items-center gap-2 text-neutral-400">
                      <CalendarIcon className="w-3.5 h-3.5 text-neutral-500" />
                      <span>{formatDateTime(appt.startTime)}</span>
                    </div>

                    <div className="flex items-center gap-2 text-neutral-400">
                      <Clock className="w-3.5 h-3.5 text-neutral-500" />
                      <span>{appt.durationMin} minutes ({APPOINTMENT_TYPES[appt.type]})</span>
                    </div>

                    {appt.location && (
                      <div className="flex items-start gap-2 text-neutral-400 min-w-0">
                        <MapPin className="w-3.5 h-3.5 text-neutral-500 shrink-0 mt-0.5" />
                        <LocationLink location={appt.location} showExternalIcon className="min-w-0" />
                      </div>
                    )}
                  </div>

                  {getLatestRemarkText(appt.notes) && (
                    <p className="p-2.5 bg-neutral-950/60 border border-neutral-800/80 rounded-xl text-[11px] text-neutral-400">
                      {getLatestRemarkText(appt.notes)}
                    </p>
                  )}
                </div>

                {/* Actions Bar: Status & Convert to Client */}
                <div className="pt-3 border-t border-neutral-800 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-neutral-500">Par {appt.user.name}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => openAppointmentDetail(appt)}
                        className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-neutral-700 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer"
                      >
                        Fiche RDV
                      </button>
                      <a
                        href={buildGoogleCalendarUrl({
                          title: appt.title,
                          startTime: appt.startTime,
                          endTime: appt.endTime,
                          location: appt.location,
                          description: appt.notes,
                          targetName: targetName,
                          targetPhone: appt.prospect?.phone || appt.client?.phone || null,
                          assignedUserName: appt.user.name,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2 py-1 bg-blue-600/10 text-blue-400 hover:bg-blue-600 hover:text-white border border-blue-500/20 rounded-lg text-[10px] font-semibold transition-colors flex items-center gap-1"
                        title="Ajouter à Google Agenda"
                      >
                        <Calendar className="w-3 h-3" />
                        <span>Agenda</span>
                      </a>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteAppointment(appt.id, e)}
                        className="p-1.5 bg-neutral-800 hover:bg-rose-500/20 text-neutral-400 hover:text-rose-400 border border-neutral-700 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer"
                        title="Supprimer définitivement ce rendez-vous"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      {appt.status === "SCHEDULED" && (
                        <>
                          <button
                            onClick={() => {
                              openAppointmentDetail(appt);
                              setIsRescheduling(true);
                            }}
                            className="px-2 py-1 bg-amber-500/15 text-amber-300 hover:bg-amber-600 hover:text-white border border-amber-500/30 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer"
                            title="Reporter la date ou l'heure de ce rendez-vous"
                          >
                            Reporter
                          </button>
                          <button
                            onClick={() => handleStatusChange(appt.id, AppointmentStatus.COMPLETED)}
                            className="px-2 py-1 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500 hover:text-white border border-emerald-500/20 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer"
                          >
                            Effectué
                          </button>
                          <button
                            onClick={() => handleStatusChange(appt.id, AppointmentStatus.CANCELLED)}
                            className="px-2 py-1 bg-rose-500/10 text-rose-400 hover:bg-rose-500 hover:text-white border border-rose-500/20 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer"
                          >
                            Annuler
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* CONVERTIR EN CLIENT BUTTON (DANS LA SECTION RENDEZ-VOUS) */}
                  {isProspect && !isConverted && (
                    <button
                      onClick={() => openConvertModal(appt)}
                      className="w-full py-1.5 px-3 bg-gradient-to-r from-emerald-600 to-blue-600 hover:from-emerald-500 hover:to-blue-500 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-500/20 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <UserCheck className="w-4 h-4" />
                      <span>Convertir en Client Officiel</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL : TOUS LES RENDEZ-VOUS D'UNE JOURNÉE (AU CLIC SUR UNE DATE DU CALENDRIER) */}
      <Modal
        isOpen={dayDetailsModalOpen}
        onClose={() => setDayDetailsModalOpen(false)}
        title={selectedDayFormatted ? `Journée du ${selectedDayFormatted}` : "Journée sélectionnée"}
        description={`${selectedDayTasks.length} tâche(s), ${selectedDayAppointments.length} rendez-vous${canManageCommercialContacts && selectedDayDateStr ? ` et ${contactsForDay(selectedDayDateStr).length} contact(s) commercial${contactsForDay(selectedDayDateStr).length > 1 ? "aux" : ""}` : ""} pour cette journée`}
        maxWidth="2xl"
      >
        <div className="space-y-4">
          {/* Header Action & Stats Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-neutral-950/80 rounded-xl border border-neutral-800/80">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 text-xs font-bold flex items-center gap-1.5">
                <CalendarDays className="w-3.5 h-3.5 text-blue-400" />
                <span>{selectedDayAppointments.length} au total</span>
              </span>

              {selectedDayAppointments.filter((a) => a.status === "COMPLETED").length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 text-[11px] font-semibold border border-emerald-500/20">
                  {selectedDayAppointments.filter((a) => a.status === "COMPLETED").length} effectué(s)
                </span>
              )}

              {selectedDayAppointments.filter((a) => a.status === "SCHEDULED").length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-400 text-[11px] font-semibold border border-sky-500/20">
                  {selectedDayAppointments.filter((a) => a.status === "SCHEDULED").length} planifié(s)
                </span>
              )}

              {selectedDayAppointments.filter((a) => a.type === "PHONE" || a.title.toLowerCase().includes("relance")).length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 text-[11px] font-semibold border border-amber-500/20">
                  {selectedDayAppointments.filter((a) => a.type === "PHONE" || a.title.toLowerCase().includes("relance")).length} relance(s)
                </span>
              )}
            </div>

          </div>

          {selectedDayDateStr && renderCreateChoices(selectedDayDateStr)}

          <div className="space-y-2">
            <p className="text-xs font-semibold text-cyan-300">Tâches du jour ({selectedDayTasks.length})</p>
            {selectedDayTasks.length === 0 ? (
              <p className="text-xs text-neutral-500 px-1">Aucune tâche pour cette journée.</p>
            ) : (
              selectedDayTasks.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => setSelectedTask(task)}
                  className="w-full text-left px-3 py-2 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-xs text-cyan-100 cursor-pointer"
                >
                  <span className="font-semibold">{task.title}</span>
                  {task.clientName && <span className="text-cyan-300/80"> — {task.clientName}</span>}
                  <span className="block text-[10px] text-cyan-300/70 mt-0.5">
                    {task.domain === "COMMERCIAL" ? "Tâche commerciale" : "Tâche de production"} · {task.status}
                  </span>
                </button>
              ))
            )}
          </div>

          {canManageCommercialContacts && selectedDayDateStr && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-emerald-300">
                Contacts commerciaux du jour ({contactsForDay(selectedDayDateStr).length})
              </p>
              {contactsForDay(selectedDayDateStr).length === 0 ? (
                <p className="text-xs text-neutral-500 px-1">Aucun contact commercial pour cette journée.</p>
              ) : (
                contactsForDay(selectedDayDateStr).map((contact) => renderContactCard(contact))
              )}
            </div>
          )}

          {/* Liste des rendez-vous */}
          {selectedDayAppointments.length === 0 ? (
            <div className="py-12 px-4 text-center bg-neutral-950/40 rounded-xl border border-neutral-800/60 space-y-3">
              <div className="w-12 h-12 mx-auto rounded-full bg-neutral-800/80 border border-neutral-700/60 flex items-center justify-center text-neutral-400">
                <Clock className="w-6 h-6" />
              </div>
              <div>
                <p className="text-sm font-bold text-neutral-200">Aucun rendez-vous ce jour-là</p>
                <p className="text-xs text-neutral-500 mt-1 max-w-sm mx-auto">
                  Tous les créneaux horaires sont libres pour fixer une visite commerciale ou une relance téléphonique.
                </p>
              </div>
              {canCreateMeeting && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (selectedDayDateStr) {
                    openNewForDate(selectedDayDateStr);
                    setDayDetailsModalOpen(false);
                  }
                }}
                className="gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Planifier un rendez-vous</span>
              </Button>
              )}
            </div>
          ) : (
            <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1 scrollbar-thin scrollbar-thumb-neutral-700">
              {selectedDayAppointments.map((appt) => {
                const d = new Date(appt.startTime);
                const endD = new Date(appt.endTime);
                const startH = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
                const endH = `${String(endD.getHours()).padStart(2, "0")}:${String(endD.getMinutes()).padStart(2, "0")}`;
                const targetName = appt.prospect?.companyName || appt.client?.companyName || appt.title;
                const phone = appt.prospect?.phone || appt.client?.phone;
                const sector = appt.prospect?.sector;
                const badge = getCommercialBadgeStyle(appt.user?.name, appt.user?.id);
                const isRelance = appt.type === "PHONE" || appt.title.toLowerCase().includes("relance");

                const statusBadge =
                  appt.status === "COMPLETED"
                    ? { bg: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30", label: "✓ Effectué" }
                    : appt.status === "CANCELLED"
                    ? { bg: "bg-rose-500/15 text-rose-300 border-rose-500/30", label: "✗ Annulé" }
                    : appt.status === "NO_SHOW"
                    ? { bg: "bg-neutral-500/15 text-neutral-400 border-neutral-500/30", label: "Absent" }
                    : { bg: "bg-blue-500/15 text-blue-300 border-blue-500/30", label: "⏳ Planifié" };

                const typeLabel = APPOINTMENT_TYPES[appt.type] || appt.type;

                return (
                  <div
                    key={appt.id}
                    className="p-4 rounded-xl bg-neutral-950/70 border border-neutral-800 hover:border-neutral-700 transition-all space-y-3"
                  >
                    {/* Top Row: Time + Status + Badges */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-750 text-blue-400 font-mono text-xs font-bold shrink-0">
                          <Clock className="w-3.5 h-3.5 text-blue-400" />
                          <span>{startH} - {endH}</span>
                          <span className="text-[10px] text-neutral-500 font-normal">({appt.durationMin || 60}m)</span>
                        </div>

                        {isRelance ? (
                          <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 font-bold flex items-center gap-1">
                            <Phone className="w-2.5 h-2.5" />
                            Relance
                          </span>
                        ) : (
                          <span className="text-[10px] px-2 py-0.5 rounded-md bg-purple-500/15 text-purple-300 border border-purple-500/30 font-medium">
                            {typeLabel}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold border ${statusBadge.bg}`}>
                          {statusBadge.label}
                        </span>
                      </div>
                    </div>

                    {/* Middle Row: Target Info & Title */}
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-bold text-neutral-100 flex items-center gap-1.5">
                          <Building className="w-4 h-4 text-neutral-400 shrink-0" />
                          <span>{targetName}</span>
                        </h4>
                        {appt.prospect ? (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 font-medium">
                            Prospect
                          </span>
                        ) : appt.client ? (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
                            Client
                          </span>
                        ) : null}
                      </div>

                      {appt.title && appt.title !== targetName && (
                        <p className="text-xs text-neutral-300 mt-1 font-medium">
                          {appt.title}
                        </p>
                      )}

                      {getLatestRemarkText(appt.notes) && (
                        <p className="text-[11px] text-neutral-400 mt-1 italic bg-neutral-900/60 p-2 rounded-lg border border-neutral-800/60">
                          « {getLatestRemarkText(appt.notes)} »
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 mt-2">
                        {sector && (
                          <span className="text-[10px] px-2 py-0.5 rounded bg-neutral-900 text-neutral-400 border border-neutral-800 font-medium">
                            {sector}
                          </span>
                        )}

                        {appt.location && (
                          <span className="text-[10px] text-neutral-400 flex items-start gap-1 min-w-0">
                            <MapPin className="w-3 h-3 text-neutral-500 shrink-0 mt-0.5" />
                            <LocationLink location={appt.location} showExternalIcon className="min-w-0" />
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Bottom Row: Commercial + Actions */}
                    <div className="pt-2 border-t border-neutral-850 flex flex-wrap items-center justify-between gap-2">
                      {/* Commercial assigned badge */}
                      <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium ${badge.bg} ${badge.border} ${badge.text}`}>
                        <span className={`w-2 h-2 rounded-full ${badge.dot}`} />
                        <span>Commercial : {appt.user?.name || "Non assigné"}</span>
                      </div>

                      {/* Action buttons */}
                      <div className="flex items-center gap-1.5">
                        {phone && (
                          <>
                            <a
                              href={`tel:${phone}`}
                              className="p-1.5 rounded-lg bg-neutral-800 hover:bg-emerald-600/20 text-neutral-300 hover:text-emerald-400 border border-neutral-700 transition"
                              title={`Appeler ${phone}`}
                            >
                              <Phone className="w-3.5 h-3.5" />
                            </a>
                            <a
                              href={`https://wa.me/${phone.replace(/\D/g, "")}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 rounded-lg bg-neutral-800 hover:bg-emerald-600/20 text-neutral-300 hover:text-emerald-400 border border-neutral-700 transition"
                              title="Message WhatsApp"
                            >
                              <Globe className="w-3.5 h-3.5 text-emerald-400" />
                            </a>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setDayDetailsModalOpen(false);
                            openAppointmentDetail(appt);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-xs shadow-blue-500/20 transition cursor-pointer flex items-center gap-1"
                        >
                          <span>Gérer / Détails</span>
                          <span className="text-[10px]">→</span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => handleDeleteAppointment(appt.id, e)}
                          className="p-1.5 rounded-lg bg-neutral-800 hover:bg-rose-500/20 text-neutral-400 hover:text-rose-400 border border-neutral-700 transition cursor-pointer"
                          title="Supprimer ce rendez-vous"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Modal Footer */}
          <div className="pt-3 border-t border-neutral-800 flex items-center justify-between gap-2">
            <span className="text-xs text-neutral-400">
              {selectedDayAppointments.length} rendez-vous affiché(s)
            </span>
            <Button variant="outline" size="sm" onClick={() => setDayDetailsModalOpen(false)}>
              Fermer
            </Button>
          </div>
        </div>
      </Modal>

      {/* MODAL 1: DETAIL DU RENDEZ-VOUS (AU CLIC DEPUIS LE CALENDRIER) */}
      <Modal
        isOpen={detailModalOpen}
        onClose={() => {
          setDetailModalOpen(false);
          setRemarksOpen(false);
        }}
        title={selectedAppointment?.title || "Détail du Rendez-vous"}
        description="Fiche complète du rendez-vous, modification du statut et conversion commerciale"
        maxWidth="lg"
      >
        {selectedAppointment && (
          <div className="space-y-4">
            {/* Target Header Card */}
            <div className="p-4 bg-neutral-950 rounded-2xl border border-neutral-800 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-neutral-400">Entreprise concernée :</p>
                <h3 className="text-base font-bold text-neutral-100 flex items-center gap-2 mt-0.5">
                  <Building className="w-4 h-4 text-blue-400" />
                  <span>
                    {selectedAppointment.prospect?.companyName ||
                      selectedAppointment.client?.companyName}
                  </span>
                  {selectedAppointment.prospect && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20 font-medium">
                      Prospect
                    </span>
                  )}
                  {selectedAppointment.client && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
                      Client
                    </span>
                  )}
                </h3>
                {(selectedAppointment.prospect?.phone || selectedAppointment.client?.phone) && (
                  <a
                    href={`tel:${selectedAppointment.prospect?.phone || selectedAppointment.client?.phone}`}
                    onClick={() => {
                      const phone = selectedAppointment.prospect?.phone || selectedAppointment.client?.phone;
                      const targetName = selectedAppointment.prospect?.companyName || selectedAppointment.client?.companyName;
                      trackCommunicationClick({
                        type: "PHONE",
                        targetName,
                        phone,
                        entityType: selectedAppointment.client ? "CLIENT" : "PROSPECT",
                        entityId: selectedAppointment.id,
                      });
                    }}
                    className="text-xs text-emerald-400 hover:underline flex items-center gap-1 mt-1 font-mono"
                  >
                    <Phone className="w-3 h-3" />
                    <span>{selectedAppointment.prospect?.phone || selectedAppointment.client?.phone}</span>
                  </a>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRemarksOpen(true)}
                  className="px-2.5 py-1 rounded-full text-xs font-semibold border border-amber-500/30 bg-amber-500/10 text-amber-300"
                >
                  Commentaires
                </button>
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                    APPOINTMENT_STATUSES[selectedAppointment.status]?.color
                  }`}
                >
                  {APPOINTMENT_STATUSES[selectedAppointment.status]?.label}
                </span>
              </div>
            </div>

            {/* Appointment Meta info */}
            <div className="bg-neutral-900/60 p-4 rounded-2xl border border-neutral-800 space-y-3.5 text-xs shadow-xs">
              <div className="flex items-center justify-between pb-2.5 border-b border-neutral-800/80">
                <span className="text-neutral-400 font-bold uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-blue-400" />
                  <span>Informations du Rendez-vous</span>
                </span>
                {!isEditingInfo ? (
                  <button
                    type="button"
                    onClick={handleStartEdit}
                    className="px-3 py-1.5 text-xs font-semibold text-blue-400 hover:text-white bg-blue-500/10 hover:bg-blue-600 border border-blue-500/30 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
                    title="Modifier toutes les informations de ce rendez-vous"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Modifier les informations</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsEditingInfo(false)}
                      className="px-2.5 py-1 text-xs font-medium text-neutral-400 hover:text-neutral-200 border border-neutral-700 rounded-lg transition-colors cursor-pointer"
                    >
                      Annuler
                    </button>
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={handleSaveEdit}
                      className="px-3 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer shadow-sm disabled:opacity-50"
                    >
                      {isLoading ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      <span>Enregistrer</span>
                    </button>
                  </div>
                )}
              </div>

              {isEditingInfo ? (
                <div className="space-y-3 pt-1 animate-in fade-in duration-200">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Collaborateur assigné */}
                    <div>
                      <label className="block text-xs font-medium text-neutral-300 mb-1">
                        Collaborateur assigné :
                      </label>
                      <select
                        value={editForm.assignedUserId}
                        onChange={(e) => setEditForm((prev) => ({ ...prev, assignedUserId: e.target.value }))}
                        className="w-full px-3 py-2 text-xs bg-neutral-950 border border-neutral-800 rounded-xl text-neutral-100 focus:outline-none focus:border-blue-500"
                      >
                        <option value="">Sélectionner un collaborateur...</option>
                        {selectedAppointment?.user &&
                          !salesUsers.some((user) => user.id === selectedAppointment.user.id) && (
                            <option value={selectedAppointment.user.id}>{selectedAppointment.user.name}</option>
                          )}
                        {salesUsers.map((user) => (
                          <option key={user.id} value={user.id}>
                            {user.name} {user.role ? `(${ROLES[user.role as keyof typeof ROLES] || user.role})` : ""}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Type de rendez-vous */}
                    <div>
                      <label className="block text-xs font-medium text-neutral-300 mb-1">
                        Type de rendez-vous :
                      </label>
                      <select
                        value={editForm.type}
                        onChange={(e) => setEditForm((prev) => ({ ...prev, type: e.target.value as AppointmentType }))}
                        className="w-full px-3 py-2 text-xs bg-neutral-950 border border-neutral-800 rounded-xl text-neutral-100 focus:outline-none focus:border-blue-500"
                      >
                        {Object.entries(APPOINTMENT_TYPES).map(([typeKey, typeLabel]) => (
                          <option key={typeKey} value={typeKey}>
                            {typeLabel}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Date, Heures, Durée */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <Input
                      label="Date"
                      type="date"
                      value={editForm.date}
                      onChange={(e) => setEditForm((prev) => ({ ...prev, date: e.target.value }))}
                      required
                    />
                    <Input
                      label="Heure Début"
                      type="time"
                      value={editForm.startTime}
                      onChange={(e) => setEditForm((prev) => ({ ...prev, startTime: e.target.value }))}
                      required
                    />
                    <Input
                      label="Heure Fin"
                      type="time"
                      value={editForm.endTime}
                      onChange={(e) => setEditForm((prev) => ({ ...prev, endTime: e.target.value }))}
                    />
                    <Input
                      label="Durée (min)"
                      type="number"
                      min="15"
                      step="15"
                      value={editForm.durationMin}
                      onChange={(e) => setEditForm((prev) => ({ ...prev, durationMin: Number(e.target.value) }))}
                    />
                  </div>

                  {/* Lieu / Visio */}
                  <div>
                    <label className="block text-xs font-medium text-neutral-300 mb-1">
                      Lieu / Visio :
                    </label>
                    <input
                      type="text"
                      value={editForm.location}
                      onChange={(e) => setEditForm((prev) => ({ ...prev, location: e.target.value }))}
                      placeholder="Ex: Alger, Bureau Client, Visio Google Meet..."
                      className="w-full px-3 py-2 text-xs bg-neutral-950 border border-neutral-800 rounded-xl text-neutral-100 focus:outline-none focus:border-blue-500 placeholder:text-neutral-500"
                    />
                  </div>

                  {/* Remarques & Historique */}
                  <div>
                    <label className="block text-xs font-medium text-neutral-300 mb-1">
                      Remarques & Historique :
                    </label>
                    <RemarkHistory
                      value={editForm.notes}
                      prospectId={selectedAppointment?.prospect?.id}
                      onChange={(next) => setEditForm((prev) => ({ ...prev, notes: next }))}
                      placeholder="Ajouter une remarque (détails du prospect, besoins discutés...)"
                      addLabel="Ajouter la remarque"
                      maxHeightClass="max-h-44"
                    />
                  </div>

                  {/* Action buttons */}
                  <div className="flex justify-end gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="outline"
                      type="button"
                      onClick={() => setIsEditingInfo(false)}
                    >
                      Annuler
                    </Button>
                    <Button
                      size="sm"
                      type="button"
                      isLoading={isLoading}
                      onClick={handleSaveEdit}
                      className="bg-blue-600 hover:bg-blue-500 text-white font-semibold"
                    >
                      Enregistrer les modifications
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <span className="text-neutral-400 font-medium">Collaborateur assigné :</span>
                    <p className="font-semibold text-neutral-200 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                      <span>{selectedAppointment.user?.name || "Non assigné"}</span>
                    </p>
                  </div>

                  <div className="space-y-1">
                    <span className="text-neutral-400 font-medium">Type & Durée :</span>
                    <p className="font-semibold text-neutral-200">
                      {APPOINTMENT_TYPES[selectedAppointment.type]} ({selectedAppointment.durationMin} min)
                    </p>
                  </div>

                  <div className="space-y-1 col-span-2">
                    <span className="text-neutral-400 font-medium">Date & Heure :</span>
                    <p className="font-semibold text-neutral-200 text-sm">
                      {formatDateTime(selectedAppointment.startTime)}
                    </p>
                  </div>

                  {/* Formulaire inline de report / modification de date */}
                  {isRescheduling && (
                    <div className="col-span-2 p-3 bg-neutral-950 border border-blue-500/40 rounded-xl space-y-3 mt-1 shadow-inner">
                      <span className="text-xs font-bold text-blue-400 flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>Reporter ce rendez-vous à une nouvelle date :</span>
                      </span>
                      <div className="grid grid-cols-3 gap-2">
                        <Input
                          label="Nouvelle Date"
                          type="date"
                          value={rescheduleDate}
                          onChange={(e) => setRescheduleDate(e.target.value)}
                          required
                        />
                        <Input
                          label="Heure Début"
                          type="time"
                          value={rescheduleStartTime}
                          onChange={(e) => setRescheduleStartTime(e.target.value)}
                          required
                        />
                        <Input
                          label="Heure Fin"
                          type="time"
                          value={rescheduleEndTime}
                          onChange={(e) => setRescheduleEndTime(e.target.value)}
                          required
                        />
                      </div>
                      <div className="flex justify-end gap-2 pt-1">
                        <Button
                          size="sm"
                          variant="outline"
                          type="button"
                          onClick={() => setIsRescheduling(false)}
                        >
                          Annuler
                        </Button>
                        <Button
                          size="sm"
                          type="button"
                          isLoading={isLoading}
                          onClick={handleRescheduleSubmit}
                          className="bg-blue-600 hover:bg-blue-500 text-white"
                        >
                          Enregistrer la nouvelle date
                        </Button>
                      </div>
                    </div>
                  )}

                  {selectedAppointment.location && (
                    <div className="space-y-1 col-span-2 min-w-0">
                      <span className="text-neutral-400 font-medium">Lieu / Visio :</span>
                      <p className="font-semibold text-neutral-200 min-w-0">
                        <LocationLink location={selectedAppointment.location} showExternalIcon />
                      </p>
                    </div>
                  )}

                  {getLatestRemarkText(selectedAppointment.notes) && !isRescheduling && (
                    <div className="space-y-1 col-span-2">
                      <span className="text-neutral-400 font-medium">Dernière remarque :</span>
                      <p className="text-neutral-300 italic p-2.5 bg-neutral-950 rounded-xl border border-neutral-800/80">
                        "{getLatestRemarkText(selectedAppointment.notes)}"
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Quick Status Buttons & Reason/Remark Space */}
            <div className="p-3.5 bg-neutral-950 rounded-xl border border-neutral-800 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-neutral-300 font-medium">Changer le statut du RDV :</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => setIsRescheduling((prev) => !prev)}
                    className="px-3 py-1.5 bg-amber-500/10 hover:bg-amber-500 hover:text-white text-amber-400 border border-amber-500/20 rounded-lg font-semibold transition-colors cursor-pointer flex items-center gap-1"
                    title="Reporter ce rendez-vous à une autre date"
                  >
                    📅 Reporter
                  </button>
                  {selectedAppointment.status !== "COMPLETED" && (
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => handleStatusChange(selectedAppointment.id, AppointmentStatus.COMPLETED, statusRemark)}
                      className="px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500 hover:text-white text-emerald-400 border border-emerald-500/20 rounded-lg font-semibold transition-colors cursor-pointer flex items-center gap-1"
                    >
                      ✓ Marquer Effectué
                    </button>
                  )}
                  {selectedAppointment.status !== "CANCELLED" && (
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => handleStatusChange(selectedAppointment.id, AppointmentStatus.CANCELLED, statusRemark)}
                      className="px-3 py-1.5 bg-rose-500/10 hover:bg-rose-500 hover:text-white text-rose-400 border border-rose-500/20 rounded-lg font-semibold transition-colors cursor-pointer flex items-center gap-1"
                    >
                      ✗ Annuler
                    </button>
                  )}
                </div>
              </div>

              {/* User requirement: "EN DESSOUS DE LA PARTIE Changer le statut du RDV : MET UN ESPACE POUR LA RAISON DE LANNULATION DU RENDEZ VOUS OU la remarque apres le passage du rendez vous" */}
              <div className="pt-2.5 border-t border-neutral-800/80 space-y-1.5">
                <label className="text-neutral-300 font-medium text-xs block">
                  Raison de l'annulation OU Remarque après le passage du rendez-vous :
                </label>
                <textarea
                  rows={3}
                  value={statusRemark}
                  onChange={(e) => setStatusRemark(e.target.value)}
                  placeholder="Indiquez ici le motif d'annulation (ex: client injoignable, empêchement) OU le compte-rendu après le passage du rendez-vous..."
                  className="w-full p-2.5 text-xs bg-neutral-900 border border-neutral-800 rounded-xl text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-blue-500 transition-colors"
                />
                <div className="flex items-center justify-between text-[11px] text-neutral-500">
                  <span>💡 Cette remarque sera ajoutée à l'historique avec date et heure, et alimentera les relances automatiques.</span>
                  {selectedAppointment.notes !== statusRemark && statusRemark.trim() !== "" && (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(selectedAppointment.id, selectedAppointment.status, statusRemark)}
                      className="text-blue-400 hover:underline font-semibold cursor-pointer"
                    >
                      Enregistrer la remarque
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* CONVERSION BUTTON IN MODAL (SECTION RENDEZ-VOUS EXCLUSIVITÉ) */}
            {selectedAppointment.prospect && selectedAppointment.prospect.status !== "CONVERTED" && (
              <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-950/50 via-neutral-900 to-neutral-900 border border-emerald-500/30 shadow-lg space-y-3 transition-all">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0 shadow-2xs">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-emerald-300">
                        Clôture Commerciale & Signature
                      </h4>
                      <p className="text-[10px] text-emerald-400/80 font-medium">
                        Transformation directe en client officiel
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 font-bold border border-emerald-500/30 shrink-0">
                    Section Rendez-vous
                  </span>
                </div>
                <p className="text-xs text-neutral-300 leading-relaxed">
                  Le rendez-vous a abouti à un accord commercial ? Convertissez ce prospect en client officiel et activez son contrat dans le CRM.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setDetailModalOpen(false);
                    openConvertModal(selectedAppointment);
                  }}
                  className="w-full py-2.5 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs rounded-xl shadow-md shadow-emerald-500/20 active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer mt-1"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>Convertir ce prospect en client officiel</span>
                </button>
              </div>
            )}

            {/* GOOGLE CALENDAR & ICAL EXPORT */}
            <div className="p-3.5 rounded-2xl bg-neutral-900/90 border border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-inner">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0 shadow-2xs">
                  <Calendar className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-neutral-100 flex items-center gap-1.5">
                    <span>Synchroniser avec votre agenda</span>
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-blue-500/10 text-blue-400 font-normal border border-blue-500/20">
                      Google Calendar
                    </span>
                  </h4>
                  <p className="text-[10px] text-neutral-400">
                    L&apos;invitation est envoyée par e-mail. Vous pouvez aussi l&apos;ajouter manuellement ou la renvoyer.
                  </p>
                  <p className="text-[10px] text-blue-300/80 mt-0.5">
                    👥 Invités inclus : zidanesidahmed18@gmail.com, toufikzidane325@gmail.com
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={buildGoogleCalendarUrl({
                    title: selectedAppointment.title,
                    startTime: selectedAppointment.startTime,
                    endTime: selectedAppointment.endTime,
                    location: selectedAppointment.location,
                    description: selectedAppointment.notes,
                    targetName: selectedAppointment.prospect?.companyName || selectedAppointment.client?.companyName || null,
                    targetPhone: selectedAppointment.prospect?.phone || selectedAppointment.client?.phone || null,
                    targetEmail: selectedAppointment.prospect?.email || null,
                    assignedUserName: selectedAppointment.user?.name || null,
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md shadow-blue-600/20 transition-all cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Google Agenda</span>
                </a>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await sendAppointmentCalendarInviteAction(selectedAppointment.id);
                      setFeedbackMessage({
                        type: "success",
                        text: "Invitation Google Agenda envoyée.",
                      });
                    } catch (error) {
                      setFeedbackMessage({
                        type: "error",
                        text: error instanceof Error ? error.message : "L'invitation Google Agenda n'a pas pu être envoyée.",
                      });
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md shadow-blue-600/20 transition-all cursor-pointer"
                >
                  Envoyer l&apos;invitation
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadIcsFile({
                      title: selectedAppointment.title,
                      startTime: selectedAppointment.startTime,
                      endTime: selectedAppointment.endTime,
                      location: selectedAppointment.location,
                      description: selectedAppointment.notes,
                      targetName: selectedAppointment.prospect?.companyName || selectedAppointment.client?.companyName || null,
                      targetPhone: selectedAppointment.prospect?.phone || selectedAppointment.client?.phone || null,
                      targetEmail: selectedAppointment.prospect?.email || null,
                      assignedUserName: selectedAppointment.user?.name || null,
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white text-xs font-medium border border-neutral-700 transition-all cursor-pointer"
                  title="Télécharger fichier .ics standard pour Outlook ou Apple Calendar"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>.ics</span>
                </button>
              </div>
            </div>

            {showCalendarTasks && (
              <div className="p-4 rounded-2xl bg-neutral-950 border border-neutral-800 space-y-3">
                <div>
                  <h4 className="text-xs font-bold text-neutral-100">Ajouter une tâche</h4>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    La tâche est planifiée à la date de ce rendez-vous et apparaît aussi dans le calendrier des tâches.
                  </p>
                </div>
                {!selectedAppointment.client && (
                  <select
                    value={taskClientId}
                    onChange={(e) => setTaskClientId(e.target.value)}
                    className="w-full h-9 px-3 text-xs bg-neutral-900 border border-neutral-800 rounded-xl text-neutral-100"
                  >
                    <option value="">Choisir un client</option>
                    {clientsList.map((client) => (
                      <option key={client.id} value={client.id}>{client.companyName}</option>
                    ))}
                  </select>
                )}
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    placeholder="Titre de la tâche"
                    className="flex-1 h-9 px-3 text-xs bg-neutral-900 border border-neutral-800 rounded-xl text-neutral-100"
                  />
                  <Button size="sm" onClick={handleCreateTaskFromAppointment} disabled={taskSaving}>
                    {taskSaving ? "Ajout..." : "Ajouter la tâche"}
                  </Button>
                </div>
                <TaskAssigneePicker
                  users={salesUsers || []}
                  value={taskAssigneeIds}
                  onChange={setTaskAssigneeIds}
                  disabled={taskSaving}
                />
                {taskFeedback && <p className="text-[11px] text-cyan-300">{taskFeedback}</p>}
                {tasks.filter((task) => calendarTaskDate(task) === toLocalDateString(selectedAppointment.startTime) && (!selectedAppointment.client || task.clientId === selectedAppointment.client.id)).length > 0 && (
                  <div className="space-y-1">
                    {tasks
                      .filter((task) => calendarTaskDate(task) === toLocalDateString(selectedAppointment.startTime) && (!selectedAppointment.client || task.clientId === selectedAppointment.client.id))
                      .map((task) => (
                        <p key={task.id} className="text-[11px] text-neutral-300">• {task.title}</p>
                      ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-neutral-800">
              <button
                type="button"
                onClick={() => handleDeleteAppointment(selectedAppointment.id)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-rose-400 hover:text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 transition-all cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Supprimer ce rendez-vous</span>
              </button>
              <Button
                variant="outline"
                onClick={() => {
                  setDetailModalOpen(false);
                  setRemarksOpen(false);
                }}
              >
                Fermer
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={!!selectedTask}
        onClose={() => setSelectedTask(null)}
        title={selectedTask?.title || "Tâche"}
        description={selectedTask?.clientName || "Tâche du calendrier"}
      >
        {selectedTask && (
          <CalendarTaskDetails
            key={selectedTask.id}
            task={selectedTask}
            onDelete={() => {
              const id = selectedTask.id;
              setTasks((prev) => prev.filter((task) => task.id !== id));
              setSelectedTask((prev) => (prev?.id === id ? null : prev));
              router.refresh();
            }}
            onChange={(changes) => {
              setTasks((prev) => prev.map((task) => (task.id === selectedTask.id ? { ...task, ...changes } : task)));
              setSelectedTask((prev) => (prev && prev.id === selectedTask.id ? { ...prev, ...changes } : prev));
              router.refresh();
            }}
          />
        )}
      </Modal>

      {newCalendarTaskDate && calendarTaskDomains.length > 0 && (
        <CreateCalendarTask
          initialDate={newCalendarTaskDate}
          switcher={renderCreateChoices(newCalendarTaskDate, "task")}
          domains={calendarTaskDomains}
          clients={clientsList}
          users={salesUsers}
          onClose={() => setNewCalendarTaskDate(null)}
          onCreated={(date) => {
            setNewCalendarTaskDate(null);
            setCurrentDate(new Date(`${date}T12:00:00`));
            router.refresh();
          }}
        />
      )}

      {commercialDialog && canManageCommercialContacts && (
        <CalendarCommercialContactDialog
          initialDate={commercialDialog.date}
          contact={commercialDialog.contact}
          users={salesUsers}
          currentUserId={currentUserId}
          onClose={() => setCommercialDialog(null)}
          onSaved={(date) => {
            setCommercialDialog(null);
            setCurrentDate(new Date(`${date}T12:00:00`));
            getCalendarCommercialContacts()
              .then(setStoredCommercialContacts)
              .catch(() => {});
            router.refresh();
          }}
          switcher={commercialDialog.contact ? undefined : renderCreateChoices(commercialDialog.date, "contact")}
        />
      )}

      {/* MODAL 2: NOUVEAU RENDEZ-VOUS */}
      <Modal
        isOpen={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        title="Planifier un nouveau rendez-vous"
        description="Fixez une rencontre commerciale ou une séance de travail"
        maxWidth="lg"
      >
        {renderCreateChoices(form.date, "appointment")}
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <Input
            label="Objet du rendez-vous *"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="ex: Présentation Pack Gold — Vigie Voyages"
            required
          />

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="appointment-assignee" className="text-xs font-medium text-neutral-300">Collaborateur assigné *</label>
              <select
                id="appointment-assignee"
                value={form.assignedUserId}
                onChange={(e) => setForm({ ...form, assignedUserId: e.target.value })}
                className="w-full h-10 px-3 text-sm bg-neutral-900 border border-neutral-800 rounded-xl text-neutral-100"
                required
              >
                {salesUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} {u.id === currentUserId ? "(Moi)" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-neutral-300">Type de RDV</label>
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value as AppointmentType })}
                className="w-full h-10 px-3 text-sm bg-neutral-900 border border-neutral-800 rounded-xl text-neutral-100"
              >
                {Object.entries(APPOINTMENT_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
                <PenLine className="w-3.5 h-3.5 text-amber-400" />
                <span>Programmation manuelle (raccourcis)</span>
              </label>
              <span className="text-[10px] text-neutral-500">Remplit automatiquement le type et l'objet</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {MANUAL_APPOINTMENT_PRESETS.map((preset) => {
                const Icon = preset.icon;
                const active = form.type === preset.type;
                return (
                  <button
                    key={preset.type}
                    type="button"
                    onClick={() => applyManualAppointmentPreset(preset)}
                    className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left text-[11px] font-semibold transition-colors ${
                      active
                        ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                        : "bg-neutral-900 border-neutral-800 text-neutral-300 hover:border-amber-500/30 hover:text-amber-300"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-neutral-300">Type de contact</label>
            <select
              value={form.targetType}
              onChange={(e) => {
                const newType = e.target.value as "prospect" | "client";
                const defaultId = newType === "prospect" ? (prospectsList[0]?.id || "") : (clientsList[0]?.id || "");
                setForm({ ...form, targetType: newType, targetId: defaultId });
                setTargetSearchQuery("");
                setIsTargetDropdownOpen(false);
              }}
              className="w-full h-10 px-3 text-sm bg-neutral-900 border border-neutral-800 rounded-xl text-neutral-100"
            >
              <option value="prospect">Prospect</option>
              <option value="client">Client Officiel</option>
            </select>
          </div>

          <div className="space-y-1.5" ref={targetDropdownRef}>
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
                <Building className="w-3.5 h-3.5 text-blue-400" />
                <span>{form.targetType === "prospect" ? "Sélectionner le prospect *" : "Sélectionner le client *"}</span>
              </label>
              <span className="text-[11px] text-neutral-500">
                {form.targetType === "prospect"
                  ? `${availableProspectCount} prospects disponibles`
                  : `${clientsList.length} clients disponibles`}
              </span>
            </div>

            {/* Selected Target Card */}
            {selectedTarget && (
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-blue-600/10 border border-blue-500/30 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-blue-600/20 text-blue-400 flex items-center justify-center shrink-0 font-bold text-xs">
                    <Check className="w-3.5 h-3.5" />
                  </div>
                  <div className="truncate">
                    <div className="font-bold text-neutral-100 truncate flex items-center gap-2">
                      <span className="truncate">{selectedTarget.companyName}</span>
                      {(selectedTarget as any).sector && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-neutral-800 text-neutral-400 border border-neutral-700 shrink-0 font-normal">
                          {(selectedTarget as any).sector}
                        </span>
                      )}
                    </div>
                    {selectedTarget.phone && (
                      <div className="text-[11px] text-neutral-400 flex items-center gap-1 mt-0.5 font-mono">
                        <Phone className="w-3 h-3 text-emerald-400" />
                        <span>{selectedTarget.phone}</span>
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsTargetDropdownOpen((prev) => !prev);
                    setTargetSearchQuery("");
                  }}
                  className="text-xs text-blue-400 hover:text-blue-300 font-semibold px-2.5 py-1 rounded-lg hover:bg-blue-600/20 transition cursor-pointer shrink-0 ml-2"
                >
                  {isTargetDropdownOpen ? "Fermer recherche" : "🔍 Rechercher / Changer"}
                </button>
              </div>
            )}

            {/* Search Input & Dropdown Panel */}
            {(!selectedTarget || isTargetDropdownOpen) && (
              <div className="relative animate-in fade-in slide-in-from-top-1">
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-3 text-blue-400" />
                  <input
                    type="text"
                    value={targetSearchQuery}
                    onChange={(e) => {
                      setTargetSearchQuery(e.target.value);
                      setIsTargetDropdownOpen(true);
                    }}
                    onFocus={() => setIsTargetDropdownOpen(true)}
                    placeholder={
                      form.targetType === "prospect"
                        ? "🔍 Tapez pour chercher par nom ou téléphone (ex: AnyTime, 0542...)"
                        : "🔍 Tapez pour chercher un client par nom ou téléphone..."
                    }
                    className="w-full h-10 pl-9 pr-8 text-xs bg-neutral-900 border border-blue-500/50 rounded-xl text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-blue-500 transition"
                    autoFocus={isTargetDropdownOpen}
                  />
                  {targetSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setTargetSearchQuery("")}
                      className="absolute right-2.5 top-2.5 text-neutral-400 hover:text-neutral-200 cursor-pointer text-xs p-1"
                    >
                      ✕
                    </button>
                  )}
                </div>

                {/* Dropdown list */}
                <div className="mt-1 max-h-60 overflow-y-auto rounded-xl bg-neutral-900 border border-neutral-750 shadow-2xl divide-y divide-neutral-800">
                  <div className="p-2 bg-neutral-950/90 sticky top-0 flex items-center justify-between text-[11px] text-neutral-400 border-b border-neutral-800 z-10">
                    <span className="font-semibold text-neutral-300">
                      {filteredTargets.length} {form.targetType === "prospect" ? "prospect(s)" : "client(s)"} disponible(s)
                      {targetSearchQuery && ` pour "${targetSearchQuery}"`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsTargetDropdownOpen(false)}
                      className="text-neutral-400 hover:text-white cursor-pointer px-1 py-0.5 rounded hover:bg-neutral-800 text-[10px]"
                    >
                      Fermer ✕
                    </button>
                  </div>

                  {filteredTargets.length === 0 ? (
                    <div className="p-4 text-center text-xs text-neutral-500">
                      Aucun {form.targetType === "prospect" ? "prospect" : "client"} trouvé pour « {targetSearchQuery} »
                    </div>
                  ) : (
                    filteredTargets.map((item) => {
                      const isSelected = item.id === form.targetId;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setForm((prev) => ({
                              ...prev,
                              targetId: item.id,
                              title: prev.title ? prev.title : `RDV Commercial — ${item.companyName}`,
                            }));
                            setIsTargetDropdownOpen(false);
                            setTargetSearchQuery("");
                          }}
                          className={`w-full p-2.5 text-left transition flex items-center justify-between cursor-pointer hover:bg-neutral-800/80 ${
                            isSelected ? "bg-blue-600/15 border-l-2 border-blue-500" : ""
                          }`}
                        >
                          <div className="truncate pr-2">
                            <div className="font-semibold text-xs text-neutral-100 flex items-center gap-2">
                              <span className="truncate">{item.companyName}</span>
                              {(item as any).sector && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-neutral-800 text-neutral-400 border border-neutral-700 font-normal shrink-0">
                                  {(item as any).sector}
                                </span>
                              )}
                            </div>
                            {item.phone && (
                              <div className="text-[11px] text-neutral-400 flex items-center gap-1 mt-0.5 font-mono">
                                <Phone className="w-3 h-3 text-emerald-500" />
                                <span>{item.phone}</span>
                              </div>
                            )}
                          </div>

                          {isSelected ? (
                            <span className="text-blue-400 font-bold text-xs shrink-0 flex items-center gap-1">
                              <Check className="w-3.5 h-3.5" />
                              <span>Sélectionné</span>
                            </span>
                          ) : (
                            <span className="text-neutral-500 text-xs hover:text-blue-400 shrink-0">
                              Choisir →
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* Hidden native input for form validation */}
            <input type="hidden" name="targetId" value={form.targetId} required />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <Input
              label="Date *"
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              required
            />
            <Input
              label="Heure début *"
              type="time"
              value={form.startTime}
              onChange={(e) => setForm({ ...form, startTime: e.target.value })}
              required
            />
            <Input
              label="Heure fin *"
              type="time"
              value={form.endTime}
              onChange={(e) => setForm({ ...form, endTime: e.target.value })}
              required
            />
          </div>

          <Input
            label="Lieu / Lien visio"
            value={form.location}
            onChange={(e) => setForm({ ...form, location: e.target.value })}
            placeholder="Bureau client, Agence Vectora Digital, Google Meet..."
          />

          <Input
            label="Notes & Préparation"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="Contrat à signer, portfolio à présenter..."
          />

          {/* Option Synchronisation Google Calendar */}
          <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-blue-600/20 text-blue-400 flex items-center justify-center shrink-0">
                <Calendar className="w-4 h-4 text-blue-400" />
              </div>
              <div>
                <span className="text-xs font-bold text-neutral-100 block">
                  Ajouter à Google Agenda (Google Calendar)
                </span>
                <span className="text-[11px] text-neutral-400 block">
                  Dès la confirmation, l&apos;invitation est envoyée par e-mail pour apparaître dans Google Agenda.
                </span>
                <span className="text-[10px] text-blue-300/80 block mt-0.5">
                  👥 Invités automatiques : zidanesidahmed18@gmail.com, toufikzidane325@gmail.com
                </span>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-neutral-800">
            <Button type="button" variant="outline" onClick={() => setNewModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" isLoading={isLoading} className="bg-purple-600 hover:bg-purple-500">
              Confirmer le RDV
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL 3: CONVERTIR PROSPECT EN CLIENT (SECTION RENDEZ-VOUS) */}
      <Modal
        isOpen={convertModalOpen}
        onClose={() => setConvertModalOpen(false)}
        title={`Signature & Conversion Client : ${selectedAppointment?.prospect?.companyName}`}
        description="Officialisez ce prospect en client actif en choisissant son pack d'accompagnement digital"
        maxWidth="3xl"
      >
        <form onSubmit={handleConvertSubmit} className="space-y-4">
          {/* SÉLECTEUR DE PACKS DIGITAUX */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-neutral-200">
                Pack / Offre Commerciale *
              </label>
              <span className="text-[11px] text-neutral-400">
                Sélectionnez l'offre convenue lors du RDV
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {(["STARTER", "SILVER", "GOLD", "CUSTOM"] as (keyof typeof OFFER_DETAILS)[]).map((key) => {
                const pack = OFFER_DETAILS[key];
                const isSelected = convertForm.offerType === key;

                return (
                  <div
                    key={key}
                    onClick={() => handleConvertOfferSelect(key as OfferType)}
                    className={`p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                      isSelected
                        ? `${pack.theme.activeBg} ${pack.theme.border} ring-2 ring-blue-500/40 shadow-lg`
                        : "bg-neutral-900/60 border-neutral-800 hover:border-neutral-700 hover:bg-neutral-850"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="font-bold text-xs text-neutral-100">{pack.name}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 text-blue-400 shrink-0" />}
                      </div>
                      <p className="text-[10px] text-neutral-400 line-clamp-1">{pack.tagline}</p>
                    </div>

                    <div className="mt-2.5 pt-2 border-t border-neutral-800/80">
                      <div className="font-bold text-xs text-neutral-100">
                        {pack.monthlyPrice > 0 ? (
                          <>
                            {pack.monthlyPrice.toLocaleString("fr-FR")}{" "}
                            <span className="text-[10px] text-emerald-400 font-normal">DA/m</span>
                          </>
                        ) : (
                          <span className="text-purple-400 text-[11px]">Sur mesure</span>
                        )}
                      </div>
                      <span className="text-[10px] text-neutral-500 block truncate">
                        {pack.views}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* OPTION SITE VITRINE (+2 000 DA) - UNIQUEMENT POUR SILVER ET GOLD */}
          {OFFER_DETAILS[convertForm.offerType as keyof typeof OFFER_DETAILS]?.canAddWebsiteOption ? (
            <div
              onClick={() => handleConvertWebsiteToggle(!convertForm.hasWebsite)}
              className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                convertForm.hasWebsite
                  ? "bg-emerald-950/30 border-emerald-500/50 shadow-sm"
                  : "bg-neutral-950/60 border-neutral-800 hover:border-neutral-700"
              }`}
            >
              <div className="flex items-center gap-3">
                <div
                  className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${
                    convertForm.hasWebsite
                      ? "bg-emerald-500 border-emerald-400 text-neutral-950 font-bold"
                      : "border-neutral-700 bg-neutral-900"
                  }`}
                >
                  {convertForm.hasWebsite && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </div>

                <div>
                  <div className="flex items-center gap-2">
                    <Globe className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-xs font-bold text-neutral-100">
                      Ajouter l'option Site Vitrine
                    </span>
                    <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                      +{(OFFER_DETAILS[convertForm.offerType as keyof typeof OFFER_DETAILS]?.websiteOptionPrice || 0).toLocaleString("fr-FR")} DA / mois
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    Création et hébergement d'un site web vitrine dédié pour valoriser l'établissement.
                  </p>
                </div>
              </div>

              <span className={`text-xs font-bold font-mono shrink-0 ${convertForm.hasWebsite ? "text-emerald-400" : "text-neutral-500"}`}>
                {convertForm.hasWebsite ? `+ ${(OFFER_DETAILS[convertForm.offerType as keyof typeof OFFER_DETAILS]?.websiteOptionPrice || 0).toLocaleString("fr-FR")} DA` : "+ 0 DA"}
              </span>
            </div>
          ) : OFFER_DETAILS[convertForm.offerType as keyof typeof OFFER_DETAILS]?.hasWebsiteIncluded ? (
            <div className="p-2.5 rounded-xl bg-blue-950/20 border border-blue-500/30 flex items-center gap-2 text-xs text-blue-300">
              <Check className="w-4 h-4 text-blue-400 shrink-0" />
              <span>
                <strong>Site web professionnel inclus :</strong> Ce service est déjà compris dans {OFFER_DETAILS[convertForm.offerType as keyof typeof OFFER_DETAILS]?.name} à {(OFFER_DETAILS[convertForm.offerType as keyof typeof OFFER_DETAILS]?.monthlyPrice || 0).toLocaleString("fr-FR")} DA / mois.
              </span>
            </div>
          ) : null}

          {/* DÉTAIL DES LIVRABLES DU PACK */}
          {convertForm.offerType === "CUSTOM" ? (
            <CustomOfferConfigurator
              durationMonths={convertForm.durationMonths}
              onCalculationChange={handleCustomCalculationChange}
            />
          ) : (
            <div className="p-3 bg-neutral-950/60 border border-neutral-800 rounded-xl space-y-1.5">
              <span className="text-[11px] font-semibold text-neutral-400">
                Inclus dans le {OFFER_DETAILS[convertForm.offerType as keyof typeof OFFER_DETAILS]?.name} :
              </span>
              <div className="flex flex-wrap gap-1.5">
                {OFFER_DETAILS[convertForm.offerType as keyof typeof OFFER_DETAILS]?.features.map((feat, idx) => (
                  <span
                    key={idx}
                    className="px-2 py-0.5 rounded-md bg-neutral-900 border border-neutral-800 text-[10px] text-neutral-300 font-medium flex items-center gap-1"
                  >
                    <span className="text-blue-400">•</span>
                    <span>{feat}</span>
                  </span>
                ))}
                {convertForm.hasWebsite && OFFER_DETAILS[convertForm.offerType as keyof typeof OFFER_DETAILS]?.canAddWebsiteOption && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[10px] text-emerald-300 font-bold flex items-center gap-1">
                    <Globe className="w-2.5 h-2.5 text-emerald-400" />
                    <span>Site vitrine professionnel inclus (+{(OFFER_DETAILS[convertForm.offerType as keyof typeof OFFER_DETAILS]?.websiteOptionPrice || 0).toLocaleString("fr-FR")} DA)</span>
                  </span>
                )}
              </div>
            </div>
          )}

          {/* CONDITIONS FINANCIÈRES & DURÉE */}
          <div className="p-3.5 bg-neutral-900/80 border border-neutral-800 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-neutral-200 flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-emerald-400" />
                <span>Modalités de Contrat & Paiement</span>
              </span>
              <span className="text-[11px] text-neutral-400">
                Total calculé :{" "}
                <strong className="text-emerald-400 text-sm font-bold">
                  {formatCurrency(convertForm.contractValue)}
                </strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input
                label="Forfait Mensuel (DA / mois) *"
                type="number"
                value={convertForm.monthlyFee}
                onChange={(e) => handleConvertMonthlyFeeChange(Number(e.target.value))}
                required
              />

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-neutral-300">Durée d'engagement</label>
                <select
                  value={convertForm.durationMonths}
                  onChange={(e) => handleConvertDurationChange(Number(e.target.value))}
                  className="w-full h-10 px-3 text-xs bg-neutral-950 border border-neutral-800 rounded-xl text-neutral-100 focus:outline-none focus:border-blue-500"
                >
                  <option value={1}>1 mois (Sans engagement)</option>
                  <option value={3}>3 mois (Trimestriel)</option>
                  <option value={6}>6 mois (Semestriel)</option>
                  <option value={12}>12 mois (1 an annuel)</option>
                  <option value={24}>24 mois (2 ans)</option>
                </select>
              </div>

              <Input
                label="Valeur Totale Contrat (DA) *"
                type="number"
                value={convertForm.contractValue}
                onChange={(e) =>
                  setConvertForm({ ...convertForm, contractValue: Number(e.target.value) })
                }
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Date de début"
                type="date"
                value={convertForm.contractStart}
                onChange={(e) => {
                  const val = e.target.value;
                  setConvertForm({
                    ...convertForm,
                    contractStart: val,
                    contractEnd: calculateEndDate(val, convertForm.durationMonths),
                  });
                }}
              />
              <Input
                label="Date de fin estimée"
                type="date"
                value={convertForm.contractEnd}
                onChange={(e) => setConvertForm({ ...convertForm, contractEnd: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-neutral-200">
                Remarques & Notes du Dossier (Synchronisé)
              </label>
              <span className="text-[10px] text-emerald-400 font-semibold">
                ✓ Remarque préalable & devis synchronisés
              </span>
            </div>
            <textarea
              rows={4}
              value={convertForm.notes}
              onChange={(e) => setConvertForm({ ...convertForm, notes: e.target.value })}
              placeholder="Remarques préalables du prospect, détails du devis, spécifications..."
              className="w-full p-2.5 text-xs bg-neutral-900 border border-neutral-800 rounded-xl text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-blue-500 transition-colors"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-neutral-800">
            <Button type="button" variant="outline" onClick={() => setConvertModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" isLoading={isLoading} className="bg-emerald-600 hover:bg-emerald-500 shadow-md shadow-emerald-600/20">
              Valider la Signature & Convertir
            </Button>
          </div>
        </form>
      </Modal>

      <RemarksSidebar
        open={remarksOpen && detailModalOpen && Boolean(selectedAppointment)}
        recordName={
          selectedAppointment?.client?.companyName ||
          selectedAppointment?.prospect?.companyName ||
          selectedAppointment?.title ||
          "Rendez-vous"
        }
        value={selectedAppointment?.notes}
        prospectId={selectedAppointment?.prospect?.id}
        onClose={() => setRemarksOpen(false)}
        onSave={async (next) => {
          if (!selectedAppointment) return;
          const res = await updateAppointmentRemarksAction(selectedAppointment.id, next);
          setSelectedAppointment((prev) => (prev ? { ...prev, notes: res.notes } : prev));
          setAppointments((prev) =>
            prev.map((appointment) =>
              appointment.id === selectedAppointment.id ? { ...appointment, notes: res.notes } : appointment
            )
          );
        }}
      />

    </div>
  );
}
