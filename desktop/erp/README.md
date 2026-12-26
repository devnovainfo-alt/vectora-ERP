# Vectora ERP for Windows

Vectora ERP for Windows is a desktop application for the whole Vectora ERP. It includes the Vectora Agenda calendar widget.

## Install

1. Sign in to Vectora ERP in a browser.
2. Open the account menu in the upper-right corner and choose **Application Windows**.
3. Click **Télécharger Vectora ERP pour Windows**.
4. Open **Installer-Vectora-ERP.exe** and click **Installer et ouvrir**.
5. Sign in with your existing ERP account.

The application supports Windows 10 and Windows 11 and installs for the current user without administrator rights. It uses Microsoft Edge WebView2. If WebView2 is missing, the application provides a link to install it.

## Features

- The application restores the last visited page and keeps the existing ERP session.
- Immutable application files are cached on the computer, and links available to the user are prefetched to speed up navigation.
- Previously visited pages remain available offline through the ERP's existing offline mode. Queued changes synchronize when the connection returns.
- **Widget agenda et tâches** opens the included widget with the calendar and today's tasks, using the same account.
- Windows notifications show new tasks, appointments, reminders, messages, and other ERP notifications for the signed-in user. Clicking a notification opens the corresponding page. Notifications are enabled by default and can be disabled or tested from **Options**. The notification panel in the ERP also lets the user choose which categories to receive.
- When notifications are enabled, closing the main window keeps the application in the notification area by default. Use **Quitter** in the notification area menu to exit completely, or change this behavior in **Options**. Notifications received while the application is closed or offline are delivered when it reconnects, for up to 24 hours.
- Signing out of the desktop application also signs out the linked widget and clears cached private data.
- The application checks for updates after startup and periodically afterwards. Updates are verified with SHA-256 before installation.
- **Options** contains settings for starting with Windows, opening the widget automatically, and keeping the application in the notification area.

To uninstall, use **Options → Désinstaller Vectora ERP** or Windows installed apps.

## Build

From the repository root, run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File desktop\erp\build.ps1
```

This builds both the combined widget and the full application. Commit both rebuilt executables with any source changes. The WebView2 SDK files in `vendor` are version 1.0.2903.40; their license and notices are included there.
