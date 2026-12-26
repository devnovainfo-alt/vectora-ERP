using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Markup;
using System.Windows.Media;
using Microsoft.Win32;

[assembly: TargetFramework(".NETFramework,Version=v4.5", FrameworkDisplayName = ".NET Framework 4.5")]
#if TODAY_TASKS
[assembly: AssemblyTitle("Vectora Tâches")]
[assembly: AssemblyDescription("Widget Windows des tâches du jour pour Vectora ERP")]
#else
[assembly: AssemblyTitle("Vectora Agenda")]
[assembly: AssemblyDescription("Widget de calendrier Windows pour Vectora ERP")]
#endif
[assembly: AssemblyProduct("Vectora ERP")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace VectoraAgenda
{
    using Data = Dictionary<string, object>;

    static class J
    {
        static System.Web.Script.Serialization.JavaScriptSerializer Serializer()
        {
            var s = new System.Web.Script.Serialization.JavaScriptSerializer();
            s.MaxJsonLength = 16 * 1024 * 1024;
            return s;
        }

        public static string Write(object value) { return Serializer().Serialize(value); }
        public static Data Read(string value) { return Obj(Serializer().DeserializeObject(value)); }
        public static Data Obj(object value) { return value as Data ?? new Data(); }
        public static object Get(Data d, string key)
        {
            object value;
            return d != null && d.TryGetValue(key, out value) ? value : null;
        }
        public static Data Child(Data d, string key) { return Obj(Get(d, key)); }
        public static string S(Data d, string key)
        {
            object value = Get(d, key);
            return value == null ? "" : Convert.ToString(value, CultureInfo.InvariantCulture);
        }
        public static bool B(Data d, string key)
        {
            object value = Get(d, key);
            return value is bool && (bool)value;
        }
        public static List<Data> Items(Data d, string key)
        {
            var result = new List<Data>();
            var list = Get(d, key) as IEnumerable;
            if (list != null && !(list is string))
                foreach (object item in list)
                    if (item is Data) result.Add((Data)item);
            return result;
        }
        public static Data Map(params object[] values)
        {
            var d = new Data();
            for (int i = 0; i + 1 < values.Length; i += 2) d[(string)values[i]] = values[i + 1];
            return d;
        }
    }

    static class AppIdentity
    {
#if TODAY_TASKS
        public const string Name = "Vectora Tâches";
        public const string Id = "VectoraTasks";
        public const string DataFolder = "Tasks";
        public const string Description = "Tâches du jour et tâches en retard Vectora";
        public const string Intro = "Retrouvez vos tâches du jour et vos tâches en retard directement sur votre bureau Windows.";
#else
        public const string Name = "Vectora Agenda";
        public const string Id = "VectoraAgenda";
        public const string DataFolder = "Agenda";
        public const string Description = "Calendrier, tâches, rendez-vous et rappels commerciaux Vectora";
        public const string Intro = "Retrouvez votre calendrier, vos tâches, vos rendez-vous et vos rappels commerciaux directement sur votre bureau Windows.";
#endif
    }

    static class Store
    {
        public static readonly string InstallDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", AppIdentity.Name);
        public static readonly string DataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Vectora", AppIdentity.DataFolder);
        public static readonly string InstalledExe = Path.Combine(InstallDir, AppIdentity.Id + ".exe");
        public static readonly string DesktopLink = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), AppIdentity.Name + ".lnk");
        public static readonly string StartLink = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.Programs), AppIdentity.Name + ".lnk");
        public const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        public const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + AppIdentity.Id;
        static readonly byte[] Entropy = Encoding.UTF8.GetBytes("VectoraAgenda.v1");

        public static void AtomicWrite(string path, byte[] bytes)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            string temp = path + ".tmp";
            File.WriteAllBytes(temp, bytes);
            if (File.Exists(path)) File.Replace(temp, path, null);
            else File.Move(temp, path);
        }

        public static Data Load(string name, bool secret)
        {
            string path = Path.Combine(DataDir, name);
            try
            {
                if (!File.Exists(path)) return new Data();
                byte[] bytes = File.ReadAllBytes(path);
                if (secret) bytes = ProtectedData.Unprotect(bytes, Entropy, DataProtectionScope.CurrentUser);
                return J.Read(Encoding.UTF8.GetString(bytes));
            }
            catch
            {
                try { File.Delete(path); } catch { }
                return new Data();
            }
        }

        public static void Save(string name, Data value, bool secret)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(J.Write(value));
            if (secret) bytes = ProtectedData.Protect(bytes, Entropy, DataProtectionScope.CurrentUser);
            AtomicWrite(Path.Combine(DataDir, name), bytes);
        }

        public static void Delete(string name)
        {
            string path = Path.Combine(DataDir, name);
            if (File.Exists(path)) File.Delete(path);
        }

        public static string NormalizeServer(string value)
        {
            Uri uri;
            if (!Uri.TryCreate((value ?? "").Trim(), UriKind.Absolute, out uri))
                throw new Exception("Adresse du serveur ERP invalide.");
            bool local = uri.Host == "localhost" || uri.Host == "127.0.0.1" || uri.Host == "[::1]";
            if ((uri.Scheme != "https" && !(uri.Scheme == "http" && local)) ||
                !String.IsNullOrEmpty(uri.UserInfo) || uri.AbsolutePath != "/" ||
                !String.IsNullOrEmpty(uri.Query) || !String.IsNullOrEmpty(uri.Fragment))
                throw new Exception("Utilisez l'adresse HTTPS de votre ERP Vectora.");
            return uri.GetLeftPart(UriPartial.Authority);
        }

        public static string ReadServer(string exe)
        {
            try
            {
                using (var fs = new FileStream(exe, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                {
                    if (fs.Length < 12) return "";
                    var reader = new BinaryReader(fs);
                    fs.Seek(-12, SeekOrigin.End);
                    int length = reader.ReadInt32();
                    string magic = Encoding.ASCII.GetString(reader.ReadBytes(8));
                    if (magic != "VECTCFG1" || length <= 0 || length > 4096 || length > fs.Length - 12) return "";
                    fs.Seek(-12 - length, SeekOrigin.End);
                    string json = Encoding.UTF8.GetString(reader.ReadBytes(length));
                    return NormalizeServer(J.S(J.Read(json), "server"));
                }
            }
            catch { return ""; }
        }

        public static void Shortcut(string path)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            Type type = Type.GetTypeFromProgID("WScript.Shell");
            object shell = Activator.CreateInstance(type);
            object link = type.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { path });
            Type lt = link.GetType();
            lt.InvokeMember("TargetPath", BindingFlags.SetProperty, null, link, new object[] { InstalledExe });
            lt.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, link, new object[] { InstallDir });
            lt.InvokeMember("Description", BindingFlags.SetProperty, null, link, new object[] { AppIdentity.Description });
            lt.InvokeMember("IconLocation", BindingFlags.SetProperty, null, link, new object[] { InstalledExe + ",0" });
            lt.InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);
        }

        public static bool StartsWithWindows()
        {
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(RunKey))
                    return key != null && key.GetValue(AppIdentity.Id) != null;
            }
            catch { return false; }
        }

        public static void SetStartup(bool enabled)
        {
            using (var key = Registry.CurrentUser.CreateSubKey(RunKey))
            {
                if (enabled) key.SetValue(AppIdentity.Id, "\"" + InstalledExe + "\"");
                else key.DeleteValue(AppIdentity.Id, false);
            }
        }
    }

    class HttpResult
    {
        public int Status;
        public Data Body;
        public string Cookie;
    }

    static class Api
    {
        public static HttpResult Send(string server, string path, string token, Data body)
        {
            server = Store.NormalizeServer(server);
            var request = (HttpWebRequest)WebRequest.Create(server + path);
            request.Method = body == null ? "GET" : "POST";
            request.AllowAutoRedirect = false;
            request.Timeout = 15000;
            request.ReadWriteTimeout = 15000;
            request.Accept = "application/json";
            request.UserAgent = AppIdentity.Id + "/1.0";
            request.Headers[HttpRequestHeader.CacheControl] = "no-cache";
            if (!String.IsNullOrEmpty(token)) request.Headers[HttpRequestHeader.Cookie] = "boostera_session=" + token;

            using (var timer = new Timer(delegate { try { request.Abort(); } catch { } }, null, 20000, Timeout.Infinite))
            {
                if (body != null)
                {
                    byte[] bytes = Encoding.UTF8.GetBytes(J.Write(body));
                    request.ContentType = "application/json; charset=utf-8";
                    request.ContentLength = bytes.Length;
                    using (var stream = request.GetRequestStream()) stream.Write(bytes, 0, bytes.Length);
                }

                HttpWebResponse response;
                try { response = (HttpWebResponse)request.GetResponse(); }
                catch (WebException ex)
                {
                    response = ex.Response as HttpWebResponse;
                    if (response == null) throw;
                }

                using (response)
                {
                    var result = new HttpResult();
                    result.Status = (int)response.StatusCode;
                    result.Body = new Data();
                    string cookies = response.Headers["Set-Cookie"] ?? "";
                    var match = System.Text.RegularExpressions.Regex.Match(cookies, @"(?:^|,\s*)boostera_session=([^;,\s]+)");
                    if (match.Success) result.Cookie = match.Groups[1].Value;

                    using (var stream = response.GetResponseStream())
                    using (var memory = new MemoryStream())
                    {
                        if (stream != null)
                        {
                            byte[] buffer = new byte[8192];
                            int count;
                            while ((count = stream.Read(buffer, 0, buffer.Length)) > 0)
                            {
                                if (memory.Length + count > 5 * 1024 * 1024)
                                    throw new IOException("Réponse du serveur trop volumineuse.");
                                memory.Write(buffer, 0, count);
                            }
                        }
                        string text = Encoding.UTF8.GetString(memory.ToArray());
                        try { result.Body = J.Read(text); }
                        catch
                        {
                            if (result.Status >= 200 && result.Status < 300)
                                throw new IOException("Réponse inattendue du serveur ERP.");
                        }
                    }
                    return result;
                }
            }
        }

        public static DateTime TokenExpiry(string token)
        {
            try
            {
                string part = token.Split('.')[1].Replace('-', '+').Replace('_', '/');
                part = part.PadRight(part.Length + (4 - part.Length % 4) % 4, '=');
                Data payload = J.Read(Encoding.UTF8.GetString(Convert.FromBase64String(part)));
                long exp = Convert.ToInt64(J.Get(payload, "exp"), CultureInfo.InvariantCulture);
                return new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddSeconds(exp);
            }
            catch { return DateTime.MinValue; }
        }
    }

    static class UI
    {
        public static readonly CultureInfo Fr = CultureInfo.GetCultureInfo("fr-FR");
        public static SolidColorBrush Brush(string hex)
        {
            var b = new SolidColorBrush((Color)ColorConverter.ConvertFromString(hex));
            b.Freeze();
            return b;
        }

        static Style buttonStyle;
        public static Style ButtonStyle
        {
            get
            {
                if (buttonStyle == null)
                {
                    buttonStyle = (Style)XamlReader.Parse(@"
<Style xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation'
       xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml' TargetType='Button'>
  <Setter Property='Cursor' Value='Hand'/>
  <Setter Property='FocusVisualStyle' Value='{x:Null}'/>
  <Setter Property='Template'>
    <Setter.Value>
      <ControlTemplate TargetType='Button'>
        <Border x:Name='border' Background='{TemplateBinding Background}'
                BorderBrush='{TemplateBinding BorderBrush}'
                BorderThickness='{TemplateBinding BorderThickness}'
                CornerRadius='8' Padding='{TemplateBinding Padding}'>
          <ContentPresenter HorizontalAlignment='{TemplateBinding HorizontalContentAlignment}'
                            VerticalAlignment='Center'/>
        </Border>
        <ControlTemplate.Triggers>
          <Trigger Property='IsMouseOver' Value='True'>
            <Setter TargetName='border' Property='Opacity' Value='0.78'/>
          </Trigger>
          <Trigger Property='IsKeyboardFocused' Value='True'>
            <Setter TargetName='border' Property='BorderBrush' Value='#6366F1'/>
            <Setter TargetName='border' Property='BorderThickness' Value='1'/>
          </Trigger>
          <Trigger Property='IsEnabled' Value='False'>
            <Setter TargetName='border' Property='Opacity' Value='0.4'/>
          </Trigger>
        </ControlTemplate.Triggers>
      </ControlTemplate>
    </Setter.Value>
  </Setter>
</Style>");
                }
                return buttonStyle;
            }
        }

        public static TextBlock Text(string text, double size, string color, bool bold)
        {
            return new TextBlock {
                Text = text ?? "",
                FontSize = size,
                Foreground = Brush(color),
                FontWeight = bold ? FontWeights.SemiBold : FontWeights.Normal,
                TextWrapping = TextWrapping.Wrap,
                VerticalAlignment = VerticalAlignment.Center
            };
        }

        public static TextBlock Line(string text, double size, string color, bool bold)
        {
            var t = Text(text, size, color, bold);
            t.TextWrapping = TextWrapping.NoWrap;
            t.TextTrimming = TextTrimming.CharacterEllipsis;
            return t;
        }

        public static Button Button(object content, string name, Action action, string background, string foreground)
        {
            var b = new Button {
                Content = content,
                Style = ButtonStyle,
                Background = Brush(background),
                Foreground = Brush(foreground),
                BorderBrush = Brush("Transparent"),
                BorderThickness = new Thickness(0),
                Padding = new Thickness(8, 5, 8, 5),
                FontSize = 12,
                HorizontalContentAlignment = HorizontalAlignment.Center,
                ToolTip = name
            };
            System.Windows.Automation.AutomationProperties.SetName(b, name);
            if (action != null) b.Click += delegate { action(); };
            return b;
        }

        public static void Name(DependencyObject element, string name)
        {
            System.Windows.Automation.AutomationProperties.SetName(element, name);
        }
    }

    static class Program
    {
        public const string MutexName = @"Local\" + AppIdentity.Id + @".Instance";
        public const string ShowName = @"Local\" + AppIdentity.Id + @".Show";
        public const string ExitName = @"Local\" + AppIdentity.Id + @".Exit";

        [STAThread]
        public static int Main(string[] args)
        {
            try
            {
                ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12 | (SecurityProtocolType)12288;
            }
            catch (NotSupportedException)
            {
                ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            }

            var app = new Application();
            app.ShutdownMode = ShutdownMode.OnMainWindowClose;
            app.DispatcherUnhandledException += delegate(object sender, System.Windows.Threading.DispatcherUnhandledExceptionEventArgs e)
            {
                MessageBox.Show("Une erreur est survenue dans " + AppIdentity.Name + ".\n\n" + e.Exception.Message,
                    AppIdentity.Name, MessageBoxButton.OK, MessageBoxImage.Error);
                e.Handled = true;
            };

            try
            {
                string current = Path.GetFullPath(Assembly.GetExecutingAssembly().Location);
                if (args.Contains("--uninstall"))
                {
                    Uninstall(current);
                    return 0;
                }

                bool installed = String.Equals(current, Path.GetFullPath(Store.InstalledExe), StringComparison.OrdinalIgnoreCase);
                if (!installed && !args.Contains("--portable") && !args.Contains("--integrated"))
                {
                    var installer = new InstallerWindow(current);
                    app.MainWindow = installer;
                    app.Run(installer);
                    return 0;
                }

                using (var mutex = new Mutex(false, MutexName))
                {
                    bool acquired;
                    try { acquired = mutex.WaitOne(args.Contains("--after-install") ? 5000 : 0); }
                    catch (AbandonedMutexException) { acquired = true; }
                    if (!acquired)
                    {
                        Signal(ShowName);
                        return 0;
                    }
                    try
                    {
                        var window = new WidgetWindow(current);
                        app.MainWindow = window;
                        app.Run(window);
                    }
                    finally { mutex.ReleaseMutex(); }
                }
                return 0;
            }
            catch (Exception ex)
            {
                MessageBox.Show("Impossible de démarrer " + AppIdentity.Name + ".\n\n" + ex.Message,
                    AppIdentity.Name, MessageBoxButton.OK, MessageBoxImage.Error);
                return 1;
            }
        }

        public static void Signal(string name)
        {
            try
            {
                using (var handle = EventWaitHandle.OpenExisting(name)) handle.Set();
            }
            catch (WaitHandleCannotBeOpenedException) { }
        }

        public static void StopRunningWidget()
        {
            Signal(ExitName);
            using (var mutex = new Mutex(false, MutexName))
            {
                bool acquired;
                try { acquired = mutex.WaitOne(8000); }
                catch (AbandonedMutexException) { acquired = true; }
                if (!acquired) throw new Exception("Fermez " + AppIdentity.Name + ", puis réessayez.");
                mutex.ReleaseMutex();
            }

            // The widget releases its mutex during shutdown; wait until Windows
            // also releases the executable file before replacing or removing it.
            int self = Process.GetCurrentProcess().Id;
            foreach (var process in Process.GetProcessesByName(AppIdentity.Id))
            {
                using (process)
                {
                    try
                    {
                        if (process.Id == self) continue;
                        string path = process.MainModule.FileName;
                        if (String.Equals(path, Store.InstalledExe, StringComparison.OrdinalIgnoreCase))
                        {
                            if (!process.WaitForExit(8000))
                                throw new Exception("Fermez " + AppIdentity.Name + ", puis réessayez.");
                        }
                    }
                    catch (InvalidOperationException) { }
                    catch (System.ComponentModel.Win32Exception) { }
                }
            }
        }

        public static void Uninstall(string current)
        {
            if (MessageBox.Show("Désinstaller " + AppIdentity.Name + " et supprimer les données enregistrées sur cet ordinateur ?",
                AppIdentity.Name, MessageBoxButton.YesNo, MessageBoxImage.Question) != MessageBoxResult.Yes) return;

            StopRunningWidget();
            Store.SetStartup(false);
            if (File.Exists(Store.DesktopLink)) File.Delete(Store.DesktopLink);
            if (File.Exists(Store.StartLink)) File.Delete(Store.StartLink);
            Registry.CurrentUser.DeleteSubKeyTree(Store.UninstallKey, false);
            if (Directory.Exists(Store.DataDir)) Directory.Delete(Store.DataDir, true);

            // Remove only the installed executable after this process exits.
            string command = "/c ping 127.0.0.1 -n 3 > nul & del /f /q \"" + Store.InstalledExe +
                "\" & rmdir \"" + Store.InstallDir + "\"";
            var info = new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "cmd.exe"), command);
            info.CreateNoWindow = true;
            info.UseShellExecute = false;
            info.WindowStyle = ProcessWindowStyle.Hidden;
            Process.Start(info);
            MessageBox.Show(AppIdentity.Name + " a été désinstallé.", AppIdentity.Name);
        }
    }

    class InstallerWindow : Window
    {
        public InstallerWindow(string source)
        {
            Title = "Installer " + AppIdentity.Name;
            Width = 440;
            SizeToContent = SizeToContent.Height;
            ResizeMode = ResizeMode.NoResize;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            Background = UI.Brush("#F3F6FC");
            FontFamily = new FontFamily("Segoe UI");

            var panel = new StackPanel { Margin = new Thickness(28) };
            panel.Children.Add(UI.Text("VECTORA DIGITAL", 12, "#4F46E5", true));
            var title = UI.Text(File.Exists(Store.InstalledExe) ? "Mettre à jour " + AppIdentity.Name : "Installer " + AppIdentity.Name, 24, "#0F172A", true);
            title.Margin = new Thickness(0, 8, 0, 10);
            panel.Children.Add(title);
            panel.Children.Add(UI.Text(AppIdentity.Intro, 14, "#475569", false));

            string server = Store.ReadServer(source);
            var address = UI.Text(server == "" ? "Adresse du serveur introuvable. Téléchargez à nouveau le widget depuis l'ERP." : "Serveur ERP : " + server,
                12, server == "" ? "#B91C1C" : "#475569", false);
            address.Margin = new Thickness(0, 16, 0, 16);
            panel.Children.Add(address);

            var desktop = new CheckBox { Content = "Créer un raccourci sur le Bureau", IsChecked = true, Margin = new Thickness(0, 4, 0, 8) };
            var startup = new CheckBox { Content = "Lancer " + AppIdentity.Name + " au démarrage de Windows", IsChecked = Store.StartsWithWindows(), Margin = new Thickness(0, 4, 0, 8) };
            panel.Children.Add(desktop);
            panel.Children.Add(startup);

            var note = UI.Text("Installation pour votre compte Windows, sans droits administrateur.", 11, "#64748B", false);
            note.Margin = new Thickness(0, 8, 0, 18);
            panel.Children.Add(note);

            var buttons = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right };
            var cancel = UI.Button("Annuler", "Annuler", delegate { Close(); }, "#E2E8F0", "#334155");
            cancel.Padding = new Thickness(14, 9, 14, 9);
            cancel.Margin = new Thickness(0, 0, 8, 0);
            Button install = null;
            install = UI.Button("Installer et ouvrir", "Installer et ouvrir", delegate
            {
                install.IsEnabled = false;
                try
                {
                    Program.StopRunningWidget();
                    Directory.CreateDirectory(Store.InstallDir);
                    string previous = Store.ReadServer(Store.InstalledExe);
                    if (previous != "" && previous != server)
                    {
                        Store.Delete("session.dat");
                        Store.Delete("cache.dat");
                    }
                    for (int attempt = 0; ; attempt++)
                    {
                        try
                        {
                            File.Copy(source, Store.InstalledExe, true);
                            break;
                        }
                        catch (IOException)
                        {
                            if (attempt >= 19) throw;
                            Thread.Sleep(250);
                        }
                    }
                    if (desktop.IsChecked == true) Store.Shortcut(Store.DesktopLink);
                    else if (File.Exists(Store.DesktopLink)) File.Delete(Store.DesktopLink);
                    Store.Shortcut(Store.StartLink);
                    Store.SetStartup(startup.IsChecked == true);

                    using (var key = Registry.CurrentUser.CreateSubKey(Store.UninstallKey))
                    {
                        key.SetValue("DisplayName", AppIdentity.Name);
                        key.SetValue("DisplayVersion", "1.0.0");
                        key.SetValue("Publisher", "Vectora Digital");
                        key.SetValue("DisplayIcon", Store.InstalledExe);
                        key.SetValue("InstallLocation", Store.InstallDir);
                        key.SetValue("UninstallString", "\"" + Store.InstalledExe + "\" --uninstall");
                        key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                        key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                    }
                    Process.Start(new ProcessStartInfo(Store.InstalledExe, "--after-install") {
                        UseShellExecute = true,
                        WorkingDirectory = Store.InstallDir
                    });
                    Close();
                }
                catch (Exception ex)
                {
                    install.IsEnabled = true;
                    MessageBox.Show(this, "L'installation n'a pas pu se terminer.\n\n" + ex.Message,
                        AppIdentity.Name, MessageBoxButton.OK, MessageBoxImage.Error);
                }
            }, "#4F46E5", "#FFFFFF");
            install.Padding = new Thickness(16, 9, 16, 9);
            install.IsEnabled = server != "";
            install.IsDefault = true;
            buttons.Children.Add(cancel);
            buttons.Children.Add(install);
            panel.Children.Add(buttons);
            Content = panel;
        }
    }
}
