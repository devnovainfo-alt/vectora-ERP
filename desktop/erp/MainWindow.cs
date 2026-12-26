using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace VectoraERP
{
    using Data = Dictionary<string, object>;

    class MainWindow : Window
    {
        readonly string server;
        readonly Uri origin;
        readonly Data settings;
        readonly string settingsPath = Path.Combine(Files.DataDir, "settings.json");
        readonly string privatePath = Path.Combine(Files.DataDir, "private.dat");
        readonly string cacheDir = Path.Combine(Files.DataDir, "static-cache");
        readonly Dictionary<string, CachedAsset> memoryCache = new Dictionary<string, CachedAsset>();
        readonly object cacheLock = new object();

        WebView2 web;
        CoreWebView2 core;
        Grid content;
        Border overlay;
        TextBlock overlayTitle, overlayText, statusText;
        Button retryButton, runtimeButton, backButton, forwardButton, updateButton;
        System.Windows.Forms.NotifyIcon tray;
        DispatcherTimer timer;
        EventWaitHandle showEvent, exitEvent, openEvent;

        string requestedPath;
        string lastNavigation = "";
        string currentToken = "";
        string owner = "";
        string lastSharedToken = "";
        string localHash = "";
        string availableHash = "";
        bool initialized, closed, quitting, checkingSession, checkingConnection, checkingUpdate;
        bool offline, sessionKnown;
        int cacheGeneration;
        int cacheWrites;
        long memoryBytes;
        DateTime lastConnectionCheck = DateTime.MinValue;
        DateTime lastUpdateCheck = DateTime.MinValue;
        DateTime lastChange = DateTime.MinValue;
        bool changePending;
        DateTime started = DateTime.UtcNow;

        class CachedAsset
        {
            public byte[] Bytes;
            public string Headers;
        }

        public MainWindow(string serverAddress, string open)
        {
            server = serverAddress;
            origin = new Uri(server);
            requestedPath = open;
            settings = Files.Load(settingsPath, false);
            Data saved = Files.Load(privatePath, true);
            owner = Json.S(saved, "owner");
            lastSharedToken = Json.S(saved, "token");

            Title = "Vectora ERP";
            FontFamily = new FontFamily("Segoe UI");
            Background = StyleUi.Brush("#F3F6FC");
            Rect area = SystemParameters.WorkArea;
            MinWidth = Math.Min(760, area.Width);
            MinHeight = Math.Min(500, area.Height);
            Width = Math.Min(Number("width", 1280), area.Width);
            Height = Math.Min(Number("height", 800), area.Height);
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            if (settings.ContainsKey("left") && settings.ContainsKey("top"))
            {
                double left = Number("left", area.Left), top = Number("top", area.Top);
                if (left >= SystemParameters.VirtualScreenLeft &&
                    top >= SystemParameters.VirtualScreenTop &&
                    left + 100 < SystemParameters.VirtualScreenLeft + SystemParameters.VirtualScreenWidth &&
                    top + 100 < SystemParameters.VirtualScreenTop + SystemParameters.VirtualScreenHeight)
                {
                    WindowStartupLocation = WindowStartupLocation.Manual;
                    Left = left;
                    Top = top;
                }
            }
            if (!settings.ContainsKey("maximized") || Json.B(settings, "maximized"))
                WindowState = WindowState.Maximized;

            try
            {
                using (var icon = System.Drawing.Icon.ExtractAssociatedIcon(Files.Exe))
                {
                    if (icon != null)
                        Icon = System.Windows.Interop.Imaging.CreateBitmapSourceFromHIcon(
                            icon.Handle, Int32Rect.Empty, System.Windows.Media.Imaging.BitmapSizeOptions.FromEmptyOptions());
                }
            }
            catch { }

            var root = new Grid();
            root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
            root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

            var toolbar = new DockPanel { LastChildFill = true, Margin = new Thickness(8, 5, 8, 5) };
            var navigation = new StackPanel { Orientation = Orientation.Horizontal };
            var brand = StyleUi.Text("VECTORA ERP", 13, "#4F46E5", true);
            brand.Margin = new Thickness(4, 0, 12, 0);
            navigation.Children.Add(brand);
            backButton = StyleUi.Button("←", delegate { if (core != null && core.CanGoBack) core.GoBack(); }, false);
            backButton.ToolTip = "Précédent (Alt + ←)";
            System.Windows.Automation.AutomationProperties.SetName(backButton, "Précédent");
            forwardButton = StyleUi.Button("→", delegate { if (core != null && core.CanGoForward) core.GoForward(); }, false);
            forwardButton.ToolTip = "Suivant (Alt + →)";
            System.Windows.Automation.AutomationProperties.SetName(forwardButton, "Suivant");
            backButton.IsEnabled = false;
            forwardButton.IsEnabled = false;
            navigation.Children.Add(backButton);
            navigation.Children.Add(forwardButton);
            navigation.Children.Add(StyleUi.Button("Accueil", delegate { Navigate("/dashboard"); }, false));
            var refresh = StyleUi.Button("Actualiser", delegate { Retry(); }, false);
            refresh.ToolTip = "Actualiser (F5)";
            navigation.Children.Add(refresh);
            DockPanel.SetDock(navigation, Dock.Left);
            toolbar.Children.Add(navigation);

            var actions = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right };
            updateButton = StyleUi.Button("Mise à jour disponible", delegate { InstallUpdate(); }, true);
            updateButton.Visibility = Visibility.Collapsed;
            actions.Children.Add(updateButton);
            actions.Children.Add(StyleUi.Button("Widget calendrier", delegate { OpenWidget(true); }, true));
            actions.Children.Add(StyleUi.Button("Tâches du jour", delegate { OpenTasksWidget(true); }, false));
            Button options = null;
            options = StyleUi.Button("Options", delegate { ShowOptions(options); }, false);
            actions.Children.Add(options);
            toolbar.Children.Add(actions);

            var topBar = new Border {
                Background = Brushes.White,
                BorderBrush = StyleUi.Brush("#E2E8F0"),
                BorderThickness = new Thickness(0, 0, 0, 1),
                Child = toolbar
            };
            root.Children.Add(topBar);

            content = new Grid();
            Grid.SetRow(content, 1);
            web = new WebView2 { DefaultBackgroundColor = System.Drawing.Color.FromArgb(243, 246, 252) };
            content.Children.Add(web);

            var message = new StackPanel {
                Width = 480,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center
            };
            overlayTitle = StyleUi.Text("Ouverture de Vectora ERP…", 24, "#0F172A", true);
            overlayTitle.TextAlignment = TextAlignment.Center;
            overlayText = StyleUi.Text("", 14, "#475569", false);
            overlayText.TextAlignment = TextAlignment.Center;
            overlayText.Margin = new Thickness(0, 12, 0, 20);
            retryButton = StyleUi.Button("Réessayer", delegate { Retry(); }, true);
            retryButton.HorizontalAlignment = HorizontalAlignment.Center;
            retryButton.Visibility = Visibility.Collapsed;
            runtimeButton = StyleUi.Button("Installer Microsoft Edge WebView2", delegate {
                OpenExternal("https://developer.microsoft.com/microsoft-edge/webview2/");
            }, false);
            runtimeButton.HorizontalAlignment = HorizontalAlignment.Center;
            runtimeButton.Margin = new Thickness(0, 10, 0, 0);
            runtimeButton.Visibility = Visibility.Collapsed;
            message.Children.Add(overlayTitle);
            message.Children.Add(overlayText);
            message.Children.Add(retryButton);
            message.Children.Add(runtimeButton);
            overlay = new Border { Background = StyleUi.Brush("#F3F6FC"), Child = message };
            content.Children.Add(overlay);
            root.Children.Add(content);

            statusText = StyleUi.Text("Démarrage…", 11, "#64748B", false);
            statusText.Margin = new Thickness(12, 3, 12, 3);
            statusText.TextWrapping = TextWrapping.NoWrap;
            statusText.TextTrimming = TextTrimming.CharacterEllipsis;
            Grid.SetRow(statusText, 2);
            root.Children.Add(statusText);
            Content = root;

            showEvent = new EventWaitHandle(false, EventResetMode.AutoReset, Program.ShowName);
            exitEvent = new EventWaitHandle(false, EventResetMode.AutoReset, Program.ExitName);
            openEvent = new EventWaitHandle(false, EventResetMode.AutoReset, Program.OpenName);
            BuildTray();

            timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(700) };
            timer.Tick += delegate { Tick(); };
            timer.Start();

            Loaded += async delegate
            {
                await Initialize();
            };
            Closing += OnClosing;
            Closed += delegate
            {
                closed = true;
                timer.Stop();
                if (tray != null) { tray.Visible = false; tray.Dispose(); }
                try { web.Dispose(); } catch { }
                showEvent.Dispose();
                exitEvent.Dispose();
                openEvent.Dispose();
            };
            StateChanged += delegate
            {
                if (core == null) return;
                try
                {
                    core.MemoryUsageTargetLevel = WindowState == WindowState.Minimized
                        ? CoreWebView2MemoryUsageTargetLevel.Low
                        : CoreWebView2MemoryUsageTargetLevel.Normal;
                }
                catch { }
                if (WindowState != WindowState.Minimized) CheckConnection(true);
            };
        }

        double Number(string key, double fallback)
        {
            double value;
            return Double.TryParse(Json.S(settings, key), NumberStyles.Float, CultureInfo.InvariantCulture, out value)
                && !Double.IsNaN(value) && !Double.IsInfinity(value) ? value : fallback;
        }

        void SaveSettings()
        {
            try
            {
                if (WindowState == WindowState.Normal && IsVisible)
                {
                    settings["left"] = Left;
                    settings["top"] = Top;
                    settings["width"] = ActualWidth > 0 ? ActualWidth : Width;
                    settings["height"] = ActualHeight > 0 ? ActualHeight : Height;
                }
                if (WindowState != WindowState.Minimized)
                    settings["maximized"] = WindowState == WindowState.Maximized;
                Files.Save(settingsPath, settings, false);
            }
            catch { }
        }

        void BuildTray()
        {
            tray = new System.Windows.Forms.NotifyIcon();
            try { tray.Icon = System.Drawing.Icon.ExtractAssociatedIcon(Files.Exe); }
            catch { tray.Icon = System.Drawing.SystemIcons.Application; }
            tray.Text = "Vectora ERP";
            var menu = new System.Windows.Forms.ContextMenuStrip();
            menu.Items.Add("Ouvrir Vectora ERP", null, delegate { Dispatcher.BeginInvoke(new Action(ShowMain)); });
            menu.Items.Add("Widget calendrier", null, delegate { Dispatcher.BeginInvoke(new Action(delegate { OpenWidget(true); })); });
            menu.Items.Add("Tâches du jour", null, delegate { Dispatcher.BeginInvoke(new Action(delegate { OpenTasksWidget(true); })); });
            menu.Items.Add(new System.Windows.Forms.ToolStripSeparator());
            menu.Items.Add("Quitter", null, delegate { Dispatcher.BeginInvoke(new Action(Quit)); });
            tray.ContextMenuStrip = menu;
            tray.DoubleClick += delegate { Dispatcher.BeginInvoke(new Action(ShowMain)); };
            tray.Visible = true;
        }

        void ShowMain()
        {
            Show();
            if (WindowState == WindowState.Minimized)
                WindowState = Json.B(settings, "maximized") ? WindowState.Maximized : WindowState.Normal;
            Activate();
            if (core != null)
            {
                try { core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Normal; } catch { }
            }
        }

        void OnClosing(object sender, CancelEventArgs e)
        {
            RememberWidgetState();
            SaveSettings();
            if (!quitting && Json.B(settings, "background"))
            {
                e.Cancel = true;
                Hide();
                if (core != null)
                {
                    try { core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Low; } catch { }
                }
            }
        }

        void Quit()
        {
            quitting = true;
            Close();
        }

        MenuItem Item(string text, Action action)
        {
            var item = new MenuItem { Header = text };
            item.Click += delegate { action(); };
            return item;
        }

        MenuItem Toggle(string text, bool value, Action<bool> action)
        {
            var item = new MenuItem { Header = text, IsCheckable = true, IsChecked = value };
            item.Click += delegate
            {
                try { action(item.IsChecked); SaveSettings(); }
                catch (Exception ex) { MessageBox.Show(this, ex.Message, "Vectora ERP"); }
            };
            return item;
        }

        void ShowOptions(Button anchor)
        {
            var menu = new ContextMenu { PlacementTarget = anchor, Placement = System.Windows.Controls.Primitives.PlacementMode.Bottom };
            menu.Items.Add(Toggle("Ouvrir le widget au démarrage de l'application", Json.B(settings, "openWidget"),
                delegate(bool value) { settings["openWidget"] = value; }));
            menu.Items.Add(Toggle("Garder l'application en arrière-plan à la fermeture", Json.B(settings, "background"),
                delegate(bool value) { settings["background"] = value; }));
            menu.Items.Add(Toggle("Lancer au démarrage de Windows", Files.Startup(), Files.SetStartup));
            menu.Items.Add(new Separator());
            menu.Items.Add(Item("Synchroniser maintenant", delegate { Synchronize(); }));
            menu.Items.Add(Item("Vider le cache des fichiers statiques", delegate
            {
                ClearStaticCache();
                statusText.Text = "Cache des fichiers statiques vidé";
            }));
            menu.Items.Add(Item("Ouvrir dans le navigateur", delegate
            {
                string path = core != null ? CurrentPath() : "";
                OpenExternal(server + (path == "" ? "/dashboard" : path));
            }));
            menu.Items.Add(new Separator());
            menu.Items.Add(Item("Rechercher des mises à jour", delegate { CheckUpdate(true); }));
            menu.Items.Add(Item("Désinstaller Vectora ERP", delegate
            {
                Program.Launch(Files.Exe, "--uninstall");
            }));
            menu.Items.Add(new Separator());
            menu.Items.Add(Item("Quitter", Quit));
            menu.IsOpen = true;
        }

        void ShowOverlay(string title, string text, bool retry, bool runtime)
        {
            overlayTitle.Text = title;
            overlayText.Text = text;
            retryButton.Visibility = retry ? Visibility.Visible : Visibility.Collapsed;
            runtimeButton.Visibility = runtime ? Visibility.Visible : Visibility.Collapsed;
            overlay.Visibility = Visibility.Visible;
            web.Visibility = Visibility.Hidden;
        }

        void HideOverlay()
        {
            overlay.Visibility = Visibility.Collapsed;
            web.Visibility = Visibility.Visible;
        }

        bool initializing;

        async Task Initialize()
        {
            if (initializing || initialized || closed) return;
            initializing = true;
            try
            {
                CoreWebView2Environment.SetLoaderDllFolderPath(Files.InstallDir);
                string browserFolder = null;
                try { CoreWebView2Environment.GetAvailableBrowserVersionString(null); }
                catch (WebView2RuntimeNotFoundException)
                {
                    browserFolder = FindEdgeRuntime();
                    if (browserFolder == null)
                    {
                        ShowOverlay("Microsoft Edge WebView2 est requis",
                            "Installez le composant Microsoft Edge WebView2, puis cliquez sur Réessayer.", true, true);
                        statusText.Text = "Composant Windows manquant";
                        return;
                    }
                }

                var options = new CoreWebView2EnvironmentOptions { Language = "fr" };
                var environment = await CoreWebView2Environment.CreateAsync(
                    browserFolder, Path.Combine(Files.DataDir, "WebView"), options);
                if (closed) return;
                await web.EnsureCoreWebView2Async(environment);
                if (closed) return;
                core = web.CoreWebView2;
                core.Settings.AreHostObjectsAllowed = false;
                core.Settings.IsWebMessageEnabled = true;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.IsPasswordAutosaveEnabled = false;
                core.Settings.UserAgent = core.Settings.UserAgent + " VectoraDesktop/" + Program.Version;

                core.NavigationStarting += OnNavigationStarting;
                core.NavigationCompleted += OnNavigationCompleted;
                core.SourceChanged += async delegate
                {
                    RememberPage();
                    await SyncSession(false);
                };
                core.HistoryChanged += delegate
                {
                    backButton.IsEnabled = core.CanGoBack;
                    forwardButton.IsEnabled = core.CanGoForward;
                };
                core.NewWindowRequested += OnNewWindow;
                core.WebMessageReceived += OnWebMessage;
                core.PermissionRequested += delegate(object sender, CoreWebView2PermissionRequestedEventArgs e)
                {
                    if (!SameOrigin(e.Uri)) e.State = CoreWebView2PermissionState.Deny;
                };
                core.LaunchingExternalUriScheme += delegate(object sender, CoreWebView2LaunchingExternalUriSchemeEventArgs e)
                {
                    e.Cancel = true;
                    if (e.IsUserInitiated) OpenExternal(e.Uri);
                };
                core.WebResourceRequested += OnResourceRequested;
                core.WebResourceResponseReceived += OnResourceReceived;
                core.AddWebResourceRequestedFilter(server + "/_next/static/*",
                    CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
                core.ProcessFailed += delegate(object sender, CoreWebView2ProcessFailedEventArgs e)
                {
                    if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited ||
                        e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
                    {
                        ShowOverlay("L'affichage de Vectora ERP s'est interrompu",
                            "Cliquez sur Réessayer pour rouvrir l'application.", true, false);
                        if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
                            browserFailed = true;
                    }
                };

                initialized = true;
                await SyncSession(false);
                string path = requestedPath != "" ? requestedPath : Program.SafePath(Json.S(settings, "lastPage"));
                requestedPath = "";
                Navigate(path == "" ? "/dashboard" : path);

                if (Json.B(settings, "widgetWasOpen") || Json.B(settings, "openWidget"))
                    OpenWidget(false);
                if (Json.B(settings, "tasksWidgetWasOpen"))
                    OpenTasksWidget(false);

                await Task.Run(new Action(delegate
                {
                    try
                    {
                        localHash = Files.Hash(Files.BaseBytes(File.ReadAllBytes(Files.Exe)));
                        PruneCache();
                    }
                    catch { }
                }));
            }
            catch (Exception ex)
            {
                if (!closed)
                {
                    ShowOverlay("Impossible d'ouvrir Vectora ERP", ex.Message, true, false);
                    statusText.Text = "Erreur de démarrage";
                }
            }
            finally { initializing = false; }
        }

        bool browserFailed;

        static string FindEdgeRuntime()
        {
            var candidates = new List<string>();
            foreach (string root in new[] {
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData) })
            {
                if (String.IsNullOrEmpty(root)) continue;
                foreach (string product in new[] { "EdgeWebView\\Application", "EdgeCore", "Edge\\Application" })
                {
                    string dir = Path.Combine(root, "Microsoft", product);
                    try
                    {
                        if (!Directory.Exists(dir)) continue;
                        foreach (string versionDir in Directory.GetDirectories(dir))
                        {
                            Version version;
                            if (Version.TryParse(Path.GetFileName(versionDir), out version) &&
                                File.Exists(Path.Combine(versionDir, "msedgewebview2.exe")))
                                candidates.Add(versionDir);
                        }
                    }
                    catch { }
                }
            }
            return candidates.OrderByDescending(p => new Version(Path.GetFileName(p))).FirstOrDefault();
        }

        bool SameOrigin(string value)
        {
            Uri uri;
            if (!Uri.TryCreate(value, UriKind.Absolute, out uri)) return false;
            return (uri.Scheme == "http" || uri.Scheme == "https") &&
                String.Equals(uri.Scheme, origin.Scheme, StringComparison.OrdinalIgnoreCase) &&
                String.Equals(uri.Host, origin.Host, StringComparison.OrdinalIgnoreCase) &&
                uri.Port == origin.Port && uri.UserInfo == "";
        }

        bool InternalUrl(string value)
        {
            if (SameOrigin(value)) return true;
            if (value != null && value.StartsWith("blob:", StringComparison.OrdinalIgnoreCase))
                return SameOrigin(value.Substring(5));
            return false;
        }

        void OpenExternal(string value)
        {
            Uri uri;
            if (!Uri.TryCreate(value, UriKind.Absolute, out uri)) return;
            if (uri.Scheme != "https" && uri.Scheme != "http" && uri.Scheme != "mailto" && uri.Scheme != "tel") return;
            try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); }
            catch (Exception ex) { statusText.Text = "Impossible d'ouvrir le lien : " + ex.Message; }
        }

        void Navigate(string path)
        {
            path = Program.SafePath(path);
            if (path == "") return;
            if (core == null) { requestedPath = path; return; }
            lastNavigation = server + path;
            core.Navigate(lastNavigation);
        }

        string CurrentPath()
        {
            if (core == null || !SameOrigin(core.Source)) return "";
            var uri = new Uri(core.Source);
            return uri.PathAndQuery;
        }

        void RememberPage()
        {
            if (core == null || !SameOrigin(core.Source)) return;
            var uri = new Uri(core.Source);
            string path = uri.AbsolutePath;
            if (path == "/login" || path.StartsWith("/api/") || path == "/offline" ||
                path == "/" || Path.HasExtension(path)) return;
            settings["lastPage"] = uri.PathAndQuery;
        }

        void OnNavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            if (InternalUrl(e.Uri) || e.Uri == "about:blank")
            {
                if (SameOrigin(e.Uri)) lastNavigation = e.Uri;
                statusText.Text = "Chargement…";
                return;
            }
            e.Cancel = true;
            if (e.IsUserInitiated || e.IsRedirected) OpenExternal(e.Uri);
        }

        async void OnNavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (closed) return;
            await SyncSession(false);
            if (closed) return;
            if (e.IsSuccess)
            {
                HideOverlay();
                RememberPage();
                SaveSettings();
                if (!offline) statusText.Text = "Connecté à " + origin.Host;
                else statusText.Text = "Hors connexion · Les données enregistrées restent disponibles";
                return;
            }
            if (e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;

            // The ERP can return an HTTP error page that explains the problem.
            if (e.HttpStatusCode >= 400 && e.HttpStatusCode < 500)
            {
                HideOverlay();
                statusText.Text = "La page a répondu avec le code " + e.HttpStatusCode;
                return;
            }

            bool certificate = e.WebErrorStatus.ToString().StartsWith("Certificate", StringComparison.Ordinal);
            if (!certificate)
            {
                offline = true;
                ShowOverlay("Vectora ERP est momentanément inaccessible",
                    "Vérifiez votre connexion Internet. L'application se reconnectera automatiquement dès que le serveur sera disponible.",
                    true, false);
                statusText.Text = "Hors connexion";
            }
            else
            {
                ShowOverlay("Connexion sécurisée impossible",
                    "Le certificat du serveur ERP n'a pas pu être vérifié.", true, false);
                statusText.Text = "Erreur de certificat";
            }
        }

        void OnNewWindow(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            if (InternalUrl(e.Uri))
            {
                string target = e.Uri;
                Dispatcher.BeginInvoke(new Action(delegate { if (!closed) core.Navigate(target); }));
            }
            else if (e.IsUserInitiated) OpenExternal(e.Uri);
        }

        async void Retry()
        {
            if (browserFailed)
            {
                Program.Launch(Files.Exe, "--after-install");
                Quit();
                return;
            }
            if (core == null)
            {
                await Initialize();
                return;
            }
            if (overlay.Visibility == Visibility.Visible)
            {
                string target = InternalUrl(lastNavigation) ? lastNavigation : server + "/dashboard";
                core.Navigate(target);
            }
            else core.Reload();
        }

        async void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (closed || !SameOrigin(e.Source)) return;
            try
            {
                Data message = Json.Read(e.WebMessageAsJson);
                string type = Json.S(message, "type");
                if (type == "session") await SyncSession(false);
                else if (type == "changed")
                {
                    changePending = true;
                    lastChange = DateTime.UtcNow;
                    await SyncSession(false);
                }
                else if (type == "widget") OpenWidget(true);
                else if (type == "offline-page") offlinePage = true;
                else if (type == "page") offlinePage = false;
                else if (type == "pending")
                {
                    int count;
                    if (Int32.TryParse(Json.S(message, "count"), out count)) pendingChanges = count;
                }
            }
            catch { }
        }

        int pendingChanges;

        static Data DecodeToken(string token)
        {
            try
            {
                string[] parts = token.Split('.');
                if (parts.Length != 3) return new Data();
                string value = parts[1].Replace('-', '+').Replace('_', '/');
                value = value.PadRight(value.Length + (4 - value.Length % 4) % 4, '=');
                return Json.Read(Encoding.UTF8.GetString(Convert.FromBase64String(value)));
            }
            catch { return new Data(); }
        }

        static bool Expired(Data payload)
        {
            long exp;
            if (!Int64.TryParse(Json.S(payload, "exp"), out exp)) return true;
            return new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddSeconds(exp) <= DateTime.UtcNow;
        }

        async Task SyncSession(bool forceWidget)
        {
            if (core == null || closed) return;
            if (checkingSession)
            {
                if (forceWidget) forceWidgetPending = true;
                return;
            }
            checkingSession = true;
            try
            {
                var cookies = await core.CookieManager.GetCookiesAsync(server);
                if (closed) return;
                string token = "";
                foreach (var cookie in cookies)
                {
                    if (cookie.Name == "boostera_session") { token = cookie.Value; break; }
                }
                Data payload = DecodeToken(token);
                string user = Json.S(payload, "userId");
                if (token != "" && (user == "" || Expired(payload)))
                {
                    token = "";
                    user = "";
                }

                bool changed = !sessionKnown || token != currentToken;
                if (changed)
                {
                    bool differentUser = owner != "" && owner != user;
                    bool loggedOut = token == "" && (owner != "" || lastSharedToken != "");
                    currentToken = token;
                    sessionKnown = true;

                    if (differentUser || loggedOut)
                    {
                        settings.Remove("access");
                        Program.ClearLinkedWidget();
                        settings.Remove("lastPage");
                        RememberPage();
                        await ClearPrivateBrowserData();
                        if (closed) return;
                    }

                    if (token != "")
                    {
                        ShareWidgetSession(token);
                        Data tasksSession = Files.Load(Path.Combine(Files.TasksData, "session.dat"), true);
                        if (Json.B(tasksSession, "linkedDesktop") ||
                            (Json.S(tasksSession, "token") == "" && BundledTasksRunning())) ShareTasksSession(token);
                    }
                    else
                    {
                        Program.ClearLinkedWidget();
                    }
                    owner = user;
                    lastSharedToken = token;
                    SavePrivate();
                }
                if (forceWidget || forceWidgetPending)
                {
                    forceWidgetPending = false;
                    if (currentToken != "") ShareWidgetSession(currentToken);
                }
            }
            catch (Exception)
            {
                if (!closed) statusText.Text = "Synchronisation de la session momentanément indisponible";
            }
            finally { checkingSession = false; }
        }

        bool forceWidgetPending;

        void SavePrivate()
        {
            if (currentToken == "" && owner == "") Files.Delete(privatePath);
            else Files.Save(privatePath, new Data { { "owner", owner }, { "token", currentToken } }, true);
        }

        void ShareWidgetSession(string token)
        {
            string path = Path.Combine(Files.WidgetData, "session.dat");
            Data existing = Files.Load(path, true);
            if (Json.S(existing, "server") == server && Json.S(existing, "token") == token &&
                Json.B(existing, "linkedDesktop")) return;

            Files.Delete(Path.Combine(Files.WidgetData, "cache.dat"));
            Files.Save(path, new Data {
                { "server", server },
                { "token", token },
                { "linkedDesktop", true }
            }, true);
            Program.Signal(@"Local\VectoraAgenda.Session");
        }

        void ShareTasksSession(string token)
        {
            string path = Path.Combine(Files.TasksData, "session.dat");
            Data existing = Files.Load(path, true);
            if (Json.S(existing, "server") == server && Json.S(existing, "token") == token &&
                Json.B(existing, "linkedDesktop")) return;
            Files.Delete(Path.Combine(Files.TasksData, "cache.dat"));
            Files.Save(path, new Data {
                { "server", server },
                { "token", token },
                { "linkedDesktop", true }
            }, true);
            Program.Signal(@"Local\VectoraTasks.Session");
        }

        static bool BundledTasksRunning()
        {
            bool running = false;
            foreach (var process in Process.GetProcessesByName("VectoraTasks"))
            {
                using (process)
                {
                    try
                    {
                        if (String.Equals(process.MainModule.FileName, Files.TasksExe, StringComparison.OrdinalIgnoreCase))
                            running = true;
                    }
                    catch (InvalidOperationException) { }
                    catch (System.ComponentModel.Win32Exception) { }
                }
            }
            return running;
        }

        bool openingTasks;

        async void OpenTasksWidget(bool explicitOpen)
        {
            if (openingTasks || closed) return;
            openingTasks = true;
            try
            {
                if (core != null)
                {
                    for (int i = 0; checkingSession && i < 100; i++) await Task.Delay(50);
                    await SyncSession(false);
                    for (int i = 0; checkingSession && i < 100; i++) await Task.Delay(50);
                }
                if (closed) return;

                bool bundled = false, standalone = false;
                foreach (var process in Process.GetProcessesByName("VectoraTasks"))
                {
                    using (process)
                    {
                        try
                        {
                            if (String.Equals(process.MainModule.FileName, Files.TasksExe, StringComparison.OrdinalIgnoreCase))
                                bundled = true;
                            else standalone = true;
                        }
                        catch (InvalidOperationException) { }
                        catch (System.ComponentModel.Win32Exception) { }
                    }
                }

                if (standalone)
                {
                    Program.Signal(@"Local\VectoraTasks.Exit");
                    await Task.Run(new Action(delegate
                    {
                        foreach (var process in Process.GetProcessesByName("VectoraTasks"))
                        {
                            using (process)
                            {
                                try { process.WaitForExit(8000); } catch { }
                            }
                        }
                    }));
                    if (closed) return;
                }

                if (currentToken != "")
                {
                    ShareTasksSession(currentToken);
                }
                else
                {
                    Files.Delete(Path.Combine(Files.TasksData, "session.dat"));
                    Files.Delete(Path.Combine(Files.TasksData, "cache.dat"));
                    Program.Signal(@"Local\VectoraTasks.Session");
                }

                if (bundled)
                {
                    if (explicitOpen) Program.Signal(@"Local\VectoraTasks.Show");
                    Program.Signal(@"Local\VectoraTasks.Refresh");
                }
                else
                {
                    if (!File.Exists(Files.TasksExe))
                        Files.Write(Files.TasksExe, Files.WithServer(Files.Resource("VectoraTasks.exe"), server));
                    Program.Launch(Files.TasksExe, "--integrated");
                }
                settings["tasksWidgetWasOpen"] = true;
                SaveSettings();
            }
            catch (Exception ex)
            {
                if (!closed) MessageBox.Show(this, "Impossible d'ouvrir le widget des tâches du jour.\n\n" + ex.Message, "Vectora ERP");
            }
            finally { openingTasks = false; }
        }

        async Task ClearPrivateBrowserData()
        {
            pendingChanges = 0;
            if (core == null) return;
            await core.Profile.ClearBrowsingDataAsync(
                CoreWebView2BrowsingDataKinds.CacheStorage |
                CoreWebView2BrowsingDataKinds.IndexedDb |
                CoreWebView2BrowsingDataKinds.DiskCache |
                CoreWebView2BrowsingDataKinds.FileSystems);
            if (closed) return;
            if (SameOrigin(core.Source))
            {
                await core.ExecuteScriptAsync(
                    "(function(){try{var keep={};['boostera-theme','boostera-theme-soft'].forEach(function(k){var v=localStorage.getItem(k);if(v!==null)keep[k]=v;});localStorage.clear();sessionStorage.clear();Object.keys(keep).forEach(function(k){localStorage.setItem(k,keep[k]);});}catch(e){}})()");
            }
        }

        static List<Process> RunningWidgets()
        {
            return Process.GetProcessesByName("VectoraAgenda").ToList();
        }

        static bool IsBundledWidget(Process process)
        {
            try
            {
                return String.Equals(process.MainModule.FileName, Files.WidgetExe, StringComparison.OrdinalIgnoreCase);
            }
            catch { return false; }
        }

        async void OpenWidget(bool explicitOpen)
        {
            try
            {
                if (core != null) await SyncSession(explicitOpen);
                if (closed) return;

                bool bundled = false, standalone = false;
                foreach (var process in RunningWidgets())
                {
                    using (process)
                    {
                        if (IsBundledWidget(process)) bundled = true;
                        else standalone = true;
                    }
                }
                if (bundled)
                {
                    if (explicitOpen) Program.Signal(@"Local\VectoraAgenda.Show");
                    Program.Signal(@"Local\VectoraAgenda.Refresh");
                    Program.Signal(@"Local\VectoraTasks.Refresh");
                }
                else
                {
                    if (standalone)
                    {
                        Program.Signal(@"Local\VectoraAgenda.Exit");
                        await Task.Run(new Action(delegate
                        {
                            foreach (var process in RunningWidgets())
                            {
                                using (process)
                                {
                                    try { process.WaitForExit(8000); } catch { }
                                }
                            }
                        }));
                    }
                    if (closed) return;
                    if (!File.Exists(Files.WidgetExe))
                        Files.Write(Files.WidgetExe, Files.WithServer(Files.Resource("VectoraAgenda.exe"), server));
                    Program.Launch(Files.WidgetExe, "--integrated");
                }
                settings["widgetWasOpen"] = true;
                SaveSettings();
            }
            catch (Exception ex)
            {
                if (!closed) MessageBox.Show(this, "Impossible d'ouvrir le widget calendrier.\n\n" + ex.Message, "Vectora ERP");
            }
        }

        static string Header(CoreWebView2HttpResponseHeaders headers, string name)
        {
            var values = new List<string>();
            var iterator = headers.GetHeaders(name);
            while (iterator.MoveNext())
                values.Add(iterator.Current.Value);
            return String.Join(", ", values.ToArray());
        }

        bool IsStatic(string value)
        {
            if (!SameOrigin(value)) return false;
            return new Uri(value).AbsolutePath.StartsWith("/_next/static/", StringComparison.Ordinal);
        }

        string CacheKey(string url)
        {
            return Files.Hash(Encoding.UTF8.GetBytes(url));
        }

        void OnResourceRequested(object sender, CoreWebView2WebResourceRequestedEventArgs e)
        {
            if (closed) return;
            try
            {
                var request = e.Request;
                if (request.Method != "GET" || !IsStatic(request.Uri) || request.Headers.Contains("Range")) return;
                string key = CacheKey(request.Uri);
                CachedAsset asset = null;
                lock (cacheLock)
                {
                    if (!memoryCache.TryGetValue(key, out asset))
                    {
                        string dataPath = Path.Combine(cacheDir, key + ".bin");
                        string metaPath = Path.Combine(cacheDir, key + ".json");
                        if (File.Exists(dataPath) && File.Exists(metaPath))
                        {
                            Data meta = Files.Load(metaPath, false);
                            byte[] bytes = File.ReadAllBytes(dataPath);
                            if (Json.S(meta, "url") == request.Uri && Json.S(meta, "hash") == Files.Hash(bytes))
                            {
                                asset = new CachedAsset { Bytes = bytes, Headers = Json.S(meta, "headers") };
                                AddMemory(key, asset);
                            }
                        }
                    }
                }
                if (asset != null)
                {
                    e.Response = core.Environment.CreateWebResourceResponse(
                        new MemoryStream(asset.Bytes, false), 200, "OK", asset.Headers);
                }
            }
            catch { }
        }

        void AddMemory(string key, CachedAsset asset)
        {
            if (memoryCache.ContainsKey(key)) return;
            if (memoryBytes + asset.Bytes.Length > 24 * 1024 * 1024)
            {
                memoryCache.Clear();
                memoryBytes = 0;
            }
            memoryCache[key] = asset;
            memoryBytes += asset.Bytes.Length;
        }

        async void OnResourceReceived(object sender, CoreWebView2WebResourceResponseReceivedEventArgs e)
        {
            if (closed) return;
            try
            {
                string url = e.Request.Uri;
                if (!SameOrigin(url)) return;
                string method = e.Request.Method;
                int status = e.Response.StatusCode;

                if (method != "GET" && method != "HEAD" && method != "OPTIONS" &&
                    ((status >= 200 && status < 400)))
                {
                    await SyncSession(false);
                    return;
                }

                if (method != "GET" || status != 200 || !IsStatic(url)) return;
                var headers = e.Response.Headers;
                string control = Header(headers, "Cache-Control");
                if (control.IndexOf("immutable", StringComparison.OrdinalIgnoreCase) < 0 ||
                    control.IndexOf("no-store", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    control.IndexOf("private", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    headers.Contains("Set-Cookie")) return;

                string key = CacheKey(url);
                lock (cacheLock)
                {
                    if (memoryCache.ContainsKey(key) || File.Exists(Path.Combine(cacheDir, key + ".json"))) return;
                }
                int generation = cacheGeneration;
                using (Stream stream = await e.Response.GetContentAsync())
                {
                    if (stream == null) return;
                    byte[] bytes;
                    using (var memory = new MemoryStream())
                    {
                        await stream.CopyToAsync(memory);
                        bytes = memory.ToArray();
                    }
                    if (bytes.Length == 0 || bytes.Length > 10 * 1024 * 1024) return;

                    var savedHeaders = new StringBuilder();
                    foreach (string name in new[] {
                        "Content-Type", "Cache-Control", "Access-Control-Allow-Origin",
                        "Access-Control-Allow-Credentials", "X-Content-Type-Options",
                        "Cross-Origin-Resource-Policy", "Timing-Allow-Origin" })
                    {
                        string value = Header(headers, name);
                        if (value != "" && value.IndexOf('\r') < 0 && value.IndexOf('\n') < 0)
                            savedHeaders.Append(name).Append(": ").Append(value).Append("\r\n");
                    }
                    var asset = new CachedAsset { Bytes = bytes, Headers = savedHeaders.ToString() };
                    await Task.Run(new Action(delegate
                    {
                        lock (cacheLock)
                        {
                            if (closed || generation != cacheGeneration) return;
                            Files.Write(Path.Combine(cacheDir, key + ".bin"), asset.Bytes);
                            Files.Save(Path.Combine(cacheDir, key + ".json"), new Data {
                                { "url", url },
                                { "hash", Files.Hash(asset.Bytes) },
                                { "headers", asset.Headers }
                            }, false);
                            AddMemory(key, asset);
                            cacheWrites++;
                        }
                    }));
                    if (cacheWrites >= 100)
                    {
                        cacheWrites = 0;
                        await Task.Run(new Action(PruneCache));
                    }
                }
            }
            catch { }
        }

        void PruneCache()
        {
            try
            {
                lock (cacheLock)
                {
                    if (!Directory.Exists(cacheDir)) return;
                    var files = new DirectoryInfo(cacheDir).GetFiles("*.bin")
                        .OrderByDescending(f => f.LastWriteTimeUtc).ToList();
                    long total = 0;
                    foreach (var file in files)
                    {
                        total += file.Length;
                        if (total > 150L * 1024 * 1024 || file.LastWriteTimeUtc < DateTime.UtcNow.AddDays(-30))
                        {
                            file.Delete();
                            Files.Delete(Path.ChangeExtension(file.FullName, ".json"));
                        }
                    }
                }
            }
            catch { }
        }

        void ClearStaticCache()
        {
            try
            {
                lock (cacheLock)
                {
                    cacheGeneration++;
                    memoryCache.Clear();
                    memoryBytes = 0;
                    if (Directory.Exists(cacheDir)) Directory.Delete(cacheDir, true);
                }
            }
            catch { }
        }

        class ResponseData
        {
            public int Status;
            public byte[] Bytes;
        }

        ResponseData Request(string path, string token, int timeout, int limit)
        {
            var request = (HttpWebRequest)WebRequest.Create(server + path);
            request.Method = "GET";
            request.Timeout = timeout;
            request.ReadWriteTimeout = timeout;
            request.AllowAutoRedirect = false;
            request.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
            request.UserAgent = "VectoraDesktop/" + Program.Version;
            if (!String.IsNullOrEmpty(token)) request.Headers[HttpRequestHeader.Cookie] = "boostera_session=" + token;
            try
            {
                using (var response = (HttpWebResponse)request.GetResponse())
                    return ReadResponse(response, limit);
            }
            catch (WebException ex)
            {
                var response = ex.Response as HttpWebResponse;
                if (response == null) throw;
                using (response) return ReadResponse(response, limit);
            }
        }

        static ResponseData ReadResponse(HttpWebResponse response, int limit)
        {
            using (var stream = response.GetResponseStream())
            using (var memory = new MemoryStream())
            {
                byte[] buffer = new byte[16384];
                int read;
                while ((read = stream.Read(buffer, 0, buffer.Length)) > 0)
                {
                    if (memory.Length + read > limit) throw new IOException("Réponse du serveur trop volumineuse.");
                    memory.Write(buffer, 0, read);
                }
                return new ResponseData { Status = (int)response.StatusCode, Bytes = memory.ToArray() };
            }
        }

        async void CheckConnection(bool force)
        {
            if (closed || core == null || checkingConnection) return;
            int interval = offline ? 5 : 20;
            if (!force && (DateTime.UtcNow - lastConnectionCheck).TotalSeconds < interval) return;
            checkingConnection = true;
            lastConnectionCheck = DateTime.UtcNow;
            try
            {
                string token = currentToken;
                ResponseData response = await Task.Run(() => Request("/api/desktop/status", token, 8000, 65536));
                if (closed) return;
                if (response.Status >= 500) throw new IOException();
                bool wasOffline = offline;
                offline = false;

                if (token != "" && token == currentToken && response.Status == 200)
                {
                    Data body = Json.Read(Encoding.UTF8.GetString(response.Bytes));
                    if (body.ContainsKey("authenticated") && !Json.B(body, "authenticated"))
                    {
                        // The server has revoked or expired this session.
                        core.CookieManager.DeleteCookies("boostera_session", server);
                        await SyncSession(false);
                        if (closed) return;
                        Navigate("/login");
                        return;
                    }
                    string access = Json.S(body, "access");
                    if (access != "")
                    {
                        string previousAccess = Json.S(settings, "access");
                        if (previousAccess != "" && previousAccess != access)
                        {
                            await ClearPrivateBrowserData();
                            Program.Signal(@"Local\VectoraAgenda.Refresh");
                            Program.Signal(@"Local\VectoraTasks.Refresh");
                            settings["access"] = access;
                            SaveSettings();
                            Navigate("/dashboard");
                            return;
                        }
                        settings["access"] = access;
                    }
                }

                if (wasOffline)
                {
                    statusText.Text = "Connecté à " + origin.Host;
                    if (overlay.Visibility == Visibility.Visible || IsOfflinePage())
                        RetryConnectionPage();
                    else
                        await core.ExecuteScriptAsync("window.dispatchEvent(new Event('vectora-desktop-reconnect'));");
                    Program.Signal(@"Local\VectoraAgenda.Refresh");
                    Program.Signal(@"Local\VectoraTasks.Refresh");
                }
                else if (overlay.Visibility != Visibility.Visible && statusText.Text == "Hors connexion")
                    statusText.Text = "Connecté à " + origin.Host;
            }
            catch
            {
                if (!closed)
                {
                    offline = true;
                    statusText.Text = "Hors connexion · Les données enregistrées restent disponibles";
                    try
                    {
                        if (core != null && SameOrigin(core.Source))
                            NotifyOffline();
                    }
                    catch { }
                }
            }
            finally { checkingConnection = false; }
        }

        async void NotifyOffline()
        {
            try
            {
                if (!closed && core != null)
                    await core.ExecuteScriptAsync("window.dispatchEvent(new Event('vectora-desktop-offline'));");
            }
            catch { }
        }

        bool offlinePage;
        bool IsOfflinePage() { return offlinePage; }

        void RetryConnectionPage()
        {
            offlinePage = false;
            string path = Program.SafePath(Json.S(settings, "lastPage"));
            if (overlay.Visibility == Visibility.Visible && InternalUrl(lastNavigation))
                core.Navigate(lastNavigation);
            else
                Navigate(path == "" ? "/dashboard" : path);
        }

        async void Synchronize()
        {
            if (core == null) return;
            CheckConnection(true);
            Program.Signal(@"Local\VectoraAgenda.Refresh");
            Program.Signal(@"Local\VectoraTasks.Refresh");
            try
            {
                await core.ExecuteScriptAsync("window.dispatchEvent(new Event('vectora-desktop-sync'));");
            }
            catch { }
        }

        async void CheckUpdate(bool manual)
        {
            if (closed || checkingUpdate || installingUpdate) return;
            lastUpdateCheck = DateTime.UtcNow;
            if (currentToken == "")
            {
                if (manual) MessageBox.Show(this, "Connectez-vous à Vectora ERP pour rechercher des mises à jour.", "Vectora ERP");
                return;
            }
            checkingUpdate = true;
            try
            {
                string token = currentToken;
                ResponseData response = await Task.Run(() => Request("/api/desktop/update", token, 15000, 65536));
                if (closed) return;
                if (response.Status != 200) throw new IOException("Serveur indisponible (" + response.Status + ").");
                Data info = Json.Read(Encoding.UTF8.GetString(response.Bytes));
                string hash = Json.S(info, "sha256");
                if (hash.Length != 64 || !hash.All(Uri.IsHexDigit)) throw new IOException("Réponse de mise à jour invalide.");
                if (localHash == "")
                    localHash = await Task.Run(() => Files.Hash(Files.BaseBytes(File.ReadAllBytes(Files.Exe))));
                if (!String.Equals(hash, localHash, StringComparison.OrdinalIgnoreCase))
                {
                    availableHash = hash;
                    updateButton.Visibility = Visibility.Visible;
                    if (manual) InstallUpdate();
                }
                else
                {
                    availableHash = "";
                    updateButton.Visibility = Visibility.Collapsed;
                    if (manual) MessageBox.Show(this, "Vectora ERP est à jour.", "Vectora ERP");
                }
            }
            catch (Exception ex)
            {
                if (manual && !closed)
                    MessageBox.Show(this, "Impossible de rechercher des mises à jour.\n\n" + ex.Message, "Vectora ERP");
            }
            finally { checkingUpdate = false; }
        }

        bool installingUpdate;

        async void InstallUpdate()
        {
            if (installingUpdate || availableHash == "" || currentToken == "") return;
            string question = "Télécharger et installer la mise à jour de Vectora ERP ? L'application redémarrera automatiquement.";
            if (pendingChanges > 0)
                question += "\n\nDes modifications en attente de synchronisation sont conservées sur cet ordinateur.";
            if (MessageBox.Show(this, question, "Mise à jour de Vectora ERP",
                MessageBoxButton.YesNo, MessageBoxImage.Question) != MessageBoxResult.Yes) return;

            installingUpdate = true;
            updateButton.IsEnabled = false;
            updateButton.Content = "Téléchargement…";
            string download = Path.Combine(Path.GetTempPath(), "VectoraERP-update-" + Guid.NewGuid().ToString("N") + ".exe");
            try
            {
                string token = currentToken;
                string expected = availableHash;
                await Task.Run(new Action(delegate
                {
                    ResponseData response = Request("/api/desktop/download?app=erp", token, 60000, 20 * 1024 * 1024);
                    if (response.Status != 200) throw new IOException("Téléchargement impossible (" + response.Status + ").");
                    byte[] bytes = response.Bytes;
                    if (bytes.Length < 2 || bytes[0] != 'M' || bytes[1] != 'Z' ||
                        !String.Equals(Files.Hash(Files.BaseBytes(bytes)), expected, StringComparison.OrdinalIgnoreCase))
                        throw new IOException("La vérification de la mise à jour a échoué. Réessayez.");
                    File.WriteAllBytes(download, bytes);
                    if (Files.ReadServer(download) != server)
                        throw new IOException("La mise à jour correspond à un autre serveur ERP.");
                }));
                if (closed) return;
                RememberWidgetState();
                SaveSettings();
                Program.Launch(download, "--update");
                Quit();
            }
            catch (Exception ex)
            {
                try { Files.Delete(download); } catch { }
                if (!closed)
                    MessageBox.Show(this, "La mise à jour n'a pas pu être installée.\n\n" + ex.Message, "Vectora ERP");
            }
            finally
            {
                installingUpdate = false;
                if (!closed)
                {
                    updateButton.IsEnabled = true;
                    updateButton.Content = "Mise à jour disponible";
                }
            }
        }

        void RememberWidgetState()
        {
            bool open = false;
            foreach (var process in RunningWidgets())
            {
                using (process) { if (IsBundledWidget(process)) open = true; }
            }
            settings["widgetWasOpen"] = open;
            bool tasksOpen = false;
            foreach (var process in Process.GetProcessesByName("VectoraTasks"))
            {
                using (process)
                {
                    try
                    {
                        if (String.Equals(process.MainModule.FileName, Files.TasksExe, StringComparison.OrdinalIgnoreCase))
                            tasksOpen = true;
                    }
                    catch (InvalidOperationException) { }
                    catch (System.ComponentModel.Win32Exception) { }
                }
            }
            if (!openingTasks) settings["tasksWidgetWasOpen"] = tasksOpen;
        }

        int ticks;

        async void Tick()
        {
            if (closed) return;
            if (exitEvent.WaitOne(0))
            {
                RememberWidgetState();
                Quit();
                return;
            }
            if (openEvent.WaitOne(0))
            {
                try
                {
                    string file = Path.Combine(Files.DataDir, "open-request.txt");
                    string path = Program.SafePath(File.ReadAllText(file));
                    Files.Delete(file);
                    if (path != "") Navigate(path);
                }
                catch { }
                ShowMain();
            }
            if (showEvent.WaitOne(0)) ShowMain();
            if (core == null) return;

            await SyncSession(false);
            if (closed) return;
            ticks++;

            if (changePending && (DateTime.UtcNow - lastChange).TotalMilliseconds >= 800)
            {
                changePending = false;
                Program.Signal(@"Local\VectoraAgenda.Refresh");
                Program.Signal(@"Local\VectoraTasks.Refresh");
            }

            if ((DateTime.UtcNow - started).TotalSeconds >= 3)
                CheckConnection(false);
            if (currentToken != "" && (DateTime.UtcNow - started).TotalSeconds >= 8 &&
                (DateTime.UtcNow - lastUpdateCheck).TotalHours >= 6 && !offline)
                CheckUpdate(false);

            if (ticks % 15 == 0)
            {
                RememberWidgetState();
                SaveSettings();
            }
        }
    }
}
