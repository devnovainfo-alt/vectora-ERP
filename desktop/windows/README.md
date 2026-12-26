# Vectora Agenda for Windows

Vectora Agenda is a single Windows 10/11 desktop widget showing the signed-in user's calendar, tasks, appointments, and commercial reminders from Vectora ERP. The **Calendrier** tab shows the calendar, and the **Tâches du jour** tab shows today's tasks and overdue tasks, which the user can complete or reopen. Both tabs share one login.

Installing this version replaces the previous separate Vectora Tâches widget and removes its shortcuts. If only that previous widget was signed in, its session is transferred to the combined widget.

## Install

1. Sign in to Vectora ERP.
2. Open the account menu in the upper-right corner and choose **Widget agenda et tâches Windows**, or open **Rendez-vous → Widget Windows**.
3. Click **Télécharger pour Windows**.
4. Open **Installer-Vectora-Agenda.exe** and click **Installer et ouvrir**.
5. Sign in with your ERP account.

The installer creates a desktop shortcut and a Start menu shortcut. It installs for the current Windows user without administrator rights. To update, download and run the installer again. Uninstall from **Options → Désinstaller** or Windows installed apps.

## Background operation

The widget does not appear in the Windows taskbar. **Réduire** and **Fermer** hide it while it continues to synchronize in the background. Click the **Vectora Agenda** icon in the Windows notification area, next to the clock, to show it again. To stop it completely, choose **Quitter** from that icon's menu or from **Options**.

## Size and collapsed mode

Click **Plier** in the header to reduce the widget to a small bar that remains on the desktop. Click **Déplier** to restore its previous size. The widget continues to synchronize while collapsed.

Drag any edge or corner to resize the widget. The **Taille** button in the footer offers preset sizes and **Personnaliser la taille…**, with controls for width and height. At smaller sizes, scroll to see the rest of the content. The widget remembers its size and collapsed state after restarting.

## Interface scale

Open **Options → Mise à l'échelle** or **Taille → Mise à l'échelle** to change the size of the widget's text and controls from 70% to 130%, without changing the window size. **Personnaliser l'échelle…** opens a slider. You can also hold **Ctrl** and use the mouse wheel, press **Ctrl + +** or **Ctrl + -**, or press **Ctrl + 0** to reset to 100%. The selected scale is saved automatically on this computer.

## Synchronization and access

- The widget uses the existing ERP login and checks the current user's permissions on every synchronization.
- It refreshes every minute and when the user clicks **Actualiser**.
- Dates and times use Algeria time (UTC+1).
- **Mes éléments** shows items assigned to the user. **Équipe** shows other items the user is allowed to see in the ERP.
- If **Rester connecté** is selected, the session and the latest calendar data are encrypted with Windows DPAPI for the current Windows user. The password is never stored.
- Offline, the widget displays the last synchronized data. Signing out or an expired session removes the saved data.

## Build

The committed executable is built with the .NET Framework compiler included in Windows. From the repository root, run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File desktop\windows\build.ps1
```

Commit the rebuilt `VectoraAgenda.exe` together with source changes. The ERP download endpoint appends the address of the ERP from which the user downloaded it.
