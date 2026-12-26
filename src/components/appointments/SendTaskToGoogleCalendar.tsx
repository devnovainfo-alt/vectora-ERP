"use client";

import React, { useState } from "react";
import { CalendarPlus } from "lucide-react";
import { sendCalendarTaskInviteAction } from "@/actions/calendarTasks";

export function SendTaskToGoogleCalendar({
  taskId,
  disabled = false,
}: {
  taskId: string;
  disabled?: boolean;
}) {
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);

  const send = async () => {
    if (sending) return;
    setSending(true);
    setFeedback(null);
    try {
      const result = await sendCalendarTaskInviteAction(taskId);
      setFeedback(
        result.success
          ? { error: false, text: "Invitation Google Agenda envoyée." }
          : { error: true, text: result.error }
      );
    } catch {
      setFeedback({ error: true, text: "Impossible d'envoyer l'invitation Google Agenda." });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="w-full space-y-1.5">
      <button
        type="button"
        onClick={send}
        disabled={disabled || sending}
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-neutral-700 bg-neutral-900 text-neutral-200 hover:border-blue-500 cursor-pointer disabled:opacity-50"
      >
        <CalendarPlus className="w-3.5 h-3.5" />
        {sending ? "Envoi..." : "Envoyer à Google Agenda"}
      </button>
      {feedback && (
        <p role={feedback.error ? "alert" : "status"} className={`text-xs ${feedback.error ? "text-rose-400" : "text-emerald-500"}`}>
          {feedback.text}
        </p>
      )}
    </div>
  );
}
