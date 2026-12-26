# Vectora Tâches for Windows

Vectora Tâches is a Windows 10/11 desktop widget showing the signed-in user's tasks for today and unfinished overdue tasks. It can run alongside the Vectora Agenda calendar widget.

## Install

1. Sign in to Vectora ERP.
2. Open the account menu and choose **Widget calendrier Windows**, or open `/widget-bureau`.
3. Click **Télécharger le widget des tâches**.
4. Open **Installer-Vectora-Taches.exe** and click **Installer et ouvrir**.
5. Sign in with your ERP account, or reuse the saved session of the standalone calendar widget.

The full Vectora ERP desktop application also includes this widget. Open it with **Tâches du jour** in the application toolbar.

## Usage

- **À faire**, **En retard**, and **Terminées** separate the tasks. The progress bar shows how many of today's tasks are completed.
- Click a checkbox to complete a task in Vectora ERP. Completed tasks can be reopened from **Terminées**, or immediately with **Annuler**.
- Click a task to see its details or open it in the ERP.
- **Mes tâches** shows tasks assigned to the user, including tasks with several assignees. **Équipe** shows other tasks the user is allowed to see.
- The widget refreshes every minute and moves to the new day at midnight, Algeria time (UTC+1).
- If **Rester connecté** is selected, the session and latest data are encrypted with Windows DPAPI. Offline, saved tasks remain readable and changes are disabled.

## Build

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File desktop\tasks\build.ps1
```

This widget shares the installer and storage code in `desktop\windows\Program.cs`. Commit the rebuilt `VectoraTasks.exe` with source changes.
