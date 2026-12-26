export type ChecklistTask = {
  id: string;
  title: string;
  status: "TODO" | "IN_PROGRESS" | "COMPLETED" | "VALIDATED";
  dueDate: string | null;
  assignees: string[];
};

export type ChecklistItem = {
  key: string;
  label: string;
  category: "publication" | "service";
  frequency: "monthly" | "yearly" | "once";
  format: "STATIC_POST" | "CAROUSEL" | "REEL_9_16" | null;
  weekIndex: number;
  indexInWeek: number;
  suggestedDate: string;
  task: ChecklistTask | null;
};

export type SubscriptionChecklist = {
  clientId: string;
  month: string;
  packName: string;
  canEdit: boolean;
  items: ChecklistItem[];
  otherTasks: ChecklistTask[];
};

export function isChecklistTaskDone(task: Pick<ChecklistTask, "status"> | null | undefined) {
  return task?.status === "COMPLETED" || task?.status === "VALIDATED";
}
