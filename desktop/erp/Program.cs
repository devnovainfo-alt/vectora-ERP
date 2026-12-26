using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using Microsoft.Win32;

[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.5", FrameworkDisplayName = ".NET Framework 4.5")]
[assembly: AssemblyTitle("Vectora ERP")]
[assembly: AssemblyDescription("Application Windows Vectora ERP")]
[assembly: AssemblyProduct("Vectora ERP")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace VectoraERP
{
    using Data = Dictionary<string, object>;

    static class Json
    {
        public static string Write(object value) { return new JavaScriptSerializer().Serialize(value); }
        public static Data Read(string value)
        {
            return new JavaScriptSerializer().DeserializeObject(value) as Data ?? new Data();
        }
        public static string S(Data d, string key)
        {
            object value;
            return d != null && d.TryGetValue(key, out value) && value != null
                ? Convert.ToString(value, CultureInfo.InvariantCulture) : "";
        }
        public static bool B(Data d, string key)
        {
            object value;
            return d != null && d.TryGetValue(key, out value) && value is bool && (bool)value;
        }
    }

    static class Files
    {
        public static readonly string InstallDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Vectora ERP");
        public static readonly string Exe = Path.Combine(InstallDir, "VectoraERP.exe");
        public static readonly string WidgetExe = Path.Combine(InstallDir, "VectoraAgenda.exe");
        public static readonly string DataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Vectora", "ERP");
        public static readonly string WidgetData = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Vectora", "Agenda");
        public static readonly string DesktopLink = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Vectora ERP.lnk");
        public static readonly string StartLink = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Vectora ERP.lnk");
        public const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        public const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\VectoraERP";
        static readonly byte[] Entropy = Encoding.UTF8.GetBytes("VectoraAgenda.v1");

        public static string Arch
        {
            get
            {
                if (IntPtr.Size == 4) return "win-x86";
                string arch = Environment.GetEnvironmentVariable("PROCESSOR_ARCHITEW6432");
                if (String.IsNullOrEmpty(arch)) arch = Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE");
                return String.Equals(arch, "ARM64", StringComparison.OrdinalIgnoreCase) ? "win-arm64" : "win-x64";
            }
        }

        public static void Write(string path, byte[] bytes)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            string temp = path + ".tmp";
            File.WriteAllBytes(temp, bytes);
            if (File.Exists(path)) File.Replace(temp, path, null);
            else File.Move(temp, path);
        }

        public static Data Load(string path, bool secret)
        {
            try
            {
                if (!File.Exists(path)) return new Data();
                byte[] bytes = File.ReadAllBytes(path);
                if (secret) bytes = ProtectedData.Unprotect(bytes, Entropy, DataProtectionScope.CurrentUser);
                return Json.Read(Encoding.UTF8.GetString(bytes));
            }
            catch { return new Data(); }
        }

        public static void Save(string path, Data data, bool secret)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(Json.Write(data));
            if (secret) bytes = ProtectedData.Protect(bytes, Entropy, DataProtectionScope.CurrentUser);
            Write(path, bytes);
        }

        public static void Delete(string path)
        {
            if (File.Exists(path)) File.Delete(path);
        }

        public static string NormalizeServer(string value)
        {
            Uri uri;
            if (!Uri.TryCreate(value ?? "", UriKind.Absolute, out uri))
                throw new Exception("Adresse du serveur ERP invalide.");
            bool local = uri.Host == "localhost" || uri.Host == "127.0.0.1" || uri.Host == "[::1]";
            if ((uri.Scheme != "https" && !(uri.Scheme == "http" && local)) ||
                uri.UserInfo != "" || uri.AbsolutePath != "/" || uri.Query != "" || uri.Fragment != "")
                throw new Exception("Utilisez l'adresse HTTPS de votre ERP Vectora.");
            return uri.GetLeftPart(UriPartial.Authority);
        }

        public static byte[] BaseBytes(byte[] bytes)
        {
            if (bytes.Length < 12) return bytes;
            int length = BitConverter.ToInt32(bytes, bytes.Length - 12);
            string magic = Encoding.ASCII.GetString(bytes, bytes.Length - 8, 8);
            if (magic != "VECTCFG1" || length <= 0 || length > 4096 || length > bytes.Length - 12) return bytes;
            var result = new byte[bytes.Length - 12 - length];
            Buffer.BlockCopy(bytes, 0, result, 0, result.Length);
            return result;
        }

        public static string ReadServer(string path)
        {
            try
            {
                byte[] bytes = File.ReadAllBytes(path);
                if (bytes.Length < 12) return "";
                int length = BitConverter.ToInt32(bytes, bytes.Length - 12);
                string magic = Encoding.ASCII.GetString(bytes, bytes.Length - 8, 8);
                if (magic != "VECTCFG1" || length <= 0 || length > 4096 || length > bytes.Length - 12) return "";
                return NormalizeServer(Json.S(Json.Read(Encoding.UTF8.GetString(bytes, bytes.Length - 12 - length, length)), "server"));
            }
            catch { return ""; }
        }

        public static byte[] WithServer(byte[] bytes, string server)
        {
            byte[] config = Encoding.UTF8.GetBytes(Json.Write(new Data { { "server", server } }));
            using (var memory = new MemoryStream())
            {
                memory.Write(bytes, 0, bytes.Length);
                memory.Write(config, 0, config.Length);
                byte[] length = BitConverter.GetBytes(config.Length);
                memory.Write(length, 0, length.Length);
                byte[] magic = Encoding.ASCII.GetBytes("VECTCFG1");
                memory.Write(magic, 0, magic.Length);
                return memory.ToArray();
            }
        }

        public static string Hash(byte[] bytes)
        {
            using (var sha = SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant();
        }

        public static byte[] Resource(string name)
        {
            using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            {
                if (stream == null) throw new IOException("Composant d'installation manquant : " + name);
                using (var gzip = new GZipStream(stream, CompressionMode.Decompress))
                using (var memory = new MemoryStream())
                {
                    gzip.CopyTo(memory);
                    return memory.ToArray();
                }
            }
        }

        public static readonly string[] Libraries = {
            "Microsoft.Web.WebView2.Core.dll",
            "Microsoft.Web.WebView2.Wpf.dll",
            "WebView2Loader.dll"
        };

        public static void Extract(string server)
        {
            Directory.CreateDirectory(InstallDir);
            foreach (string name in Libraries)
            {
                string resource = name == "WebView2Loader.dll" ? Arch + "/" + name : name;
                Write(Path.Combine(InstallDir, name), Resource(resource));
            }
            Write(WidgetExe, WithServer(Resource("VectoraAgenda.exe"), server));
            Write(Path.Combine(InstallDir, "WebView2-LICENSE.txt"), Resource("LICENSE.txt"));
            Write(Path.Combine(InstallDir, "WebView2-NOTICE.txt"), Resource("NOTICE.txt"));
        }

        public static void Shortcut(string path)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            Type type = Type.GetTypeFromProgID("WScript.Shell");
            object shell = Activator.CreateInstance(type);
            object link = type.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { path });
            Type lt = link.GetType();
            lt.InvokeMember("TargetPath", BindingFlags.SetProperty, null, link, new object[] { Exe });
            lt.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, link, new object[] { InstallDir });
            lt.InvokeMember("Description", BindingFlags.SetProperty, null, link, new object[] { "Vectora ERP pour Windows" });
            lt.InvokeMember("IconLocation", BindingFlags.SetProperty, null, link, new object[] { Exe + ",0" });
            lt.InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);
        }

        public static bool Startup()
        {
            using (var key = Registry.CurrentUser.OpenSubKey(RunKey))
                return key != null && key.GetValue("VectoraERP") != null;
        }

        public static void SetStartup(bool enabled)
        {
            using (var key = Registry.CurrentUser.CreateSubKey(RunKey))
            {
                if (enabled) key.SetValue("VectoraERP", "\"" + Exe + "\"");
                else key.DeleteValue("VectoraERP", false);
            }
        }
    }

    static class StyleUi
    {
        public static SolidColorBrush Brush(string color)
        {
            return new SolidColorBrush((Color)ColorConverter.ConvertFromString(color));
        }
        public static TextBlock Text(string text, double size, string color, bool bold)
        {
            return new TextBlock {
                Text = text,
                FontSize = size,
                Foreground = Brush(color),
                FontWeight = bold ? FontWeights.SemiBold : FontWeights.Normal,
                TextWrapping = TextWrapping.Wrap,
                VerticalAlignment = VerticalAlignment.Center
            };
        }
        public static Button Button(string text, Action action, bool primary)
        {
            var b = new Button {
                Content = text,
                Padding = new Thickness(10, 5, 10, 5),
                Margin = new Thickness(2, 0, 2, 0),
                Background = Brush(primary ? "#4F46E5" : "#FFFFFF"),
                Foreground = Brush(primary ? "#FFFFFF" : "#1E293B"),
                BorderBrush = Brush(primary ? "#4F46E5" : "#E2E8F0"),
                Cursor = System.Windows.Input.Cursors.Hand,
                FontSize = 12,
                VerticalContentAlignment = VerticalAlignment.Center
            };
            System.Windows.Automation.AutomationProperties.SetName(b, text);
            if (action != null) b.Click += delegate { action(); };
            return b;
        }
    }

    static class Program
    {
        public const string Version = "1.0.0";
        public const string MutexName = @"Local\VectoraERP.Instance";
        public const string ShowName = @"Local\VectoraERP.Show";
        public const string ExitName = @"Local\VectoraERP.Exit";
        public const string OpenName = @"Local\VectoraERP.Open";

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern bool SetDllDirectory(string path);

        [STAThread]
        public static int Main(string[] args)
        {
            try { ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12 | (SecurityProtocolType)12288; }
            catch (NotSupportedException) { ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12; }

            AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs e)
            {
                string name = new AssemblyName(e.Name).Name + ".dll";
                string path = Path.Combine(Files.InstallDir, name);
                return File.Exists(path) ? Assembly.LoadFrom(path) : null;
            };

            try
            {
                string current = Path.GetFullPath(Assembly.GetExecutingAssembly().Location);
                var app = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
                app.DispatcherUnhandledException += delegate(object sender, System.Windows.Threading.DispatcherUnhandledExceptionEventArgs e)
                {
                    MessageBox.Show("Une erreur est survenue dans Vectora ERP.\n\n" + e.Exception.Message,
                        "Vectora ERP", MessageBoxButton.OK, MessageBoxImage.Error);
                    e.Handled = true;
                };

                if (args.Contains("--uninstall"))
                {
                    Uninstall();
                    return 0;
                }

                if (args.Contains("--update"))
                {
                    try
                    {
                        Install(current, File.Exists(Files.DesktopLink), Files.Startup());
                        Launch(Files.Exe, "");
                    }
                    catch (Exception ex)
                    {
                        MessageBox.Show("La mise à jour n'a pas pu se terminer.\n\n" + ex.Message, "Vectora ERP");
                        if (File.Exists(Files.Exe)) Launch(Files.Exe, "");
                        return 1;
                    }
                    return 0;
                }

                bool installed = String.Equals(current, Files.Exe, StringComparison.OrdinalIgnoreCase);
                if (!installed)
                {
                    var installer = new InstallerWindow(current);
                    app.MainWindow = installer;
                    app.Run(installer);
                    return 0;
                }

                string open = "";
                int index = Array.IndexOf(args, "--open");
                if (index >= 0 && index + 1 < args.Length) open = SafePath(args[index + 1]);

                using (var mutex = new Mutex(false, MutexName))
                {
                    bool acquired;
                    try { acquired = mutex.WaitOne(args.Contains("--after-install") ? 5000 : 0); }
                    catch (AbandonedMutexException) { acquired = true; }
                    if (!acquired)
                    {
                        if (open != "")
                        {
                            File.WriteAllText(Path.Combine(Files.DataDir, "open-request.txt"), open);
                            Signal(OpenName);
                        }
                        Signal(ShowName);
                        return 0;
                    }
                    try
                    {
                        string server = Files.ReadServer(current);
                        if (server == "") throw new Exception("Téléchargez à nouveau l'application depuis Vectora ERP.");
                        if (Files.Libraries.Any(name => !File.Exists(Path.Combine(Files.InstallDir, name))) || !File.Exists(Files.WidgetExe))
                            Files.Extract(server);
                        SetDllDirectory(Files.InstallDir);
                        Directory.CreateDirectory(Files.DataDir);
                        RunMain(app, server, open);
                    }
                    finally { mutex.ReleaseMutex(); }
                }
                return 0;
            }
            catch (Exception ex)
            {
                MessageBox.Show("Impossible de démarrer Vectora ERP.\n\n" + ex.Message,
                    "Vectora ERP", MessageBoxButton.OK, MessageBoxImage.Error);
                return 1;
            }
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        static void RunMain(Application app, string server, string open)
        {
            var window = new MainWindow(server, open);
            app.MainWindow = window;
            app.Run(window);
        }

        public static string SafePath(string path)
        {
            if (String.IsNullOrEmpty(path) || !path.StartsWith("/") || path.StartsWith("//") ||
                path.Contains("\\") || path.Any(Char.IsControl)) return "";
            Uri uri;
            if (!Uri.TryCreate("https://vectora.invalid" + path, UriKind.Absolute, out uri) || uri.Host != "vectora.invalid")
                return "";
            return uri.PathAndQuery;
        }

        public static void Launch(string exe, string args)
        {
            Process.Start(new ProcessStartInfo(exe, args) {
                UseShellExecute = false,
                WorkingDirectory = Path.GetDirectoryName(exe)
            });
        }

        public static bool Signal(string name)
        {
            try
            {
                using (var handle = EventWaitHandle.OpenExisting(name)) return handle.Set();
            }
            catch (WaitHandleCannotBeOpenedException) { return false; }
        }

        static void WaitProcesses(string name, string expected)
        {
            int self = Process.GetCurrentProcess().Id;
            foreach (var process in Process.GetProcessesByName(name))
            {
                using (process)
                {
                    try
                    {
                        if (process.Id == self) continue;
                        if (String.Equals(process.MainModule.FileName, expected, StringComparison.OrdinalIgnoreCase))
                        {
                            if (!process.WaitForExit(10000))
                                throw new Exception("Fermez Vectora ERP et son widget, puis réessayez.");
                        }
                    }
                    catch (InvalidOperationException) { }
                    catch (System.ComponentModel.Win32Exception) { }
                }
            }
        }

        public static void StopAll()
        {
            Signal(ExitName);
            WaitProcesses("VectoraERP", Files.Exe);

            // Stop the bundled widget before replacing its executable.
            bool bundledRunning = false;
            foreach (var process in Process.GetProcessesByName("VectoraAgenda"))
            {
                using (process)
                {
                    try
                    {
                        if (String.Equals(process.MainModule.FileName, Files.WidgetExe, StringComparison.OrdinalIgnoreCase))
                            bundledRunning = true;
                    }
                    catch (InvalidOperationException) { }
                    catch (System.ComponentModel.Win32Exception) { }
                }
            }
            if (bundledRunning)
            {
                Signal(@"Local\VectoraAgenda.Exit");
                WaitProcesses("VectoraAgenda", Files.WidgetExe);
            }

            // Stop the separate tasks widget installed by the previous version.
            string legacyTasks = Path.Combine(Files.InstallDir, "VectoraTasks.exe");
            foreach (var process in Process.GetProcessesByName("VectoraTasks"))
            {
                using (process)
                {
                    try
                    {
                        if (String.Equals(process.MainModule.FileName, legacyTasks, StringComparison.OrdinalIgnoreCase))
                        {
                            Signal(@"Local\VectoraTasks.Exit");
                            if (!process.WaitForExit(10000))
                                throw new Exception("Fermez Vectora Tâches, puis réessayez.");
                        }
                    }
                    catch (InvalidOperationException) { }
                    catch (System.ComponentModel.Win32Exception) { }
                }
            }
        }

        public static void ClearLinkedWidget()
        {
            string path = Path.Combine(Files.WidgetData, "session.dat");
            Data session = Files.Load(path, true);
            if (Json.B(session, "linkedDesktop"))
            {
                Files.Delete(path);
                Files.Delete(Path.Combine(Files.WidgetData, "cache.dat"));
                Files.Delete(Path.Combine(Files.WidgetData, "tasks-cache.dat"));
                Signal(@"Local\VectoraAgenda.Session");
            }

            string legacyData = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Vectora", "Tasks");
            string legacySession = Path.Combine(legacyData, "session.dat");
            if (Json.B(Files.Load(legacySession, true), "linkedDesktop"))
            {
                Files.Delete(legacySession);
                Files.Delete(Path.Combine(legacyData, "cache.dat"));
                Signal(@"Local\VectoraTasks.Session");
            }
        }

        public static void Install(string source, bool desktop, bool startup)
        {
            string server = Files.ReadServer(source);
            if (server == "") throw new Exception("Adresse du serveur introuvable. Téléchargez à nouveau l'application.");
            StopAll();
            Directory.CreateDirectory(Files.InstallDir);
            string previous = Files.ReadServer(Files.Exe);
            if (previous != "" && previous != server)
            {
                ClearLinkedWidget();
                if (Directory.Exists(Files.DataDir))
                {
                    for (int attempt = 0; ; attempt++)
                    {
                        try { Directory.Delete(Files.DataDir, true); break; }
                        catch (Exception ex)
                        {
                            if (!(ex is IOException) && !(ex is UnauthorizedAccessException)) throw;
                            if (attempt >= 39) throw;
                            Thread.Sleep(250);
                        }
                    }
                }
            }

            for (int attempt = 0; ; attempt++)
            {
                try
                {
                    if (!String.Equals(Path.GetFullPath(source), Files.Exe, StringComparison.OrdinalIgnoreCase))
                        File.Copy(source, Files.Exe, true);
                    Files.Extract(server);
                    break;
                }
                catch (IOException)
                {
                    if (attempt >= 19) throw;
                    Thread.Sleep(250);
                }
            }

            if (desktop) Files.Shortcut(Files.DesktopLink);
            else Files.Delete(Files.DesktopLink);
            Files.Shortcut(Files.StartLink);
            Files.SetStartup(startup);

            using (var key = Registry.CurrentUser.CreateSubKey(Files.UninstallKey))
            {
                key.SetValue("DisplayName", "Vectora ERP");
                key.SetValue("DisplayVersion", Version);
                key.SetValue("Publisher", "Vectora Digital");
                key.SetValue("DisplayIcon", Files.Exe);
                key.SetValue("InstallLocation", Files.InstallDir);
                key.SetValue("UninstallString", "\"" + Files.Exe + "\" --uninstall");
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
        }

        static void Uninstall()
        {
            if (MessageBox.Show("Désinstaller Vectora ERP et supprimer ses données sur cet ordinateur ? Les modifications non synchronisées seront perdues.",
                "Vectora ERP", MessageBoxButton.YesNo, MessageBoxImage.Question) != MessageBoxResult.Yes) return;
            StopAll();
            ClearLinkedWidget();
            Files.SetStartup(false);
            Files.Delete(Files.DesktopLink);
            Files.Delete(Files.StartLink);
            Registry.CurrentUser.DeleteSubKeyTree(Files.UninstallKey, false);

            // Delete only files belonging to this installation after the process exits.
            string script = Path.Combine(Path.GetTempPath(), "vectora-erp-uninstall-" + Guid.NewGuid().ToString("N") + ".ps1");
            string install = Files.InstallDir.Replace("'", "''");
            string data = Files.DataDir.Replace("'", "''");
            string content =
                "Start-Sleep -Seconds 2\r\n" +
                "foreach ($p in @('" + install + "','" + data + "')) {\r\n" +
                " for ($i=0; $i -lt 20 -and (Test-Path -LiteralPath $p); $i++) {\r\n" +
                "  try { Remove-Item -LiteralPath $p -Recurse -Force -ErrorAction Stop } catch { Start-Sleep -Milliseconds 500 }\r\n" +
                " }\r\n}\r\n" +
                "Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force\r\n";
            File.WriteAllText(script, content, new UTF8Encoding(true));
            Process.Start(new ProcessStartInfo(
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), @"WindowsPowerShell\v1.0\powershell.exe"),
                "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + script + "\"") {
                CreateNoWindow = true,
                UseShellExecute = false,
                WindowStyle = ProcessWindowStyle.Hidden
            });
            MessageBox.Show("Vectora ERP a été désinstallé.", "Vectora ERP");
        }
    }

    class InstallerWindow : Window
    {
        public InstallerWindow(string source)
        {
            Title = "Installer Vectora ERP";
            Width = 460;
            SizeToContent = SizeToContent.Height;
            ResizeMode = ResizeMode.NoResize;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            Background = StyleUi.Brush("#F3F6FC");
            FontFamily = new FontFamily("Segoe UI");

            bool existing = File.Exists(Files.Exe);
            var panel = new StackPanel { Margin = new Thickness(28) };
            panel.Children.Add(StyleUi.Text("VECTORA DIGITAL", 12, "#4F46E5", true));
            var title = StyleUi.Text(existing ? "Mettre à jour Vectora ERP" : "Installer Vectora ERP", 24, "#0F172A", true);
            title.Margin = new Thickness(0, 8, 0, 12);
            panel.Children.Add(title);
            panel.Children.Add(StyleUi.Text("Utilisez tout Vectora ERP dans une application Windows. Le widget agenda et tâches est inclus.", 14, "#475569", false));

            string server = Files.ReadServer(source);
            var address = StyleUi.Text(server == "" ? "Téléchargez à nouveau l'application depuis l'ERP." : "Serveur ERP : " + server,
                12, "#475569", false);
            address.Margin = new Thickness(0, 16, 0, 16);
            panel.Children.Add(address);

            var desktop = new CheckBox {
                Content = "Créer un raccourci sur le Bureau",
                IsChecked = !existing || File.Exists(Files.DesktopLink),
                Margin = new Thickness(0, 4, 0, 8)
            };
            var startup = new CheckBox {
                Content = "Lancer Vectora ERP au démarrage de Windows",
                IsChecked = Files.Startup(),
                Margin = new Thickness(0, 4, 0, 18)
            };
            panel.Children.Add(desktop);
            panel.Children.Add(startup);

            var buttons = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right };
            buttons.Children.Add(StyleUi.Button("Annuler", delegate { Close(); }, false));
            Button install = null;
            install = StyleUi.Button("Installer et ouvrir", delegate
            {
                install.IsEnabled = false;
                try
                {
                    Program.Install(source, desktop.IsChecked == true, startup.IsChecked == true);
                    Program.Launch(Files.Exe, "--after-install");
                    Close();
                }
                catch (Exception ex)
                {
                    install.IsEnabled = true;
                    MessageBox.Show(this, "L'installation n'a pas pu se terminer.\n\n" + ex.Message, "Vectora ERP");
                }
            }, true);
            install.IsEnabled = server != "";
            install.IsDefault = true;
            buttons.Children.Add(install);
            panel.Children.Add(buttons);
            Content = panel;
        }
    }
}
