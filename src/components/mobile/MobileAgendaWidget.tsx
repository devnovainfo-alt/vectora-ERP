"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, ChevronRight, RefreshCw, Scan, Smartphone, X } from "lucide-react";
import {
  addDays,
  algeriaToday,
  cacheEntryKey,
  clearMobileWidget,
  dropOtherWidgetCache,
  formatDay,
  formatSync,
  hasNativeWidget,
  isNativeMobile,
  mobilePlatform,
  nativeWidget,
  readWidgetCache,
  readWidgetPrefs,
  removeWidgetCacheEntries,
  safeWidgetPath,
  shiftMonth,
  writeWidgetCache,
  writeWidgetPrefs,
  MOBILE_WIDGET_CLEARED,
  type CalendarItem,
  type Kind,
  type Scope,
  type TodayTask,
  type WidgetData,
  type WidgetTab,
} from "@/lib/mobileWidget";
import styles from "./MobileAgendaWidget.module.css";
import { MobileWidgetScalePanel, useMobileWidgetScale } from "./MobileWidgetScale";

const kinds: Record<Kind, { label: string; color: string }> = {
  task: { label: "Tâche", color: "#2563eb" },
  appointment: { label: "Rendez-vous", color: "#7c3aed" },
  reminder: { label: "Rappel commercial", color: "#b45309" },
};

class AuthError extends Error {}

async function request(url: string, init?: RequestInit) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, {
      ...init,
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    });
    if (response.status === 401 || response.redirected) throw new AuthError();
    let body: any = null;
    try {
      body = await response.json();
    } catch {
      if (response.ok) throw new Error("Réponse inattendue du serveur ERP.");
    }
    return { status: response.status, ok: response.ok, body };
  } finally {
    window.clearTimeout(timer);
  }
}

function calendarOverdue(item: CalendarItem, today: string) {
  return !item.done && item.kind !== "appointment" && item.date < today;
}

function taskOverdue(item: TodayTask, today: string) {
  return !item.done && !item.noDueDate && item.date < today;
}

function timeLabel(item: CalendarItem) {
  if (!item.time) return "Journée";
  return item.endTime ? `${item.time} – ${item.endTime}` : item.time;
}

