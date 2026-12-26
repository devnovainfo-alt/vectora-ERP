using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;

namespace VectoraAgenda
{
    using Data = Dictionary<string, object>;

    class WidgetWindow : Window
    {
        const string Ink = "#0F172A";
        const string Muted = "#64748B";
        const string Blue = "#4F46E5";

        string server;
        string token = "";
        bool remember = true;
        Data settings;
        Data data;
        string scope = "mine";
        string view = "today";
        string detailId = "";
        string loginMessage = "";
        string syncMessage = "";
        bool offline;
        bool syncing;
        bool pendingSync;
        bool loggingIn;
        int generation;
        string lastToday;

        Grid root;
        UIElement headerElement;
        Grid body;
        Grid footer;
        TextBlock footerText;
        DispatcherTimer timer;
        DateTime lastAttempt = DateTime.MinValue;
        EventWaitHandle showEvent;
        EventWaitHandle exitEvent;
        EventWaitHandle sessionEvent;
        EventWaitHandle refreshEvent;
        bool linkedDesktop;
        System.Windows.Forms.NotifyIcon tray;
        HashSet<string> notified = new HashSet<string>();
        bool closed;

        public WidgetWindow(string exe)
        {
            server = Store.ReadServer(exe);
            settings = Store.Load("settings.json", false);
            lastToday = Key(Today());
            scope = J.S(settings, "scope") == "all" ? "all" : "mine";

            Title = AppIdentity.Name;
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            FontFamily = new FontFamily("Segoe UI");
            ResizeMode = ResizeMode.CanResize;
            MinWidth = 340;
            MinHeight = 520;
            Rect area = SystemParameters.WorkArea;
            Width = Math.Min(Number("width", 390), area.Width);
            Height = Math.Min(Number("height", 680), area.Height - 16);
            if (Height < MinHeight) Height = MinHeight;
            Left = area.Left + 16;
            Top = area.Top + 8;
            if (J.Get(settings, "left") != null && J.Get(settings, "top") != null)
            {
                double left = Number("left", Left);
                double top = Number("top", Top);
                double vl = SystemParameters.VirtualScreenLeft;
                double vt = SystemParameters.VirtualScreenTop;
                if (left >= vl && top >= vt &&
                    left + 100 <= vl + SystemParameters.VirtualScreenWidth &&
                    top + 100 <= vt + SystemParameters.VirtualScreenHeight)
                {
                    Left = left;
                    Top = top;
                }
            }
            Topmost = J.B(settings, "topmost");

            var outer = new Border {
                Background = UI.Brush("#F3F6FC"),
                BorderBrush = UI.Brush("#CBD5E1"),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(16),
                ClipToBounds = true
            };
            root = new Grid();
            root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
            root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            outer.Child = root;
            Content = outer;

            BuildHeader();
            body = new Grid { Margin = new Thickness(12, 10, 12, 6) };
            Grid.SetRow(body, 1);
            root.Children.Add(body);
            BuildFooter();
            BuildTray();

            Data session = Store.Load("session.dat", true);
            string savedToken = J.S(session, "token");
            if (savedToken != "" && J.S(session, "server") == server && Api.TokenExpiry(savedToken) > DateTime.UtcNow)
            {
                token = savedToken;
                linkedDesktop = J.B(session, "linkedDesktop");
                Data cached = Store.Load("cache.dat", true);
                if (J.S(cached, "server") == server && J.S(J.Child(cached, "data"), "scope") == scope)
                {
                    data = J.Child(cached, "data");
                    syncMessage = "Données enregistrées · synchronisation…";
                }
            }
            else
            {
                ClearPrivateData();
                if (savedToken != "") loginMessage = "Votre session a expiré. Veuillez vous reconnecter.";
            }

            showEvent = new EventWaitHandle(false, EventResetMode.AutoReset, Program.ShowName);
            exitEvent = new EventWaitHandle(false, EventResetMode.AutoReset, Program.ExitName);
            sessionEvent = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\VectoraTasks.Session");
            refreshEvent = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\VectoraTasks.Refresh");

            timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(500) };
            timer.Tick += delegate { Tick(); };
            timer.Start();

            SourceInitialized += delegate
            {
                var source = HwndSource.FromHwnd(new WindowInteropHelper(this).Handle);
                if (source != null) source.AddHook(WindowHook);
            };
            Loaded += delegate
            {
                Render();
                if (token != "") Sync();
            };
            Closing += delegate { SaveSettings(); };
            Closed += delegate
            {
                closed = true;
                generation++;
                timer.Stop();
                if (tray != null) { tray.Visible = false; tray.Dispose(); }
                if (showEvent != null) showEvent.Dispose();
                if (exitEvent != null) exitEvent.Dispose();
                if (sessionEvent != null) sessionEvent.Dispose();
                if (refreshEvent != null) refreshEvent.Dispose();
            };
            KeyDown += delegate(object sender, KeyEventArgs e)
            {
                if (e.Key == System.Windows.Input.Key.F5 && token != "") { Sync(); e.Handled = true; }
                if (e.Key == System.Windows.Input.Key.Escape && detailId != "") { detailId = ""; Render(); e.Handled = true; }
            };
        }

