using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using Microsoft.Win32;

namespace VectoraAgenda
{
    using Data = Dictionary<string, object>;

    static class LegacyTasksMigration
    {
        static readonly string Local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        static readonly string LegacyInstall = Path.Combine(Local, "Programs", "Vectora Tâches");
        static readonly string LegacyData = Path.Combine(Local, "Vectora", "Tasks");
        static readonly string BundledLegacy = Path.Combine(Local, "Programs", "Vectora ERP", "VectoraTasks.exe");

        static Data Read(string name)
        {
            string path = Path.Combine(LegacyData, name);
            if (!File.Exists(path)) return new Data();
            try
            {
                byte[] bytes = File.ReadAllBytes(path);
                if (name != "settings.json")
                    bytes = ProtectedData.Unprotect(bytes, Encoding.UTF8.GetBytes("VectoraAgenda.v1"), DataProtectionScope.CurrentUser);
                return J.Read(Encoding.UTF8.GetString(bytes));
            }
            catch (CryptographicException) { return new Data(); }
            catch (ArgumentException) { return new Data(); }
            catch (InvalidOperationException) { return new Data(); }
        }

        static bool Valid(Data session, string server)
        {
            string token = J.S(session, "token");
            return token != "" && J.S(session, "server") == server && Api.TokenExpiry(token) > DateTime.UtcNow;
        }

        static void DeleteFile(string path)
        {
            for (int i = 0; ; i++)
            {
                try
                {
                    if (File.Exists(path)) File.Delete(path);
                    return;
                }
                catch (IOException)
                {
                    if (i >= 9) throw;
                    Thread.Sleep(200);
                }
                catch (UnauthorizedAccessException)
                {
                    if (i >= 9) throw;
                    Thread.Sleep(200);
                }
            }
        }

        static void DeleteEmptyDirectory(string path)
        {
            try
            {
                if (Directory.Exists(path) && Directory.GetFileSystemEntries(path).Length == 0)
                    Directory.Delete(path);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        public static void Run(string current)
        {
            string legacyExe = Path.Combine(LegacyInstall, "VectoraTasks.exe");
            bool legacyRegistry = false;
            using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\VectoraTasks"))
                legacyRegistry = key != null;

            if (!Directory.Exists(LegacyData) && !File.Exists(legacyExe) && !File.Exists(BundledLegacy) && !legacyRegistry)
                return;

            try
            {
                string server = Store.ReadServer(current);
                if (server == "") return;

                bool stopped = true;
                foreach (var process in Process.GetProcessesByName("VectoraTasks"))
                {
                    using (process)
                    {
                        try
                        {
                            string path = process.MainModule.FileName;
                            if (String.Equals(path, legacyExe, StringComparison.OrdinalIgnoreCase) ||
                                String.Equals(path, BundledLegacy, StringComparison.OrdinalIgnoreCase))
                            {
                                Program.Signal(@"Local\VectoraTasks.Exit");
                                if (!process.WaitForExit(5000)) stopped = false;
                            }
                        }
                        catch (InvalidOperationException) { }
                        catch (System.ComponentModel.Win32Exception) { stopped = false; }
                    }
                }
                if (!stopped) return;

                Data previous = Read("session.dat");
                Data session = Store.Load("session.dat", true);
                Data settings = Store.Load("settings.json", false);
                Data previousSettings = Read("settings.json");

                if (!Valid(session, server) && Valid(previous, server))
                {
                    Store.Delete("cache.dat");
                    Store.Delete("tasks-cache.dat");
                    Store.Save("session.dat", previous, true);
                    session = previous;
                    if (!File.Exists(Path.Combine(Store.DataDir, "settings.json")))
                    {
                        settings = previousSettings;
                        settings["scope"] = "mine";
                        settings["tasksScope"] = J.S(previousSettings, "scope") == "all" ? "all" : "mine";
                        settings["activeView"] = "tasks";
                    }
                }

                if (Valid(session, server) && Valid(previous, server) &&
                    J.S(session, "token") == J.S(previous, "token"))
                {
                    Data cached = Read("cache.dat");
                    if (J.S(cached, "server") == server && J.Get(cached, "data") is Data &&
                        !File.Exists(Path.Combine(Store.DataDir, "tasks-cache.dat")))
                    {
                        Data data = J.Child(cached, "data");
                        settings["tasksScope"] = J.S(data, "scope") == "all" ? "all" : "mine";
                        Store.Save("tasks-cache.dat", J.Map(
                            "server", server,
                            "session", TodayTasksView.SessionHash(J.S(session, "token")),
                            "data", data), true);
                    }
                }
                Store.Save("settings.json", settings, false);

                using (var key = Registry.CurrentUser.OpenSubKey(Store.RunKey, true))
                {
                    if (key != null && key.GetValue("VectoraTasks") != null)
                    {
                        if (String.Equals(current, Store.InstalledExe, StringComparison.OrdinalIgnoreCase))
                            Store.SetStartup(true);
                        key.DeleteValue("VectoraTasks", false);
                    }
                }

                DeleteFile(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Vectora Tâches.lnk"));
                DeleteFile(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Vectora Tâches.lnk"));
                Registry.CurrentUser.DeleteSubKeyTree(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\VectoraTasks", false);

                DeleteFile(legacyExe);
                DeleteFile(BundledLegacy);
                DeleteEmptyDirectory(LegacyInstall);

                foreach (string name in new[] { "session.dat", "cache.dat", "settings.json", "session.dat.tmp", "cache.dat.tmp", "settings.json.tmp" })
                    DeleteFile(Path.Combine(LegacyData, name));
                DeleteEmptyDirectory(LegacyData);
            }
            catch (Exception)
            {
                // The combined widget can still start if migration of the previous widget fails.
                // Remaining legacy files are retried at the next startup.
            }
        }
    }
}