function Detail({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return (
    <div className={styles.detail}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function TaskToggle({
  item,
  detailed,
  disabled,
  changing,
  onToggle,
}: {
  item: TodayTask;
  detailed: boolean;
  disabled: boolean;
  changing: boolean;
  onToggle: (id: string, done: boolean, title: string) => Promise<void>;
}) {
  const label = item.done ? `Rouvrir : ${item.title}` : `Terminer : ${item.title}`;
  return (
    <button
      type="button"
      className={detailed ? styles.primary : `${styles.check} ${item.done ? styles.checked : ""}`}
      aria-label={label}
      title={item.canChange ? label : "Cette tâche ne peut pas être modifiée depuis le widget."}
      disabled={disabled}
      onClick={() => void onToggle(item.id, !item.done, item.title)}
    >
      {detailed
        ? changing
          ? "Enregistrement…"
          : item.done
            ? "Rouvrir la tâche"
            : "Marquer comme terminée"
        : item.done
          ? <Check size={16} strokeWidth={3} />
          : changing
            ? "…"
            : null}
    </button>
  );
}

export function MobileAgendaWidget({
  onClose,
  initialTab,
  userId,
}: {
  onClose: () => void;
  initialTab?: WidgetTab;
  userId?: string;
}) {
  const router = useRouter();
  const [prefs] = useState(() => readWidgetPrefs());
  const [today, setToday] = useState(algeriaToday);
  const [tab, setTab] = useState<WidgetTab>(initialTab || prefs.tab);
  const [month, setMonth] = useState(() => algeriaToday().slice(0, 7));
  const [selected, setSelected] = useState(algeriaToday);
  const [scope, setScope] = useState<Scope>(prefs.scope);
  const [taskScope, setTaskScope] = useState<Scope>(prefs.taskScope);
  const [filter, setFilter] = useState<"all" | Kind>("all");
  const [view, setView] = useState<"day" | "upcoming" | "overdue">("day");
  const [taskView, setTaskView] = useState<"today" | "overdue" | "done">("today");
  const [detailId, setDetailId] = useState("");
  const [showHome, setShowHome] = useState(false);
  const key = cacheEntryKey(month, scope, taskScope);
  const [state, setState] = useState<{
    key: string;
    data: WidgetData | null;
    offline: boolean;
    expired: boolean;
  }>({ key, data: null, offline: false, expired: false });
  const [syncing, setSyncing] = useState(true);
  const [changing, setChanging] = useState("");
  const [message, setMessage] = useState("");
  const [undo, setUndo] = useState<{ id: string; title: string; scope: Scope } | null>(null);

  const generation = useRef(0);
  const inFlight = useRef(false);
  const pending = useRef(false);
  const changingRef = useRef(false);
  const identity = useRef<string>(userId || "");
  const accessRef = useRef("");
  const syncRef = useRef<() => Promise<void>>(async () => {});
  const previousToday = useRef(today);
  const bodyRef = useRef<HTMLDivElement>(null);

  const data = state.key === key ? state.data : null;
  const offline = state.key === key && state.offline;
  const expired = state.expired;

  const endSession = useCallback(() => {
    generation.current++;
    clearMobileWidget();
    setUndo(null);
    setDetailId("");
    setState({ key, data: null, offline: false, expired: true });
    setSyncing(false);
  }, [key]);

  const sync = useCallback(async () => {
    if (changingRef.current) {
      pending.current = true;
      return;
    }
    if (inFlight.current) {
      pending.current = true;
      return;
    }
    inFlight.current = true;
    const current = generation.current;
    setSyncing(true);
    try {
      const url = `/api/mobile/widget?month=${encodeURIComponent(month)}&scope=${scope}&taskScope=${taskScope}`;
      const result = await request(url);
      if (current !== generation.current) return;
      if (result.status === 403) throw new AuthError();
      if (!result.ok) throw new Error("Synchronisation momentanément indisponible.");
      const next = result.body as WidgetData;
      if (!next?.user?.id || !Array.isArray(next.calendar?.items) || !Array.isArray(next.tasks?.items)) {
        throw new Error("Réponse inattendue du serveur ERP.");
      }
      if (userId && next.user.id !== userId) throw new AuthError();
      if (
        (identity.current && identity.current !== next.user.id) ||
        (accessRef.current && accessRef.current !== next.access)
      ) {
        setUndo(null);
        setDetailId("");
        setMessage("");
      }
      identity.current = next.user.id;
      accessRef.current = next.access;
      dropOtherWidgetCache(next);
      writeWidgetCache(key, next);
      setState({ key, data: next, offline: false, expired: false });
    } catch (error) {
      if (current !== generation.current) return;
      if (error instanceof AuthError) {
        endSession();
      } else {
        setState((previous) => {
          const cached = readWidgetCache(key, identity.current || undefined);
          const existing = previous.key === key ? previous.data : null;
          const validExisting =
            existing && existing.expiresAt > Date.now() ? existing : null;
          return { key, data: cached || validExisting, offline: true, expired: previous.expired };
        });
      }
    } finally {
      inFlight.current = false;
      if (pending.current && !changingRef.current) {
        pending.current = false;
        void syncRef.current();
      } else {
        setSyncing(false);
      }
    }
  }, [endSession, key, month, scope, taskScope, userId]);

  useEffect(() => {
    syncRef.current = sync;
  }, [sync]);

  useEffect(() => {
    const requests = generation;
    requests.current++;
    const timer = window.setTimeout(() => {
      if (inFlight.current) pending.current = true;
      else void sync();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      requests.current++;
    };
  }, [sync]);

  useEffect(() => {
    writeWidgetPrefs({ tab, scope, taskScope });
  }, [tab, scope, taskScope]);

  useEffect(() => {
    const refresh = () => {
      const now = algeriaToday();
      if (now !== previousToday.current) {
        const old = previousToday.current;
        previousToday.current = now;
        setToday(now);
        setSelected((value) => (value === old ? now : value));
        setMonth((value) => (value === old.slice(0, 7) ? now.slice(0, 7) : value));
      }
      void syncRef.current();
    };
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const goOffline = () => {
      setState((previous) => ({
        ...previous,
        key,
        data: previous.key === key ? previous.data || readWidgetCache(key, identity.current || undefined) : readWidgetCache(key, identity.current || undefined),
        offline: true,
      }));
    };
    const cleared = () => {
      generation.current++;
      setUndo(null);
      setDetailId("");
      setState({ key, data: null, offline: false, expired: true });
    };
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, offline ? 15000 : 60000);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", goOffline);
    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener(MOBILE_WIDGET_CLEARED, cleared);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("focus", visible);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener(MOBILE_WIDGET_CLEARED, cleared);
    };
  }, [key, offline]);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [tab, detailId, showHome]);

  function resetDetails() {
    setDetailId("");
    setMessage("");
  }

  function moveMonth(delta: number) {
    const next = shiftMonth(month, delta);
    const year = Number(next.slice(0, 4));
    if (year < 2000 || year > 2100) return;
    setMonth(next);
    setSelected(next === today.slice(0, 7) ? today : `${next}-01`);
    setView("day");
    resetDetails();
  }

  function goToday() {
    setMonth(today.slice(0, 7));
    setSelected(today);
    setView("day");
    resetDetails();
  }

  function changeScope(value: Scope) {
    if (changingRef.current) return;
    if (tab === "tasks") {
      setTaskScope(value);
      setUndo(null);
    } else setScope(value);
    resetDetails();
    void nativeWidget("sync", {
      scope: tab === "tasks" ? scope : value,
      taskScope: tab === "tasks" ? value : taskScope,
    });
  }

  async function changeTask(id: string, done: boolean, title: string, requestedScope: Scope = taskScope) {
    if (!data || offline || changingRef.current) return;
    changingRef.current = true;
    generation.current++;
    const current = generation.current;
    setChanging(id);
    setMessage("");
    try {
      const result = await request("/api/desktop/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, done, scope: requestedScope, userId: data.user.id }),
      });
      if (current !== generation.current) return;
      if (result.ok) {
        const updated: WidgetData = {
          ...data,
          calendar: {
            ...data.calendar,
            items: data.calendar.items.map((item) =>
              item.id === `task:${id}`
                ? { ...item, done, status: done ? "Terminé" : "À faire" }
                : item
            ),
          },
          tasks: {
            ...data.tasks,
            items: data.tasks.items
              .filter((item) => !(item.id === id && done && item.date !== today))
              .map((item) =>
                item.id === id ? { ...item, done, status: done ? "Terminée" : "À faire" } : item
              ),
          },
        };
        // Other cached months may contain the same task.
        removeWidgetCacheEntries();
        writeWidgetCache(key, updated);
        setState({ key, data: updated, offline: false, expired: false });
        setUndo(done ? { id, title, scope: requestedScope } : null);
        void nativeWidget("sync");
      } else {
        setMessage(result.body?.error || "Impossible de modifier la tâche. Réessayez.");
        if (result.status === 403 || result.status === 409) setUndo(null);
        if (result.status === 409) {
          removeWidgetCacheEntries();
          setState({ key, data: null, offline: false, expired: false });
        }
      }
    } catch (error) {
      if (error instanceof AuthError) {
        endSession();
        return;
      }
      setMessage("La modification n'a pas pu être confirmée. Vérifiez votre connexion et actualisez les tâches.");
      setState((previous) => ({ ...previous, offline: true }));
    } finally {
      changingRef.current = false;
      setChanging("");
    }
    if (inFlight.current) pending.current = true;
    else void syncRef.current();
  }

  function openErp(path: string) {
    onClose();
    router.push(safeWidgetPath(path));
  }

  const filtered = (data?.calendar.items || []).filter((item) => filter === "all" || item.kind === filter);
  const overdueCalendar = filtered.filter((item) => calendarOverdue(item, today));
  const shownCalendar =
    view === "upcoming"
      ? filtered.filter((item) => !item.done && item.date >= today && item.date <= addDays(today, 30))
      : view === "overdue"
        ? overdueCalendar
        : filtered.filter((item) => item.date === selected);

  const first = `${month}-01`;
  const offset = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7;
  const monthDays = Number(addDays(`${shiftMonth(month, 1)}-01`, -1).slice(8, 10));
  const days = Array.from({ length: Math.ceil((offset + monthDays) / 7) * 7 }, (_, index) =>
    addDays(first, index - offset)
  );
  const byDay = new Map<string, CalendarItem[]>();
  for (const item of filtered) {
    const list = byDay.get(item.date);
    if (list) list.push(item);
    else byDay.set(item.date, [item]);
  }

  const tasks = data?.tasks.items || [];
  const todayTasks = tasks.filter((item) => item.date === today);
  const remaining = todayTasks.filter((item) => !item.done);
  const completed = todayTasks.filter((item) => item.done);
  const overdueTasks = tasks.filter((item) => taskOverdue(item, today));
  const shownTasks = taskView === "overdue" ? overdueTasks : taskView === "done" ? completed : remaining;

  const calendarDetail = tab === "calendar" ? data?.calendar.items.find((item) => item.id === detailId) : undefined;
  const taskDetail = tab === "tasks" ? tasks.find((item) => item.id === detailId) : undefined;

  const activeScope = tab === "tasks" ? taskScope : scope;
  const scopeSelect = (
    <select
      className={styles.select}
      aria-label={tab === "tasks" ? "Choisir les tâches affichées" : "Choisir les éléments affichés"}
      value={activeScope}
      disabled={Boolean(changing)}
      onChange={(event) => changeScope(event.target.value as Scope)}
    >
      <option value="mine">{tab === "tasks" ? "Mes tâches" : "Mes éléments"}</option>
      <option value="all">Équipe — éléments autorisés</option>
    </select>
  );

  function taskWhen(item: TodayTask) {
    if (item.noDueDate) return "Sans échéance";
    if (item.date === today) return item.time || "Aujourd'hui";
    return `${item.date.slice(8, 10)}/${item.date.slice(5, 7)}/${item.date.slice(0, 4)}${item.time ? ` · ${item.time}` : ""}`;
  }

  function priorityColor(priority: string) {
    if (priority === "URGENT") return "#dc2626";
    if (priority === "HIGH") return "#b45309";
    if (priority === "LOW") return "#64748b";
    return "#2563eb";
  }

  function taskToggle(item: TodayTask, detailed = false) {
    return (
      <TaskToggle
        item={item}
        detailed={detailed}
        disabled={!item.canChange || offline || Boolean(changing)}
        changing={changing === item.id}
        onToggle={changeTask}
      />
    );
  }

  async function pinWidget() {
    const result = await nativeWidget("pin");
    if (!result?.requested) {
      setMessage("Appuyez longuement sur l'écran d'accueil de votre téléphone, puis ouvrez la liste des widgets.");
    }
  }

  const platform = mobilePlatform();
  const native = hasNativeWidget();
  const { widget: widgetScale, containerStyle: scaleContainer } = useMobileWidgetScale();
  const [showScale, setShowScale] = useState(false);
  const scaleId = useId();

  return (
    <section
      className={styles.widget}
      aria-label="Widget agenda et tâches"
      style={scaleContainer ? {
        zoom: widgetScale / 100,
        width: `calc(100vw / ${widgetScale / 100})`,
        maxWidth: `calc(480px / ${widgetScale / 100})`,
        height: `calc(100dvh / ${widgetScale / 100})`,
        maxHeight: `calc(100dvh / ${widgetScale / 100})`,
        flexShrink: 0,
      } : undefined}
    >
      <header className={styles.header}>
        <div>
          <div className={styles.brand}>VECTORA DIGITAL</div>
          <h2>Mon agenda</h2>
        </div>
        <div className={styles.headerActions}>
          <button
            type="button"
            aria-label="Ajouter à l'écran d'accueil"
            title="Ajouter à l'écran d'accueil"
            aria-expanded={showHome}
            onClick={() => {
              setShowHome((value) => !value);
              setMessage("");
            }}
          >
            <Smartphone size={20} />
          </button>
          <button type="button" aria-label="Fermer le widget" title="Fermer le widget" onClick={onClose}>
            <X size={22} />
          </button>
        </div>
      </header>

      <div className={styles.tabs} role="tablist" aria-label="Affichage du widget">
        {(["calendar", "tasks"] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={tab === value ? styles.activeTab : ""}
            onClick={() => {
              setTab(value);
              setShowHome(false);
              resetDetails();
            }}
          >
            {value === "calendar" ? "Calendrier" : "Tâches du jour"}
          </button>
        ))}
      </div>

      <div className={styles.body} ref={bodyRef}>
        {expired ? (
          <div className={styles.empty}>
            <strong>Connexion requise</strong>
            <p>Votre session a expiré ou votre compte a changé. Veuillez vous reconnecter.</p>
            <a className={styles.primary} href="/login">Se connecter</a>
          </div>
        ) : showHome ? (
          <div className={styles.card}>
            <h3 className={styles.sectionTitle}>Widget sur l&apos;écran d&apos;accueil</h3>
            {native && platform === "android" ? (
              <button type="button" className={styles.primary} onClick={() => void pinWidget()}>
                Ajouter à l&apos;écran d&apos;accueil
              </button>
            ) : null}
            {platform === "ios" ? (
              <ol className={styles.instructions}>
                <li>Appuyez longuement sur une zone libre de l&apos;écran d&apos;accueil de l&apos;iPhone ou de l&apos;iPad.</li>
                <li>Touchez <strong>Modifier</strong>, puis <strong>Ajouter un widget</strong>, ou le bouton <strong>+</strong>.</li>
                <li>Recherchez <strong>Vectora ERP</strong> et ajoutez <strong>Vectora Agenda</strong>.</li>
              </ol>
            ) : (
              <ol className={styles.instructions}>
                <li>Appuyez longuement sur une zone libre de l&apos;écran d&apos;accueil de votre téléphone.</li>
                <li>Touchez <strong>Widgets</strong>.</li>
                <li>Recherchez <strong>Vectora ERP</strong> et ajoutez <strong>Vectora Agenda</strong>.</li>
              </ol>
            )}
            {!native ? (
              <p className={styles.muted}>
                {isNativeMobile()
                  ? "Le widget de l'écran d'accueil nécessite la nouvelle version de l'application mobile. Le widget actuel reste disponible dans l'application."
                  : "Le widget de l'écran d'accueil est disponible avec l'application mobile Vectora ERP. Vous pouvez utiliser ce widget directement dans votre navigateur."}
              </p>
            ) : null}
            {message ? <p className={styles.warning}>{message}</p> : null}
            <button type="button" className={styles.secondary} onClick={() => setShowHome(false)}>
              Retour à l&apos;agenda
            </button>
          </div>
        ) : (
          <>
            {offline ? (
              <div className={styles.warning} role="status">
                {data
                  ? `Hors connexion. Dernières données synchronisées : ${formatSync(data.syncedAt)}. ${tab === "tasks" ? "Reconnectez-vous pour modifier les tâches." : "Nouvelle tentative automatique."}`
                  : "Hors connexion. Ces données ne sont pas disponibles sur ce téléphone. Nouvelle tentative automatique."}
              </div>
            ) : null}
            {message ? <div className={styles.error} role="alert">{message}</div> : null}
            {data && (tab === "calendar" ? data.calendar.truncated : data.tasks.truncated) ? (
              <div className={styles.warning}>Affichage limité aux premiers éléments. Ouvrez l&apos;ERP pour tout consulter.</div>
            ) : null}
            {undo && tab === "tasks" ? (
              <div className={styles.undo}>
                <span>Terminée : {undo.title}</span>
                <button
                  type="button"
                  disabled={offline || Boolean(changing)}
                  onClick={() => void changeTask(undo.id, false, undo.title, undo.scope)}
                >
                  Annuler
                </button>
              </div>
            ) : null}

            {calendarDetail ? (
              <div className={styles.card}>
                <button type="button" className={styles.secondary} onClick={() => setDetailId("")}>
                  ‹ Retour au calendrier
                </button>
                <p style={{ color: kinds[calendarDetail.kind].color, marginTop: 16, fontWeight: 600 }}>
                  {kinds[calendarDetail.kind].label}
                </p>
                <h3 className={styles.detailTitle}>{calendarDetail.title}</h3>
                <dl>
                  <Detail
                    label="Date"
                    value={`${formatDay(calendarDetail.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · ${timeLabel(calendarDetail)}`}
                  />
                  <Detail
                    label="Statut"
                    value={calendarDetail.status + (calendarOverdue(calendarDetail, today) ? " · En retard" : "")}
                  />
                  <Detail label="Informations" value={calendarDetail.subtitle} />
                  <Detail label="Responsable" value={calendarDetail.assignee} />
                  <Detail label="Lieu" value={calendarDetail.location} />
                  <Detail label="Téléphone" value={calendarDetail.phone} />
                  <Detail label="Notes" value={calendarDetail.notes} />
                </dl>
                <button type="button" className={styles.primary} onClick={() => openErp(calendarDetail.path)}>
                  Ouvrir dans Vectora ERP
                </button>
              </div>
            ) : taskDetail ? (
              <div className={styles.card}>
                <button type="button" className={styles.secondary} onClick={() => setDetailId("")}>
                  ‹ Retour aux tâches
                </button>
                <h3 className={styles.detailTitle}>{taskDetail.title}</h3>
                <dl>
                  <Detail label="Priorité" value={taskDetail.priorityLabel} />
                  <Detail label="Échéance" value={taskWhen(taskDetail)} />
                  <Detail
                    label="Statut"
                    value={taskDetail.status + (taskOverdue(taskDetail, today) ? " · En retard" : "")}
                  />
                  <Detail label="Client ou projet" value={taskDetail.project} />
                  <Detail label="Responsable" value={taskDetail.assignee} />
                  <Detail label="Notes" value={taskDetail.notes} />
                </dl>
                <div className={styles.stack}>
                  {taskDetail.canChange ? taskToggle(taskDetail, true) : null}
                  <button type="button" className={styles.secondary} onClick={() => openErp(taskDetail.path)}>
                    Ouvrir dans Vectora ERP
                  </button>
                </div>
              </div>
            ) : tab === "calendar" ? (
              <>
                <div className={styles.card}>
                  <div className={styles.monthNav}>
                    <button type="button" aria-label="Mois précédent" onClick={() => moveMonth(-1)}>
                      <ChevronLeft size={20} />
                    </button>
                    <h3>{formatDay(first, { month: "long", year: "numeric" })}</h3>
                    <button type="button" aria-label="Mois suivant" onClick={() => moveMonth(1)}>
                      <ChevronRight size={20} />
                    </button>
                    <button type="button" className={styles.todayButton} onClick={goToday}>
                      Aujourd&apos;hui
                    </button>
                  </div>
                  <div className={styles.days}>
                    {["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"].map((day) => (
                      <span key={day} className={styles.weekday}>{day}</span>
                    ))}
                    {days.map((day) => {
                      const items = byDay.get(day) || [];
                      const active = day === selected;
                      return (
                        <button
                          type="button"
                          key={day}
                          aria-pressed={active}
                          aria-current={day === today ? "date" : undefined}
                          aria-label={`${formatDay(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} — ${items.length} ${items.length > 1 ? "éléments" : "élément"}`}
                          className={`${styles.day} ${active ? styles.selectedDay : ""} ${day === today ? styles.currentDay : ""} ${day.slice(0, 7) !== month ? styles.otherDay : ""}`}
                          onClick={() => {
                            const year = Number(day.slice(0, 4));
                            if (year < 2000 || year > 2100) return;
                            setSelected(day);
                            setView("day");
                            if (day.slice(0, 7) !== month) setMonth(day.slice(0, 7));
                          }}
                        >
                          <span>{Number(day.slice(8, 10))}</span>
                          <span className={styles.dots}>
                            {(["task", "appointment", "reminder"] as const)
                              .filter((kind) => items.some((item) => item.kind === kind))
                              .map((kind) => (
                                <i key={kind} style={{ background: active ? "#ffffff" : kinds[kind].color }} />
                              ))}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className={styles.filters}>
                  {([
                    ["all", "Tout"],
                    ["task", "Tâches"],
                    ["appointment", "Rendez-vous"],
                    ["reminder", "Rappels"],
                  ] as const).map(([value, label]) => (
                    <button
                      type="button"
                      key={value}
                      aria-pressed={filter === value}
                      style={
                        filter === value
                          ? { background: value === "all" ? "#4f46e5" : kinds[value].color, color: "#fff" }
                          : { color: value === "all" ? "#4f46e5" : kinds[value].color }
                      }
                      onClick={() => setFilter(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className={styles.toolbar}>
                  <div className={styles.views}>
                    {([
                      ["day", "Jour"],
                      ["upcoming", "À venir"],
                      ["overdue", `En retard${overdueCalendar.length ? ` (${overdueCalendar.length})` : ""}`],
                    ] as const).map(([value, label]) => (
                      <button
                        type="button"
                        key={value}
                        aria-pressed={view === value}
                        className={view === value ? styles.activeView : ""}
                        onClick={() => setView(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {scopeSelect}
                </div>

                <div className={styles.heading}>
                  <h3>
                    {view === "upcoming"
                      ? "À venir — 30 prochains jours"
                      : view === "overdue"
                        ? "Tâches et rappels en retard"
                        : formatDay(selected, { weekday: "long", day: "numeric", month: "long" })}
                  </h3>
                  <span>{data?.user.name}</span>
                </div>

                {!data ? (
                  <div className={styles.empty}>
                    <strong>{offline ? "Données indisponibles" : "Chargement de votre agenda…"}</strong>
                    <p>{offline ? "Reconnectez-vous à Internet, puis touchez Actualiser." : "Synchronisation avec Vectora ERP."}</p>
                  </div>
                ) : shownCalendar.length === 0 ? (
                  <div className={styles.empty}>
                    <strong>
                      {view === "upcoming"
                        ? "Aucun élément à venir"
                        : view === "overdue"
                          ? "Aucun élément en retard"
                          : "Aucun élément pour cette journée"}
                    </strong>
                    <p>
                      {!data.calendar.access.tasks && !data.calendar.access.appointments && !data.calendar.access.reminders
                        ? "Votre compte n'a pas accès à ces éléments. Contactez un administrateur."
                        : filter !== "all"
                          ? "Aucun élément ne correspond à ce filtre."
                          : scope === "mine"
                            ? "Vous pouvez consulter les éléments de l'équipe autorisés pour votre compte avec le menu « Mes éléments »."
                            : "Les nouveaux éléments de l'ERP apparaîtront ici automatiquement."}
                    </p>
                  </div>
                ) : (
                  <>
                    {shownCalendar.slice(0, 200).map((item) => (
                      <button
                        type="button"
                        key={item.id}
                        className={styles.item}
                        style={{ borderLeftColor: kinds[item.kind].color }}
                        onClick={() => setDetailId(item.id)}
                      >
                        <span className={styles.meta}>
                          <span style={{ color: kinds[item.kind].color }}>
                            {kinds[item.kind].label} · {view !== "day" ? `${item.date.slice(8, 10)}/${item.date.slice(5, 7)} · ` : ""}
                            {timeLabel(item)}
                          </span>
                          <span style={{ color: calendarOverdue(item, today) ? "#dc2626" : item.done ? "#047857" : "#64748b" }}>
                            {calendarOverdue(item, today) ? "En retard" : item.status}
                          </span>
                        </span>
                        <strong className={item.done ? styles.done : ""}>{item.title}</strong>
                        <span className={styles.muted}>
                          {[item.subtitle, scope === "all" ? item.assignee : ""].filter(Boolean).join(" · ")}
                        </span>
                      </button>
                    ))}
                    {shownCalendar.length > 200 ? (
                      <p className={styles.muted}>200 éléments affichés sur {shownCalendar.length}. Utilisez les filtres pour affiner la liste.</p>
                    ) : null}
                  </>
                )}
              </>
            ) : (
              <>
                {data && data.tasks.today !== today ? (
                  <div className={styles.warning}>
                    Les données enregistrées datent d&apos;un jour précédent. Synchronisez pour obtenir toutes les tâches du jour.
                  </div>
                ) : null}
                <div className={styles.card}>
                  <div className={styles.heading}>
                    <h3>{formatDay(today, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h3>
                    {scopeSelect}
                  </div>
                  {data ? (
                    <>
                      <p className={styles.muted}>{data.user.name}</p>
                      <p className={styles.progressLabel}>
                        {todayTasks.length === 0
                          ? "Aucune tâche prévue aujourd'hui"
                          : `${completed.length} sur ${todayTasks.length} ${todayTasks.length > 1 ? "tâches terminées" : "tâche terminée"}`}
                      </p>
                      <div
                        className={styles.progress}
                        role="progressbar"
                        aria-label="Progression des tâches du jour"
                        aria-valuemin={0}
                        aria-valuemax={todayTasks.length || 1}
                        aria-valuenow={completed.length}
                      >
                        <span style={{ width: `${todayTasks.length ? (completed.length / todayTasks.length) * 100 : 0}%` }} />
                      </div>
                    </>
                  ) : null}
                </div>

                <div className={styles.taskTabs}>
                  {([
                    ["today", "À faire", remaining.length],
                    ["overdue", "En retard", overdueTasks.length],
                    ["done", "Terminées", completed.length],
                  ] as const).map(([value, label, count]) => (
                    <button
                      type="button"
                      key={value}
                      aria-pressed={taskView === value}
                      className={taskView === value ? styles.selectedDay : ""}
                      onClick={() => setTaskView(value)}
                    >
                      {label} ({count})
                    </button>
                  ))}
                </div>

                {!data ? (
                  <div className={styles.empty}>
                    <strong>{offline ? "Données indisponibles" : "Chargement de vos tâches…"}</strong>
                    <p>{offline ? "Reconnectez-vous à Internet, puis touchez Actualiser." : "Synchronisation avec Vectora ERP."}</p>
                  </div>
                ) : !data.tasks.allowed ? (
                  <div className={styles.empty}>
                    <strong>Accès non autorisé</strong>
                    <p>Votre compte n&apos;a pas accès aux tâches. Contactez un administrateur.</p>
                  </div>
                ) : shownTasks.length === 0 ? (
                  <div className={styles.empty}>
                    <strong>
                      {taskView === "overdue"
                        ? "Aucune tâche en retard"
                        : taskView === "done"
                          ? "Aucune tâche terminée aujourd'hui"
                          : todayTasks.length > 0
                            ? "Toutes les tâches du jour sont terminées"
                            : "Aucune tâche pour aujourd'hui"}
                    </strong>
                    <p>
                      {taskView === "overdue"
                        ? "Vous n'avez aucune tâche précédente à terminer."
                        : taskView === "done"
                          ? "Les tâches du jour que vous terminez apparaîtront ici."
                          : "Les nouvelles tâches de l'ERP apparaîtront ici automatiquement."}
                    </p>
                  </div>
                ) : (
                  <>
                    {shownTasks.slice(0, 200).map((item) => (
                      <div key={item.id} className={styles.task}>
                        {taskToggle(item)}
                        <button type="button" className={styles.taskContent} onClick={() => setDetailId(item.id)}>
                          <span className={styles.meta}>
                            <span style={{ color: taskOverdue(item, today) ? "#dc2626" : "#64748b" }}>{taskWhen(item)}</span>
                            <span style={{ color: priorityColor(item.priority) }}>{item.priorityLabel}</span>
                          </span>
                          <strong className={item.done ? styles.done : ""}>{item.title}</strong>
                          <span className={styles.muted}>
                            {[item.project, item.status, taskScope === "all" ? item.assignee : ""].filter(Boolean).join(" · ")}
                          </span>
                        </button>
                      </div>
                    ))}
                    {shownTasks.length > 200 ? (
                      <p className={styles.muted}>200 tâches affichées sur {shownTasks.length}. Ouvrez l&apos;ERP pour consulter les autres.</p>
                    ) : null}
                  </>
                )}
              </>
            )}
          </>
        )}
      </div>

      {showScale ? <MobileWidgetScalePanel id={scaleId} /> : null}
      <footer className={styles.footer}>
        <span role="status" style={{ color: offline ? "#b45309" : data ? "#047857" : "#64748b" }}>
          {changing
            ? "Enregistrement…"
            : syncing
              ? "Synchronisation…"
              : offline
                ? "Hors connexion"
                : data
                  ? `Synchronisé à ${formatSync(data.syncedAt)}`
                  : "En attente de synchronisation"}
        </span>
        <div className={styles.footerActions}>
          <button
            type="button"
            aria-label="Mise à l'échelle du widget"
            title="Mise à l'échelle du widget"
            aria-expanded={showScale}
            aria-controls={showScale ? scaleId : undefined}
            onClick={() => setShowScale((value) => !value)}
          >
            <Scan size={14} /> {widgetScale} %
          </button>
          {!expired ? (
            <button type="button" disabled={Boolean(changing)} onClick={() => void syncRef.current()}>
              <RefreshCw size={14} /> Actualiser
            </button>
          ) : null}
        </div>
      </footer>
    </section>
  );
}