        static DateTime AlgeriaNow() { return DateTime.UtcNow.AddHours(1); }
        static DateTime Today() { return AlgeriaNow().Date; }
        static string Key(DateTime date) { return date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture); }
        static string Capitalize(string text)
        {
            return String.IsNullOrEmpty(text) ? "" : Char.ToUpper(text[0], UI.Fr) + text.Substring(1);
        }

        double Number(string key, double fallback)
        {
            double value;
            return Double.TryParse(J.S(settings, key), NumberStyles.Float, CultureInfo.InvariantCulture, out value)
                && !Double.IsNaN(value) && !Double.IsInfinity(value) ? value : fallback;
        }

        void SaveSettings()
        {
            try
            {
                if (WindowState == WindowState.Normal)
                {
                    settings["left"] = Left;
                    settings["top"] = Top;
                    settings["width"] = ActualWidth > 0 ? ActualWidth : Width;
                    settings["height"] = ActualHeight > 0 ? ActualHeight : Height;
                }
                settings["topmost"] = Topmost;
                settings["scope"] = scope;
                Store.Save("settings.json", settings, false);
            }
            catch { }
        }

        void BuildHeader()
        {
            var header = new Border {
                CornerRadius = new CornerRadius(15, 15, 0, 0),
                Padding = new Thickness(16, 12, 10, 12),
                Background = new LinearGradientBrush(
                    (Color)ColorConverter.ConvertFromString("#0F766E"),
                    (Color)ColorConverter.ConvertFromString("#1D4ED8"), 0)
            };
            var grid = new Grid();
            grid.ColumnDefinitions.Add(new ColumnDefinition());
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            var titles = new StackPanel { Background = Brushes.Transparent };
            titles.Children.Add(UI.Text("VECTORA DIGITAL", 10, "#E0E7FF", true));
            titles.Children.Add(UI.Text("Tâches du jour", 21, "#FFFFFF", true));
            grid.Children.Add(titles);

            var actions = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            Button pin = null;
            pin = UI.Button(Topmost ? "Épinglé" : "Épingler", "Toujours au premier plan", delegate
            {
                Topmost = !Topmost;
                if (Topmost) settings["desktop"] = false;
                pin.Content = Topmost ? "Épinglé" : "Épingler";
                SaveSettings();
            }, "#0F766E", "#FFFFFF");
            pin.Margin = new Thickness(0, 0, 3, 0);
            actions.Children.Add(pin);
            actions.Children.Add(UI.Button("—", "Réduire", delegate { WindowState = WindowState.Minimized; }, "Transparent", "#FFFFFF"));
            actions.Children.Add(UI.Button("×", "Fermer", delegate { Close(); }, "Transparent", "#FFFFFF"));
            Grid.SetColumn(actions, 1);
            grid.Children.Add(actions);

            titles.MouseLeftButtonDown += delegate(object sender, MouseButtonEventArgs e)
            {
                if (e.ButtonState == MouseButtonState.Pressed)
                {
                    try { DragMove(); SaveSettings(); } catch (InvalidOperationException) { }
                }
            };
            header.Child = grid;
            headerElement = header;
            root.Children.Add(header);
        }

        void BuildFooter()
        {
            footer = new Grid { Margin = new Thickness(12, 2, 14, 8) };
            footer.ColumnDefinitions.Add(new ColumnDefinition());
            footer.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            footer.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            footerText = UI.Line("", 11, Muted, false);
            footer.Children.Add(footerText);
            var refresh = UI.Button("Actualiser", "Actualiser", delegate { if (token != "") Sync(); }, "Transparent", Blue);
            Grid.SetColumn(refresh, 1);
            footer.Children.Add(refresh);
            var menu = UI.Button("Options", "Options", null, "Transparent", "#334155");
            menu.Click += delegate { OpenMenu(menu); };
            Grid.SetColumn(menu, 2);
            footer.Children.Add(menu);

            var wrapper = new Grid();
            wrapper.Children.Add(footer);
            var grip = new Thumb {
                Width = 12,
                Height = 12,
                HorizontalAlignment = HorizontalAlignment.Right,
                VerticalAlignment = VerticalAlignment.Bottom,
                Cursor = Cursors.SizeNWSE,
                Opacity = 0.55,
                ToolTip = "Redimensionner"
            };
            grip.Template = (ControlTemplate)System.Windows.Markup.XamlReader.Parse(
                "<ControlTemplate xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' TargetType='Thumb'>" +
                "<Border Background='Transparent'><Path Data='M 2,10 L 10,2 M 6,10 L 10,6' Stroke='#64748B' StrokeThickness='1.3'/></Border>" +
                "</ControlTemplate>");
            UI.Name(grip, "Redimensionner");
            grip.DragDelta += delegate(object sender, DragDeltaEventArgs e)
            {
                Width = Math.Max(MinWidth, Width + e.HorizontalChange);
                Height = Math.Max(MinHeight, Height + e.VerticalChange);
            };
            grip.DragCompleted += delegate { SaveSettings(); if (token != "" && detailId == "") Render(); };
            wrapper.Children.Add(grip);
            Grid.SetRow(wrapper, 2);
            root.Children.Add(wrapper);
        }

        void BuildTray()
        {
            tray = new System.Windows.Forms.NotifyIcon();
            try { tray.Icon = System.Drawing.Icon.ExtractAssociatedIcon(System.Reflection.Assembly.GetExecutingAssembly().Location); }
            catch { }
            if (tray.Icon == null) tray.Icon = System.Drawing.SystemIcons.Application;
            tray.Text = AppIdentity.Name;
            var menu = new System.Windows.Forms.ContextMenuStrip();
            menu.Items.Add("Afficher le widget", null, delegate { Dispatcher.BeginInvoke(new Action(ShowWidget)); });
            menu.Items.Add("Actualiser", null, delegate { Dispatcher.BeginInvoke(new Action(delegate { if (token != "") Sync(); })); });
            menu.Items.Add("Quitter", null, delegate { Dispatcher.BeginInvoke(new Action(Close)); });
            tray.ContextMenuStrip = menu;
            tray.DoubleClick += delegate { Dispatcher.BeginInvoke(new Action(ShowWidget)); };
            tray.BalloonTipClicked += delegate { Dispatcher.BeginInvoke(new Action(ShowWidget)); };
            tray.Visible = true;
        }

        void ShowWidget()
        {
            Show();
            WindowState = WindowState.Normal;
            Activate();
        }

        MenuItem Menu(ContextMenu menu, string label, Action action, bool? check)
        {
            var item = new MenuItem { Header = label };
            if (check.HasValue)
            {
                item.IsCheckable = true;
                item.IsChecked = check.Value;
            }
            item.Click += delegate
            {
                try { action(); }
                catch (Exception ex) { MessageBox.Show(this, ex.Message, AppIdentity.Name); }
            };
            menu.Items.Add(item);
            return item;
        }

        void OpenMenu(Button anchor)
        {
            var menu = new ContextMenu();
            Menu(menu, "Ouvrir Vectora ERP", delegate { OpenErp("/dashboard"); }, null);
            menu.Items.Add(new Separator());
            Menu(menu, "Garder le widget sur le bureau", delegate
            {
                bool enabled = !J.B(settings, "desktop");
                settings["desktop"] = enabled;
                if (enabled)
                {
                    Topmost = false;
                    SetWindowPos(new WindowInteropHelper(this).Handle, new IntPtr(1), 0, 0, 0, 0, 0x0013);
                }
                RebuildHeaderPin();
                SaveSettings();
            }, J.B(settings, "desktop"));
            Menu(menu, "Notifications des tâches", delegate
            {
                settings["notificationsDisabled"] = !J.B(settings, "notificationsDisabled");
                SaveSettings();
            }, !J.B(settings, "notificationsDisabled"));

            bool installed = String.Equals(
                Path.GetFullPath(System.Reflection.Assembly.GetExecutingAssembly().Location),
                Path.GetFullPath(Store.InstalledExe), StringComparison.OrdinalIgnoreCase);
            if (installed)
            {
                Menu(menu, "Lancer au démarrage de Windows", delegate
                {
                    Store.SetStartup(!Store.StartsWithWindows());
                }, Store.StartsWithWindows());
            }
            Menu(menu, "Replacer le widget à droite de l'écran", delegate
            {
                Rect area = SystemParameters.WorkArea;
                Width = Math.Min(Width, area.Width);
                Height = Math.Max(MinHeight, Math.Min(Height, area.Height - 16));
                Left = area.Right - Width - 16;
                Top = area.Top + 8;
                SaveSettings();
            }, null);
            if (token != "")
            {
                menu.Items.Add(new Separator());
                Menu(menu, "Se déconnecter", delegate { SignOut(""); }, null);
            }
            menu.Items.Add(new Separator());
            if (installed)
            {
                Menu(menu, "Désinstaller…", delegate
                {
                    // The uninstaller runs in a separate process and asks this window to close.
                    Process.Start(new ProcessStartInfo(Store.InstalledExe, "--uninstall") { UseShellExecute = true });
                }, null);
            }
            Menu(menu, "Quitter", delegate { Close(); }, null);
            menu.PlacementTarget = anchor;
            menu.Placement = PlacementMode.Top;
            menu.IsOpen = true;
        }

        void RebuildHeaderPin()
        {
            if (headerElement != null) root.Children.Remove(headerElement);
            BuildHeader();
        }

        [StructLayout(LayoutKind.Sequential)]
        struct WindowPos
        {
            public IntPtr hwnd;
            public IntPtr hwndInsertAfter;
            public int x;
            public int y;
            public int cx;
            public int cy;
            public uint flags;
        }

        [DllImport("user32.dll")]
        static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint flags);

        IntPtr WindowHook(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
        {
            const int WM_WINDOWPOSCHANGING = 0x0046;
            if (msg == WM_WINDOWPOSCHANGING && J.B(settings, "desktop") && !Topmost)
            {
                var pos = (WindowPos)Marshal.PtrToStructure(lParam, typeof(WindowPos));
                pos.hwndInsertAfter = new IntPtr(1); // HWND_BOTTOM
                pos.flags &= ~0x0004u; // allow Z-order change
                Marshal.StructureToPtr(pos, lParam, false);
            }
            return IntPtr.Zero;
        }


        void OpenErp(string path)
        {
            if (path != "/dashboard" && path != "/rendez-vous" && !System.Text.RegularExpressions.Regex.IsMatch(path ?? "", @"^/projets/[A-Za-z0-9_-]+$"))
                path = "/dashboard";
            try
            {
                string currentExe = System.Reflection.Assembly.GetExecutingAssembly().Location;
                string desktopExe = Path.Combine(Path.GetDirectoryName(currentExe), "VectoraERP.exe");
                if (Environment.GetCommandLineArgs().Contains("--integrated") && File.Exists(desktopExe))
                {
                    Process.Start(new ProcessStartInfo(desktopExe, "--open \"" + path + "\"") {
                        UseShellExecute = false,
                        WorkingDirectory = Path.GetDirectoryName(desktopExe)
                    });
                    return;
                }
                Process.Start(new ProcessStartInfo(Store.NormalizeServer(server) + path) { UseShellExecute = true });
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, "Impossible d'ouvrir l'ERP.\n" + ex.Message, AppIdentity.Name);
            }
        }

        void Tick()
        {
            if (closed) return;
            if (exitEvent.WaitOne(0)) { Close(); return; }
            if (showEvent.WaitOne(0)) ShowWidget();
            if (sessionEvent.WaitOne(0))
            {
                Data session = Store.Load("session.dat", true);
                sessionVersion++;
                actionMessage = "";
                undoId = "";
                undoTitle = "";
                string incoming = J.S(session, "token");
                generation++;
                data = null;
                detailId = "";
                notified.Clear();
                offline = false;
                pendingSync = false;
                if (incoming != "" && J.S(session, "server") == server && Api.TokenExpiry(incoming) > DateTime.UtcNow)
                {
                    token = incoming;
                    remember = true;
                    linkedDesktop = J.B(session, "linkedDesktop");
                    loginMessage = "";
                    syncMessage = "";
                    Render();
                    Sync();
                }
                else
                {
                    token = "";
                    linkedDesktop = false;
                    loginMessage = "Connectez-vous à Vectora ERP pour afficher vos tâches.";
                    Render();
                }
            }
            if (refreshEvent.WaitOne(0) && token != "") Sync();
            if (token == "") return;

            if (Api.TokenExpiry(token) <= DateTime.UtcNow)
            {
                SignOut("Votre session a expiré. Veuillez vous reconnecter.");
                return;
            }

            string today = Key(Today());
            if (today != lastToday)
            {
                lastToday = today;
                detailId = "";
                generation++;
                Render();
                Sync();
            }

            int interval = offline ? 15 : 60;
            if (!syncing && (DateTime.UtcNow - lastAttempt).TotalSeconds >= interval) Sync();
            CheckNotifications();
        }

        void Persist()
        {
            try
            {
                // The desktop application may have changed the shared session
                // while this widget was synchronizing.
                if (linkedDesktop)
                {
                    Data shared = Store.Load("session.dat", true);
                    if (J.S(shared, "token") != token || J.S(shared, "server") != server)
                        return;
                }
                if (remember && token != "")
                {
                    Store.Save("session.dat", J.Map("server", server, "token", token, "linkedDesktop", linkedDesktop), true);
                    if (data != null) Store.Save("cache.dat", J.Map("server", server, "data", data), true);
                    else Store.Delete("cache.dat");
                }
                else
                {
                    Store.Delete("session.dat");
                    Store.Delete("cache.dat");
                }
            }
            catch (Exception)
            {
                syncMessage = "Impossible d'enregistrer les données sur cet ordinateur.";
            }
        }

        void ClearPrivateData()
        {
            try { Store.Delete("session.dat"); } catch { }
            try { Store.Delete("cache.dat"); } catch { }
        }

        void SignOut(string message)
        {
            generation++;
            sessionVersion++;
            undoId = "";
            undoTitle = "";
            actionMessage = "";
            token = "";
            data = null;
            detailId = "";
            offline = false;
            pendingSync = false;
            syncMessage = "";
            loginMessage = message;
            notified.Clear();
            ClearPrivateData();
            Render();
        }

        void SetScope(string value)
        {
            if (scope == value || changing) return;
            scope = value;
            undoId = "";
            undoTitle = "";
            SaveSettings();
            generation++;
            data = null;
            detailId = "";
            actionMessage = "";
            Render();
            if (token != "") Sync();
        }

        async void Sync()
        {
            if (closed || token == "") return;
            if (syncing)
            {
                pendingSync = true;
                return;
            }

            if (Api.TokenExpiry(token) <= DateTime.UtcNow)
            {
                SignOut("Votre session a expiré. Veuillez vous reconnecter.");
                return;
            }

            syncing = true;
            pendingSync = false;
            lastAttempt = DateTime.UtcNow;
            int currentGeneration = generation;
            string currentToken = token;
            string currentServer = server;
            string requestedScope = scope;
            UpdateFooter();

            try
            {
                HttpResult result = await Task.Run(() => Api.Send(currentServer,
                    "/api/desktop/tasks?scope=" + Uri.EscapeDataString(requestedScope), currentToken, null));
                if (closed || currentGeneration != generation) return;

                if (result.Status == 401 || result.Status == 403 || (result.Status >= 300 && result.Status < 400))
                {
                    SignOut("Votre session a expiré ou votre accès a changé. Veuillez vous reconnecter.");
                    return;
                }
                if (result.Status != 200)
                    throw new IOException("Serveur indisponible (" + result.Status + ").");

                Data response = result.Body;
                if (J.S(response, "today") == "" ||
                    J.S(response, "scope") != requestedScope ||
                    J.S(J.Child(response, "user"), "id") == "" ||
                    !(J.Get(response, "items") is System.Collections.IEnumerable))
                    throw new IOException("Réponse inattendue du serveur ERP.");

                string previous = data == null ? "" : J.Write(data["items"]);
                bool first = data == null;
                string previousAccess = data == null ? "" : J.S(data, "today") + J.S(data, "allowed");
                string previousUser = data == null ? "" : J.Write(J.Child(data, "user"));
                bool wasOffline = offline;
                data = response;
                offline = false;
                syncMessage = "";
                Persist();

                bool changed = first || wasOffline || previous != J.Write(data["items"]) ||
                    previousAccess != J.S(data, "today") + J.S(data, "allowed") ||
                    previousUser != J.Write(J.Child(data, "user")) ||
                    renderedTruncated != J.B(data, "truncated");
                if (changed) Render();
            }
            catch (Exception)
            {
                if (closed || currentGeneration != generation) return;
                bool changed = !offline;
                offline = true;
                syncMessage = "";
                if (changed) Render();
            }
            finally
            {
                syncing = false;
                if (!closed)
                {
                    UpdateFooter();
                    if (pendingSync && token != "")
                    {
                        pendingSync = false;
                        Sync();
                    }
                }
            }
        }

        bool renderedTruncated;

        void UpdateFooter()
        {
            if (footerText == null) return;
            if (token == "")
            {
                footerText.Text = "Vectora ERP";
                footerText.Foreground = UI.Brush(Muted);
            }
            else if (syncing)
            {
                footerText.Text = "Synchronisation…";
                footerText.Foreground = UI.Brush(Muted);
            }
            else if (offline)
            {
                footerText.Text = "Hors connexion";
                footerText.Foreground = UI.Brush("#B45309");
            }
            else if (syncMessage != "")
            {
                footerText.Text = syncMessage;
                footerText.Foreground = UI.Brush(Muted);
            }
            else if (data != null)
            {
                footerText.Text = "Synchronisé à " + SyncedTime();
                footerText.Foreground = UI.Brush("#047857");
            }
            else
            {
                footerText.Text = "En attente de synchronisation";
                footerText.Foreground = UI.Brush(Muted);
            }
            footerText.ToolTip = footerText.Text;
        }

        string SyncedTime()
        {
            DateTime parsed;
            if (data != null && DateTime.TryParse(J.S(data, "syncedAt"), CultureInfo.InvariantCulture,
                DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out parsed))
            {
                DateTime local = parsed.ToUniversalTime().AddHours(1);
                return local.ToString(local.Date == Today() ? "HH:mm" : "dd/MM HH:mm", UI.Fr);
            }
            return "";
        }

        ScrollViewer agendaScroll;

        void Render()
        {
            if (closed) return;
            double offset = agendaScroll == null ? 0 : agendaScroll.VerticalOffset;
            string renderKey = Key(Today()) + "|" + view + "|" + scope + "|" + detailId;
            if (renderKey != previousRenderKey) offset = 0;
            previousRenderKey = renderKey;

            body.Children.Clear();
            body.RowDefinitions.Clear();
            agendaScroll = null;
            renderedTruncated = J.B(data, "truncated");

            if (token == "") RenderLogin();
            else if (detailId != "" && Items().Any(i => J.S(i, "id") == detailId))
                RenderDetail(Items().First(i => J.S(i, "id") == detailId));
            else
            {
                detailId = "";
                RenderTasks();
                if (agendaScroll != null) agendaScroll.ScrollToVerticalOffset(offset);
            }
            UpdateFooter();
        }

        string previousRenderKey = "";

        void RenderLogin()
        {
            var panel = new StackPanel { Margin = new Thickness(12, 24, 12, 12) };
            panel.Children.Add(UI.Text("Connexion à Vectora ERP", 22, Ink, true));
            var intro = UI.Text("Utilisez le même compte que pour accéder à l'ERP.", 13, Muted, false);
            intro.Margin = new Thickness(0, 6, 0, 24);
            panel.Children.Add(intro);

            panel.Children.Add(UI.Text("Adresse e-mail", 12, Ink, true));
            var email = new TextBox {
                Margin = new Thickness(0, 6, 0, 14),
                Padding = new Thickness(9, 8, 9, 8),
                FontSize = 14,
                BorderBrush = UI.Brush("#CBD5E1")
            };
            UI.Name(email, "Adresse e-mail");
            panel.Children.Add(email);

            panel.Children.Add(UI.Text("Mot de passe", 12, Ink, true));
            var password = new PasswordBox {
                Margin = new Thickness(0, 6, 0, 14),
                Padding = new Thickness(9, 8, 9, 8),
                FontSize = 14,
                BorderBrush = UI.Brush("#CBD5E1")
            };
            UI.Name(password, "Mot de passe");
            panel.Children.Add(password);

            var keep = new CheckBox {
                Content = "Rester connecté sur cet ordinateur",
                IsChecked = true,
                Margin = new Thickness(0, 0, 0, 18),
                Foreground = UI.Brush("#334155")
            };
            panel.Children.Add(keep);

            var error = UI.Text(loginMessage, 12, "#B91C1C", false);
            error.Margin = new Thickness(0, 0, 0, 12);
            error.Visibility = loginMessage == "" ? Visibility.Collapsed : Visibility.Visible;
            panel.Children.Add(error);

            Button submit = null;
            Action doLogin = async delegate
            {
                if (loggingIn) return;
                string address = email.Text.Trim();
                string secret = password.Password;
                if (address == "" || secret == "")
                {
                    error.Text = "Veuillez renseigner votre email et mot de passe.";
                    error.Visibility = Visibility.Visible;
                    return;
                }
                loggingIn = true;
                submit.IsEnabled = false;
                submit.Content = "Connexion…";
                error.Visibility = Visibility.Collapsed;
                bool keepSession = keep.IsChecked == true;
                try
                {
                    string currentServer = server;
                    HttpResult result = await Task.Run(() => Api.Send(currentServer, "/api/desktop/login", null,
                        J.Map("email", address, "password", secret, "rememberMe", keepSession)));
                    if (closed) return;
                    if (result.Status == 200 && !String.IsNullOrEmpty(result.Cookie))
                    {
                        generation++;
                        ClearPrivateData();
                        sessionVersion++;
                        token = result.Cookie;
                        linkedDesktop = false;
                        remember = keepSession;
                        data = null;
                        offline = false;
                        loginMessage = "";
                        syncMessage = "";
                        password.Clear();
                        Persist();
                        Render();
                        Sync();
                    }
                    else
                    {
                        string message = J.S(result.Body, "error");
                        error.Text = message != "" ? message : "Connexion impossible. Réessayez.";
                        error.Visibility = Visibility.Visible;
                    }
                }
                catch
                {
                    if (!closed)
                    {
                        error.Text = "Impossible de joindre le serveur ERP. Vérifiez votre connexion Internet et réessayez.";
                        error.Visibility = Visibility.Visible;
                    }
                }
                finally
                {
                    loggingIn = false;
                    submit.IsEnabled = true;
                    submit.Content = "Se connecter";
                }
            };
            submit = UI.Button("Se connecter", "Se connecter", doLogin, Blue, "#FFFFFF");
            submit.Padding = new Thickness(12, 11, 12, 11);
            submit.FontSize = 14;
            panel.Children.Add(submit);
            KeyEventHandler enter = delegate(object sender, KeyEventArgs e)
            {
                if (e.Key == System.Windows.Input.Key.Enter) { doLogin(); e.Handled = true; }
            };
            email.KeyDown += enter;
            password.KeyDown += enter;

            Data calendarSession = CalendarSession();
            if (J.S(calendarSession, "token") != "")
            {
                string cachedName = J.S(calendarSession, "name");
                var reuse = UI.Button(cachedName == "" ? "Utiliser la session de Vectora Agenda" : "Continuer avec " + cachedName,
                    "Utiliser la session de Vectora Agenda", delegate
                    {
                        if (loggingIn) return;
                        Data current = CalendarSession();
                        string existing = J.S(current, "token");
                        if (existing == "")
                        {
                            error.Text = "La session de Vectora Agenda n'est plus disponible. Connectez-vous avec votre compte.";
                            error.Visibility = Visibility.Visible;
                            return;
                        }
                        generation++;
                        ClearPrivateData();
                        sessionVersion++;
                        token = existing;
                        linkedDesktop = false;
                        remember = keep.IsChecked == true;
                        data = null;
                        offline = false;
                        loginMessage = "";
                        syncMessage = "";
                        Persist();
                        Render();
                        Sync();
                    }, "#E0E7FF", Blue);
                reuse.Padding = new Thickness(12, 10, 12, 10);
                reuse.Margin = new Thickness(0, 12, 0, 0);
                reuse.ToolTip = "Utiliser la session de Vectora Agenda";
                panel.Children.Add(reuse);
            }

            var serverText = UI.Text(server, 11, Muted, false);
            serverText.Margin = new Thickness(0, 20, 0, 0);
            serverText.TextAlignment = TextAlignment.Center;
            panel.Children.Add(serverText);

            body.Children.Add(new ScrollViewer { Content = panel, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
            Dispatcher.BeginInvoke(new Action(delegate { if (token == "") email.Focus(); }), DispatcherPriority.Input);
        }

        List<Data> Items() { return data == null ? new List<Data>() : J.Items(data, "items"); }

        void AddRow(UIElement element, bool fill)
        {
            int index = body.RowDefinitions.Count;
            body.RowDefinitions.Add(new RowDefinition {
                Height = fill ? new GridLength(1, GridUnitType.Star) : GridLength.Auto
            });
            Grid.SetRow(element, index);
            body.Children.Add(element);
        }

        Border Banner(string message, string background, string foreground)
        {
            return new Border {
                Background = UI.Brush(background),
                CornerRadius = new CornerRadius(8),
                Padding = new Thickness(10, 7, 10, 7),
                Margin = new Thickness(0, 0, 0, 8),
                Child = UI.Text(message, 11, foreground, false)
            };
        }

        Border Empty(string title, string description)
        {
            var panel = new StackPanel();
            var t = UI.Text(title, 13, Ink, true);
            t.TextAlignment = TextAlignment.Center;
            panel.Children.Add(t);
            var d = UI.Text(description, 11, Muted, false);
            d.TextAlignment = TextAlignment.Center;
            d.Margin = new Thickness(0, 5, 0, 0);
            panel.Children.Add(d);
            return new Border {
                Background = Brushes.White,
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(12, 16, 12, 16),
                Child = panel
            };
        }

        void Detail(Panel panel, string label, string value)
        {
            if (String.IsNullOrWhiteSpace(value)) return;
            panel.Children.Add(UI.Text(label, 11, Muted, true));
            var text = UI.Text(value, 13, Ink, false);
            text.Margin = new Thickness(0, 3, 0, 13);
            panel.Children.Add(text);
        }

        bool changing;
        string changingId = "";
        string actionMessage = "";
        string undoId = "";
        string undoTitle = "";

        Data ReadEncrypted(string path)
        {
            try
            {
                if (!File.Exists(path)) return new Data();
                byte[] bytes = System.Security.Cryptography.ProtectedData.Unprotect(
                    File.ReadAllBytes(path),
                    System.Text.Encoding.UTF8.GetBytes("VectoraAgenda.v1"),
                    System.Security.Cryptography.DataProtectionScope.CurrentUser);
                return J.Read(System.Text.Encoding.UTF8.GetString(bytes));
            }
            catch { return new Data(); }
        }

        Data CalendarSession()
        {
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Vectora", "Agenda");
            Data session = ReadEncrypted(Path.Combine(dir, "session.dat"));
            string existing = J.S(session, "token");
            // Sessions managed by the desktop application remain linked to that application.
            if (existing == "" || J.S(session, "server") != server ||
                Api.TokenExpiry(existing) <= DateTime.UtcNow || J.B(session, "linkedDesktop"))
                return new Data();

            Data cached = ReadEncrypted(Path.Combine(dir, "cache.dat"));
            string name = "";
            if (J.S(cached, "server") == server)
                name = J.S(J.Child(J.Child(cached, "data"), "user"), "name");
            return J.Map("token", existing, "name", name);
        }

        static bool IsToday(Data item) { return J.S(item, "date") == Key(Today()); }

        static bool IsOverdue(Data item)
        {
            return !J.B(item, "done") && !J.B(item, "noDueDate") &&
                String.CompareOrdinal(J.S(item, "date"), Key(Today())) < 0;
        }

        static string PriorityColor(Data item)
        {
            switch (J.S(item, "priority"))
            {
                case "URGENT": return "#DC2626";
                case "HIGH": return "#D97706";
                case "LOW": return "#64748B";
                default: return "#2563EB";
            }
        }

        static string DayLabel(Data item)
        {
            DateTime date;
            string day = J.S(item, "date");
            if (DateTime.TryParseExact(day, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date))
                return date.ToString("dd/MM/yyyy", UI.Fr);
            return day;
        }

        static string When(Data item)
        {
            string time = J.S(item, "time");
            if (J.B(item, "noDueDate")) return "Sans échéance";
            if (IsToday(item)) return time == "" ? "Aujourd'hui" : time;
            return DayLabel(item) + (time == "" ? "" : " · " + time);
        }

        void RenderTasks()
        {
            if (offline)
            {
                string message = data != null
                    ? "Hors connexion. Dernières données synchronisées : " + SyncedTime() + ". Reconnectez-vous pour modifier les tâches."
                    : "Hors connexion. Aucune tâche enregistrée sur cet ordinateur. Nouvelle tentative automatique.";
                AddRow(Banner(message, "#FEF3C7", "#92400E"), false);
            }
            if (data != null && J.S(data, "today") != Key(Today()))
                AddRow(Banner("Les données enregistrées datent d'un jour précédent. Synchronisez pour obtenir toutes les tâches du jour.", "#FEF3C7", "#92400E"), false);
            if (data != null && J.B(data, "truncated"))
                AddRow(Banner("Affichage limité aux tâches les plus récentes. Choisissez « Mes tâches » ou ouvrez l'ERP pour tout consulter.", "#FEF3C7", "#92400E"), false);
            if (actionMessage != "")
                AddRow(Banner(actionMessage, "#FEE2E2", "#B91C1C"), false);

            List<Data> items = Items();
            List<Data> today = items.Where(IsToday).ToList();
            List<Data> remaining = today.Where(i => !J.B(i, "done")).ToList();
            List<Data> completed = today.Where(i => J.B(i, "done")).ToList();
            List<Data> overdue = items.Where(IsOverdue).ToList();

            var summary = new StackPanel();
            var top = new Grid();
            top.ColumnDefinitions.Add(new ColumnDefinition());
            top.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            var dateText = UI.Text(Capitalize(Today().ToString("dddd d MMMM yyyy", UI.Fr)), 16, Ink, true);
            top.Children.Add(dateText);

            var scopeButton = UI.Button(scope == "mine" ? "Mes tâches ▾" : "Équipe ▾",
                "Choisir les tâches affichées", null, "Transparent", "#334155");
            scopeButton.Padding = new Thickness(4, 3, 4, 3);
            scopeButton.FontSize = 11;
            scopeButton.IsEnabled = !changing;
            scopeButton.Click += delegate
            {
                var menu = new ContextMenu();
                Menu(menu, "Mes tâches", delegate { SetScope("mine"); }, scope == "mine");
                Menu(menu, "Équipe — tâches autorisées", delegate { SetScope("all"); }, scope == "all");
                menu.PlacementTarget = scopeButton;
                menu.IsOpen = true;
            };
            Grid.SetColumn(scopeButton, 1);
            top.Children.Add(scopeButton);
            summary.Children.Add(top);

            if (data != null)
            {
                var user = UI.Line(J.S(J.Child(data, "user"), "name"), 11, Muted, false);
                user.Margin = new Thickness(0, 2, 0, 12);
                summary.Children.Add(user);

                string progressLabel = today.Count == 0 ? "Aucune tâche prévue aujourd'hui" :
                    completed.Count + " sur " + today.Count + (today.Count > 1 ? " tâches terminées" : " tâche terminée");
                summary.Children.Add(UI.Text(progressLabel, 12, Ink, true));

                var track = new Grid { Height = 7, Margin = new Thickness(0, 7, 0, 0) };
                double done = completed.Count;
                double left = today.Count - completed.Count;
                if (today.Count == 0) left = 1;
                track.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(done, GridUnitType.Star) });
                track.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(left, GridUnitType.Star) });
                var background = new Border { Background = UI.Brush("#E2E8F0"), CornerRadius = new CornerRadius(4) };
                Grid.SetColumnSpan(background, 2);
                track.Children.Add(background);
                track.Children.Add(new Border { Background = UI.Brush("#0D9488"), CornerRadius = new CornerRadius(4) });
                UI.Name(track, "Progression des tâches du jour");
                summary.Children.Add(track);
            }

            AddRow(new Border {
                Background = Brushes.White,
                CornerRadius = new CornerRadius(12),
                Padding = new Thickness(12),
                BorderBrush = UI.Brush("#E2E8F0"),
                BorderThickness = new Thickness(1),
                Child = summary
            }, false);

            var tabs = new UniformGrid { Columns = 3, Margin = new Thickness(0, 10, 0, 10) };
            AddTab(tabs, "today", "À faire", remaining.Count);
            AddTab(tabs, "overdue", "En retard", overdue.Count);
            AddTab(tabs, "done", "Terminées", completed.Count);
            AddRow(tabs, false);

            if (undoId != "") AddRow(UndoBar(), false);

            List<Data> shown = view == "overdue" ? overdue : view == "done" ? completed : remaining;
            var list = new StackPanel();
            if (data == null)
            {
                list.Children.Add(Empty(offline ? "Données indisponibles" : "Chargement de vos tâches…",
                    offline ? "Reconnectez-vous à Internet, puis cliquez sur Actualiser." : "Synchronisation avec Vectora ERP."));
            }
            else if (!J.B(data, "allowed"))
            {
                list.Children.Add(Empty("Accès non autorisé", "Votre compte n'a pas accès aux tâches. Contactez un administrateur."));
            }
            else if (shown.Count == 0)
            {
                string title = view == "overdue" ? "Aucune tâche en retard" :
                    view == "done" ? "Aucune tâche terminée aujourd'hui" :
                    today.Count > 0 ? "Toutes les tâches du jour sont terminées" : "Aucune tâche pour aujourd'hui";
                string description = view == "overdue" ? "Vous n'avez aucune tâche précédente à terminer." :
                    view == "done" ? "Les tâches du jour que vous terminez apparaîtront ici." :
                    "Les nouvelles tâches de l'ERP apparaîtront ici automatiquement.";
                list.Children.Add(Empty(title, description));
            }
            else
            {
                foreach (Data item in shown.Take(200)) list.Children.Add(Card(item));
                if (shown.Count > 200)
                    list.Children.Add(UI.Text("200 tâches affichées sur " + shown.Count + ". Ouvrez l'ERP pour consulter les autres.", 11, Muted, false));
            }

            agendaScroll = new ScrollViewer {
                Content = list,
                VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
                HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled
            };
            AddRow(agendaScroll, true);
        }

        void AddTab(Panel panel, string value, string label, int count)
        {
            bool active = view == value;
            string color = value == "overdue" && count > 0 ? "#DC2626" : Blue;
            var button = UI.Button(label + " (" + count + ")", "Afficher : " + label,
                delegate { view = value; Render(); },
                active ? Blue : "#FFFFFF", active ? "#FFFFFF" : color);
            button.Margin = new Thickness(1, 0, 1, 0);
            button.Padding = new Thickness(2, 6, 2, 6);
            button.FontSize = 11;
            button.FontWeight = FontWeights.SemiBold;
            panel.Children.Add(button);
        }

        Border UndoBar()
        {
            var grid = new Grid();
            grid.ColumnDefinitions.Add(new ColumnDefinition());
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            grid.Children.Add(UI.Line("Terminée : " + undoTitle, 11, "#065F46", false));
            string id = undoId;
            var undo = UI.Button("Annuler", "Annuler la dernière modification", delegate
            {
                ChangeTask(id, false, "");
            }, "Transparent", Blue);
            undo.IsEnabled = !changing && !offline;
            Grid.SetColumn(undo, 1);
            grid.Children.Add(undo);
            return new Border {
                Background = UI.Brush("#ECFDF5"),
                CornerRadius = new CornerRadius(8),
                Padding = new Thickness(10, 2, 4, 2),
                Margin = new Thickness(0, 0, 0, 8),
                Child = grid
            };
        }

        Border Card(Data item)
        {
            bool done = J.B(item, "done");
            string id = J.S(item, "id");
            string title = J.S(item, "title");
            var grid = new Grid();
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            grid.ColumnDefinitions.Add(new ColumnDefinition());

            string action = done ? "Rouvrir : " + title : "Terminer : " + title;
            var check = UI.Button(changingId == id ? "…" : done ? "✓" : "", action,
                delegate { ChangeTask(id, !done, title); },
                done ? "#0D9488" : "#FFFFFF", "#FFFFFF");
            check.Width = 25;
            check.Height = 25;
            check.Padding = new Thickness(0);
            check.FontSize = 14;
            check.FontWeight = FontWeights.Bold;
            check.BorderBrush = UI.Brush(done ? "#0D9488" : "#94A3B8");
            check.BorderThickness = new Thickness(1.5);
            check.Margin = new Thickness(10, 0, 2, 0);
            check.VerticalAlignment = VerticalAlignment.Center;
            check.IsEnabled = J.B(item, "canChange") && !offline && !changing;
            if (!J.B(item, "canChange")) check.ToolTip = "Cette tâche ne peut pas être modifiée depuis le widget.";
            else if (offline) check.ToolTip = "Reconnectez-vous pour modifier cette tâche.";
            grid.Children.Add(check);

            var panel = new StackPanel();
            var meta = new Grid();
            meta.ColumnDefinitions.Add(new ColumnDefinition());
            meta.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            meta.Children.Add(UI.Line(When(item), 10, IsOverdue(item) ? "#DC2626" : Muted, true));
            var priority = UI.Text(J.S(item, "priorityLabel"), 10, PriorityColor(item), true);
            priority.Margin = new Thickness(6, 0, 0, 0);
            Grid.SetColumn(priority, 1);
            meta.Children.Add(priority);
            panel.Children.Add(meta);

            var name = UI.Text(title, 13, done ? Muted : Ink, true);
            name.Margin = new Thickness(0, 3, 0, 2);
            name.MaxHeight = 38;
            name.TextTrimming = TextTrimming.CharacterEllipsis;
            if (done) name.TextDecorations = TextDecorations.Strikethrough;
            panel.Children.Add(name);

            var parts = new List<string> { J.S(item, "project"), J.S(item, "status") };
            if (scope == "all") parts.Add(J.S(item, "assignee"));
            panel.Children.Add(UI.Line(String.Join(" · ", parts.Where(p => p != "")), 11, Muted, false));

            var details = UI.Button(panel, "Détails : " + title, delegate { detailId = id; Render(); }, "Transparent", Ink);
            details.HorizontalContentAlignment = HorizontalAlignment.Stretch;
            details.Padding = new Thickness(8, 9, 10, 9);
            Grid.SetColumn(details, 1);
            grid.Children.Add(details);

            return new Border {
                Background = Brushes.White,
                CornerRadius = new CornerRadius(10),
                BorderBrush = UI.Brush("#E2E8F0"),
                BorderThickness = new Thickness(1),
                Margin = new Thickness(0, 0, 0, 6),
                Child = grid
            };
        }

        void RenderDetail(Data item)
        {
            var panel = new StackPanel { Margin = new Thickness(4) };
            var back = UI.Button("‹ Retour aux tâches", "Retour aux tâches", delegate { detailId = ""; Render(); }, "#E2E8F0", Ink);
            back.HorizontalAlignment = HorizontalAlignment.Left;
            back.Margin = new Thickness(0, 0, 0, 16);
            panel.Children.Add(back);

            if (offline)
                panel.Children.Add(Banner("Hors connexion. Dernières données synchronisées : " + SyncedTime() + ".", "#FEF3C7", "#92400E"));
            if (actionMessage != "")
                panel.Children.Add(Banner(actionMessage, "#FEE2E2", "#B91C1C"));

            panel.Children.Add(UI.Text("Priorité : " + J.S(item, "priorityLabel"), 12, PriorityColor(item), true));
            var title = UI.Text(J.S(item, "title"), 21, Ink, true);
            title.Margin = new Thickness(0, 6, 0, 18);
            panel.Children.Add(title);

            string time = J.S(item, "time");
            Detail(panel, "Échéance", J.B(item, "noDueDate") ? "Sans échéance" :
                DayLabel(item) + (time == "" ? "" : " · " + time));
            Detail(panel, "Statut", J.S(item, "status") + (IsOverdue(item) ? " · En retard" : ""));
            Detail(panel, "Client ou projet", J.S(item, "project"));
            Detail(panel, "Responsable", J.S(item, "assignee"));
            Detail(panel, "Notes", J.S(item, "notes"));

            string id = J.S(item, "id");
            string taskTitle = J.S(item, "title");
            bool done = J.B(item, "done");
            if (J.B(item, "canChange"))
            {
                string label = changingId == id ? "Enregistrement…" : done ? "Rouvrir la tâche" : "Marquer comme terminée";
                var toggle = UI.Button(label, label, delegate { ChangeTask(id, !done, taskTitle); }, "#0F766E", "#FFFFFF");
                toggle.Padding = new Thickness(12, 10, 12, 10);
                toggle.Margin = new Thickness(0, 10, 0, 8);
                toggle.IsEnabled = !offline && !changing;
                panel.Children.Add(toggle);
            }

            string path = J.S(item, "path");
            var open = UI.Button("Ouvrir dans Vectora ERP", "Ouvrir dans Vectora ERP", delegate { OpenErp(path); }, Blue, "#FFFFFF");
            open.Padding = new Thickness(12, 10, 12, 10);
            open.Margin = new Thickness(0, 4, 0, 0);
            panel.Children.Add(open);
            body.Children.Add(new ScrollViewer { Content = panel, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
        }

        async void ChangeTask(string id, bool done, string title)
        {
            if (closed || token == "" || changing || offline) return;
            changing = true;
            changingId = id;
            actionMessage = "";
            string currentToken = token;
            string currentServer = server;
            string currentScope = scope;
            int sessionGeneration = sessionVersion;
            generation++;
            Render();

            try
            {
                HttpResult result = await Task.Run(() => Api.Send(currentServer, "/api/desktop/tasks", currentToken,
                    J.Map("id", id, "done", done, "scope", currentScope)));
                if (closed || sessionGeneration != sessionVersion || token != currentToken) return;

                if (result.Status == 401 || (result.Status >= 300 && result.Status < 400))
                {
                    SignOut("Votre session a expiré ou votre accès a changé. Veuillez vous reconnecter.");
                    return;
                }
                if (result.Status == 200)
                {
                    if (data != null)
                    {
                        var updated = new List<Data>();
                        foreach (Data item in Items())
                        {
                            if (J.S(item, "id") == id)
                            {
                                item["done"] = done;
                                item["status"] = done ? "Terminée" : "À faire";
                                if (done && !IsToday(item)) continue;
                            }
                            updated.Add(item);
                        }
                        data["items"] = updated.ToArray();
                        Persist();
                    }
                    undoId = done ? id : "";
                    undoTitle = done ? title : "";
                    Program.Signal(@"Local\VectoraAgenda.Refresh");
                }
                else
                {
                    string error = J.S(result.Body, "error");
                    actionMessage = error != "" ? error : "Impossible de modifier la tâche. Réessayez.";
                    if (result.Status == 403 || result.Status == 409) undoId = "";
                }
            }
            catch (Exception)
            {
                if (closed || sessionGeneration != sessionVersion) return;
                offline = true;
                actionMessage = "La modification n'a pas pu être confirmée. Vérifiez votre connexion et actualisez les tâches.";
            }
            finally
            {
                changing = false;
                changingId = "";
                if (!closed)
                {
                    generation++;
                    Render();
                    if (token != "") Sync();
                }
            }
        }

        int sessionVersion;

        DateTime lastNotificationCheck = DateTime.MinValue;

        void CheckNotifications()
        {
            if ((DateTime.UtcNow - lastNotificationCheck).TotalSeconds < 15) return;
            lastNotificationCheck = DateTime.UtcNow;
            if (data == null || J.B(settings, "notificationsDisabled")) return;

            var due = new List<Data>();
            foreach (Data item in Items())
            {
                if (J.B(item, "done") || !J.B(item, "mine") || !IsToday(item) || J.S(item, "time") == "") continue;
                DateTime start;
                if (!DateTime.TryParseExact(J.S(item, "date") + " " + J.S(item, "time"), "yyyy-MM-dd HH:mm",
                    CultureInfo.InvariantCulture, DateTimeStyles.None, out start)) continue;
                double minutes = (start - AlgeriaNow()).TotalMinutes;
                string key = J.S(item, "id") + "|" + J.S(item, "date") + "|" + J.S(item, "time");
                if (minutes <= 10 && minutes >= -1 && notified.Add(key)) due.Add(item);
            }
            if (due.Count == 0) return;
            string title = due.Count == 1 ? "Tâche à " + J.S(due[0], "time") : due.Count + " tâches à venir";
            string text = String.Join("\n", due.Take(3).Select(i => J.S(i, "title")));
            if (text.Length > 240) text = text.Substring(0, 240);
            tray.ShowBalloonTip(8000, title, text, System.Windows.Forms.ToolTipIcon.Info);
        }
    }
}
