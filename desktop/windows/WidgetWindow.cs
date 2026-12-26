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

    partial class WidgetWindow : Window
    {
        const string Ink = "#0F172A";
        const string Muted = "#64748B";
        const string Blue = "#4F46E5";

        string server;
        string token = "";
        bool remember = true;
        Data settings;
        Data data;
        DateTime month;
        DateTime selected;
        string scope = "mine";
        string filter = "all";
        string view = "day";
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
        TodayTasksView tasksView;
        ScrollViewer tasksScroll;
        Grid contentGrid;
        UniformGrid navigation;
        TextBlock headerTitle;
        bool showingTasks;
        EventWaitHandle tasksShowEvent;
        EventWaitHandle calendarShowEvent;

        public WidgetWindow(string exe)
        {
            server = Store.ReadServer(exe);
            settings = Store.Load("settings.json", false);
            selected = Today();
            month = new DateTime(selected.Year, selected.Month, 1);
            lastToday = Key(selected);
            scope = J.S(settings, "scope") == "all" ? "all" : "mine";

            Title = "Vectora Agenda";
            WindowStyle = WindowStyle.None;
            ShowInTaskbar = false;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            FontFamily = new FontFamily("Segoe UI");
            ResizeMode = ResizeMode.CanResize;
            MinWidth = ExpandedMinWidth;
            MinHeight = ExpandedMinHeight;
            Rect area = SystemParameters.WorkArea;
            Width = Clamp(Number("width", 420), MinWidth, area.Width);
            Height = Clamp(Number("height", 760), MinHeight, area.Height - 16);
            Left = area.Right - Width - 16;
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
            root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
            root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            var layers = new Grid();
            layers.Children.Add(root);
            outer.Child = layers;
            Content = outer;

            BuildHeader();
            navigation = new UniformGrid { Columns = 2, Margin = new Thickness(12, 10, 12, 0) };
            Grid.SetRow(navigation, 1);
            root.Children.Add(navigation);
            contentGrid = new Grid { ClipToBounds = true };
            Grid.SetRow(contentGrid, 2);
            root.Children.Add(contentGrid);
            body = new Grid { Margin = new Thickness(12, 10, 12, 6) };
            contentGrid.Children.Add(AdaptiveScroll(body));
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
                    Data cachedData = J.Child(cached, "data");
                        if (J.S(cachedData, "month") == MonthKey())
                        {
                            data = cachedData;
                            cachedViews[MonthKey() + "|" + scope] = cachedData;
                            lastAccess = J.Write(J.Child(cachedData, "access")) + "|" + J.S(J.Child(cachedData, "user"), "role");
                            syncMessage = "Données enregistrées · synchronisation…";
                        }
                }
            }
            else
            {
                ClearPrivateData();
                if (savedToken != "") loginMessage = "Votre session a expiré. Veuillez vous reconnecter.";
            }

            showingTasks = Environment.GetCommandLineArgs().Contains("--tasks") ||
                (!Environment.GetCommandLineArgs().Contains("--calendar") && J.S(settings, "activeView") == "tasks");
            if (token == "") Store.Delete("tasks-cache.dat");
            tasksView = new TodayTasksView(this);
            tasksScroll = AdaptiveScroll(tasksView.Element);
            tasksScroll.SetBinding(VisibilityProperty, new System.Windows.Data.Binding("Visibility") { Source = tasksView.Element });
            contentGrid.Children.Add(tasksScroll);
            InitializeScale();
            InitializeLayout();
            layers.Children.Add(resizeLayer);
            tasksShowEvent = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\VectoraAgenda.ShowTasks");
            calendarShowEvent = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\VectoraAgenda.ShowCalendar");

            showEvent = new EventWaitHandle(false, EventResetMode.AutoReset, Program.ShowName);
            exitEvent = new EventWaitHandle(false, EventResetMode.AutoReset, Program.ExitName);
            sessionEvent = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\VectoraAgenda.Session");
            refreshEvent = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\VectoraAgenda.Refresh");

            timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(500) };
            timer.Tick += delegate { Tick(); };
            timer.Start();

            SourceInitialized += delegate
            {
                IntPtr handle = new WindowInteropHelper(this).Handle;
                const int GWL_EXSTYLE = -20;
                const int WS_EX_TOOLWINDOW = 0x00000080;
                const int WS_EX_APPWINDOW = 0x00040000;
                int style = GetWindowLong(handle, GWL_EXSTYLE);
                SetWindowLong(handle, GWL_EXSTYLE, (style | WS_EX_TOOLWINDOW) & ~WS_EX_APPWINDOW);
                var source = HwndSource.FromHwnd(handle);
                if (source != null) source.AddHook(WindowHook);
            };
            Loaded += delegate
            {
                Render();
                tasksView.Show();
                if (token != "") SyncAll();
            };
            StateChanged += delegate
            {
                if (WindowState == WindowState.Minimized) HideWidget();
            };
            Application.Current.SessionEnding += OnSessionEnding;
            Closing += delegate(object sender, System.ComponentModel.CancelEventArgs e)
            {
                SaveSettings();
                if (!exiting)
                {
                    e.Cancel = true;
                    HideWidget();
                }
            };
            Closed += delegate
            {
                closed = true;
                if (Application.Current != null) Application.Current.SessionEnding -= OnSessionEnding;
                generation++;
                timer.Stop();
                if (tasksView != null) tasksView.Dispose();
                if (tasksShowEvent != null) tasksShowEvent.Dispose();
                if (calendarShowEvent != null) calendarShowEvent.Dispose();
                if (tray != null) { tray.Visible = false; tray.Dispose(); }
                if (showEvent != null) showEvent.Dispose();
                if (exitEvent != null) exitEvent.Dispose();
                if (sessionEvent != null) sessionEvent.Dispose();
                if (refreshEvent != null) refreshEvent.Dispose();
            };
            KeyDown += delegate(object sender, KeyEventArgs e)
            {
                if (e.Key == System.Windows.Input.Key.F5 && token != "") { SyncAll(); e.Handled = true; }
                if (e.Key == System.Windows.Input.Key.Escape)
                {
                    if (showingTasks) { if (tasksView.CloseDetail()) e.Handled = true; }
                    else if (detailId != "") { detailId = ""; Render(); e.Handled = true; }
                }
            };
        }

        static DateTime AlgeriaNow() { return DateTime.UtcNow.AddHours(1); }
        static DateTime Today() { return AlgeriaNow().Date; }
        static string Key(DateTime date) { return date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture); }
        string MonthKey() { return month.ToString("yyyy-MM", CultureInfo.InvariantCulture); }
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
                    settings["left"] = collapsed ? Left - collapsedShift : Left;
                    settings["top"] = Top;
                    settings["width"] = collapsed ? expandedWidth : Width;
                    settings["height"] = collapsed ? expandedHeight : Height;
                }
                settings["collapsed"] = collapsed;
                settings["scale"] = uiScale;
                settings["topmost"] = Topmost;
                settings["scope"] = scope;
                settings["activeView"] = showingTasks ? "tasks" : "calendar";
                Store.Save("settings.json", settings, false);
            }
            catch { }
        }

        void BuildHeader()
        {
            var header = new Border {
                CornerRadius = collapsed ? new CornerRadius(15) : new CornerRadius(15, 15, 0, 0),
                Padding = collapsed ? new Thickness(14, 6, 8, 6) : new Thickness(16, 12, 10, 12),
                Background = new LinearGradientBrush(
                    (Color)ColorConverter.ConvertFromString("#2563EB"),
                    (Color)ColorConverter.ConvertFromString("#6D28D9"), 0)
            };
            var grid = new Grid();
            grid.ColumnDefinitions.Add(new ColumnDefinition());
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            var titles = new StackPanel { Background = Brushes.Transparent, VerticalAlignment = VerticalAlignment.Center };
            var brand = UI.Line("VECTORA DIGITAL", 10, "#E0E7FF", true);
            headerTitle = UI.Line(showingTasks ? "Tâches du jour" : "Mon agenda", collapsed ? 14 : 21, "#FFFFFF", true);
            if (uiScale > 100)
            {
                if (!collapsed) titles.Children.Add(FitTitle(brand));
                titles.Children.Add(FitTitle(headerTitle));
            }
            else
            {
                if (!collapsed) titles.Children.Add(brand);
                titles.Children.Add(headerTitle);
            }
            grid.Children.Add(titles);

            var actions = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            var fold = UI.Button(collapsed ? "Déplier" : "Plier", collapsed ? "Déplier le widget" : "Plier le widget",
                ToggleCollapsed, "#5558D6", "#FFFFFF");
            fold.Padding = new Thickness(7, 5, 7, 5);
            fold.Margin = new Thickness(0, 0, 3, 0);
            fold.ToolTip = collapsed ? "Déplier le widget et retrouver sa taille précédente" : "Plier le widget pour libérer de l'espace sur le bureau";
            actions.Children.Add(fold);

            Button pin = null;
            pin = UI.Button(Topmost ? "Épinglé" : "Épingler", "Toujours au premier plan", delegate
            {
                Topmost = !Topmost;
                if (Topmost) settings["desktop"] = false;
                pin.Content = Topmost ? "Épinglé" : "Épingler";
                SaveSettings();
            }, "#5558D6", "#FFFFFF");
            pin.Padding = new Thickness(7, 5, 7, 5);
            pin.Margin = new Thickness(0, 0, 3, 0);
            if (!collapsed) actions.Children.Add(pin);
            var minimize = UI.Button("—", "Réduire", delegate { HideWidget(); }, "Transparent", "#FFFFFF");
            minimize.Padding = new Thickness(6, 5, 6, 5);
            minimize.ToolTip = "Masquer en arrière-plan";
            if (!collapsed) actions.Children.Add(minimize);
            var hide = UI.Button("×", "Fermer", delegate { HideWidget(); }, "Transparent", "#FFFFFF");
            hide.ToolTip = "Masquer en arrière-plan";
            actions.Children.Add(hide);
            Grid.SetColumn(actions, 1);
            grid.Children.Add(actions);

            titles.MouseLeftButtonDown += delegate(object sender, MouseButtonEventArgs e)
            {
                if (e.ButtonState == MouseButtonState.Pressed)
                {
                    try { DragMove(); SaveSettings(); } catch (InvalidOperationException) { }
                }
            };
            header.MouseRightButtonUp += delegate(object sender, MouseButtonEventArgs e)
            {
                OpenHeaderMenu(header);
                e.Handled = true;
            };
            header.Child = grid;
            headerElement = header;
            root.Children.Add(header);
        }

        void BuildFooter()
        {
            footer = new Grid { Margin = new Thickness(12, 2, 18, 8) };
            footer.ColumnDefinitions.Add(new ColumnDefinition());
            footer.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            footer.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            footer.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            footerText = UI.Line("", 11, Muted, false);
            footer.Children.Add(footerText);
            var refresh = UI.Button("Actualiser", "Actualiser", delegate { if (token != "") SyncAll(); }, "Transparent", Blue);
            refresh.Padding = new Thickness(5, 5, 5, 5);
            Grid.SetColumn(refresh, 1);
            footer.Children.Add(refresh);
            var size = UI.Button("Taille", "Taille du widget", null, "Transparent", "#334155");
            size.Padding = new Thickness(5, 5, 5, 5);
            size.Click += delegate
            {
                var sizeMenu = new ContextMenu();
                AddSizeItems(sizeMenu);
                sizeMenu.Items.Add(new Separator());
                AddScaleMenu(sizeMenu);
                sizeMenu.PlacementTarget = size;
                sizeMenu.Placement = PlacementMode.Top;
                sizeMenu.IsOpen = true;
            };
            Grid.SetColumn(size, 2);
            footer.Children.Add(size);
            var menu = UI.Button("Options", "Options", null, "Transparent", "#334155");
            menu.Padding = new Thickness(5, 5, 5, 5);
            menu.Click += delegate { OpenMenu(menu); };
            Grid.SetColumn(menu, 3);
            footer.Children.Add(menu);

            footerWrapper = new Grid();
            footerWrapper.Children.Add(footer);
            Grid.SetRow(footerWrapper, 3);
            root.Children.Add(footerWrapper);
        }

        void BuildTray()
        {
            tray = new System.Windows.Forms.NotifyIcon();
            try { tray.Icon = System.Drawing.Icon.ExtractAssociatedIcon(System.Reflection.Assembly.GetExecutingAssembly().Location); }
            catch { }
            if (tray.Icon == null) tray.Icon = System.Drawing.SystemIcons.Application;
            tray.Text = "Vectora Agenda";
            var menu = new System.Windows.Forms.ContextMenuStrip();
            menu.Items.Add("Afficher le widget", null, delegate { Dispatcher.BeginInvoke(new Action(ShowWidget)); });
            var foldItem = menu.Items.Add("Plier le widget", null, delegate
            {
                Dispatcher.BeginInvoke(new Action(delegate { ToggleCollapsed(); ShowWidget(); }));
            });
            menu.Opening += delegate { foldItem.Text = collapsed ? "Déplier le widget" : "Plier le widget"; };
            menu.Items.Add("Mise à l'échelle…", null, delegate { Dispatcher.BeginInvoke(new Action(ShowScaleDialog)); });
            menu.Items.Add("Actualiser", null, delegate { Dispatcher.BeginInvoke(new Action(delegate { if (token != "") SyncAll(); })); });
            menu.Items.Add("Quitter", null, delegate { Dispatcher.BeginInvoke(new Action(ExitWidget)); });
            tray.ContextMenuStrip = menu;
            tray.MouseClick += delegate(object sender, System.Windows.Forms.MouseEventArgs e)
            {
                if (e.Button == System.Windows.Forms.MouseButtons.Left)
                    Dispatcher.BeginInvoke(new Action(ShowWidget));
            };
            tray.DoubleClick += delegate { Dispatcher.BeginInvoke(new Action(ShowWidget)); };
            tray.BalloonTipClicked += delegate { Dispatcher.BeginInvoke(new Action(ShowWidget)); };
            tray.Visible = true;
        }

        bool exiting;

        void HideWidget()
        {
            if (closed) return;
            SaveSettings();
            Hide();
        }

        void ExitWidget()
        {
            exiting = true;
            Close();
        }

        void OnSessionEnding(object sender, SessionEndingCancelEventArgs e)
        {
            exiting = true;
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
                catch (Exception ex) { MessageBox.Show(this, ex.Message, "Vectora Agenda"); }
            };
            menu.Items.Add(item);
            return item;
        }

        void OpenMenu(Button anchor)
        {
            var menu = new ContextMenu();
            Menu(menu, "Ouvrir Vectora ERP", delegate { OpenErp("/dashboard"); }, null);
            menu.Items.Add(new Separator());
            Menu(menu, collapsed ? "Déplier le widget" : "Plier le widget", ToggleCollapsed, null);
            AddSizeMenu(menu);
            AddScaleMenu(menu);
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
            Menu(menu, "Notifications des prochains événements", delegate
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
            Menu(menu, "Masquer en arrière-plan", delegate { HideWidget(); }, null);
            Menu(menu, "Quitter", delegate { ExitWidget(); }, null);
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

        [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
        static extern int GetWindowLong(IntPtr hWnd, int index);

        [DllImport("user32.dll", EntryPoint = "SetWindowLongW")]
        static extern int SetWindowLong(IntPtr hWnd, int index, int value);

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
            if (path != "/dashboard" && path != "/rendez-vous" && path != "/relances" && path != "/relances?tab=rdv")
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
                MessageBox.Show(this, "Impossible d'ouvrir l'ERP.\n" + ex.Message, "Vectora Agenda");
            }
        }

        void Tick()
        {
            if (closed) return;
            if (exitEvent.WaitOne(0)) { ExitWidget(); return; }
            if (showEvent.WaitOne(0)) ShowWidget();
            if (tasksShowEvent.WaitOne(0)) { SwitchView(true); SetCollapsed(false, true); ShowWidget(); }
            if (calendarShowEvent.WaitOne(0)) { SwitchView(false); SetCollapsed(false, true); ShowWidget(); }
            if (sessionEvent.WaitOne(0))
            {
                Data session = Store.Load("session.dat", true);
                string incoming = J.S(session, "token");
                generation++;
                sessionRevision++;
                data = null;
                cachedViews.Clear();
                lastAccess = "";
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
                    loginMessage = "Connectez-vous à Vectora ERP pour afficher votre agenda.";
                    Render();
                }
            }
            EnsureTasksSession();
            if (refreshEvent.WaitOne(0) && token != "") SyncAll();
            if (token == "") return;

            if (Api.TokenExpiry(token) <= DateTime.UtcNow)
            {
                SignOut("Votre session a expiré. Veuillez vous reconnecter.");
                return;
            }

            string today = Key(Today());
            if (today != lastToday)
            {
                bool wasToday = Key(selected) == lastToday;
                lastToday = today;
                if (wasToday)
                {
                    selected = Today();
                    month = new DateTime(selected.Year, selected.Month, 1);
                    detailId = "";
                    ChangePeriod();
                }
                else Render();
            }

            int interval = offline ? 15 : 60;
            if (!syncing && (DateTime.UtcNow - lastAttempt).TotalSeconds >= interval) Sync();
            tasksView.Tick();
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
                    Store.Delete("tasks-cache.dat");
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
            try { Store.Delete("tasks-cache.dat"); } catch { }
        }

        void SignOut(string message)
        {
            generation++;
            sessionRevision++;
            token = "";
            data = null;
            cachedViews.Clear();
            lastAccess = "";
            detailId = "";
            offline = false;
            pendingSync = false;
            syncMessage = "";
            loginMessage = message;
            notified.Clear();
            ClearPrivateData();
            Render();
        }

        Dictionary<string, Data> cachedViews = new Dictionary<string, Data>();
        string lastAccess = "";

        void ChangePeriod()
        {
            generation++;
            data = null;
            Data cached;
            if (cachedViews.TryGetValue(MonthKey() + "|" + scope, out cached)) data = cached;
            detailId = "";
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
            string requestedMonth = MonthKey();
            string requestedScope = scope;
            UpdateFooter();

            try
            {
                HttpResult result = await Task.Run(() => Api.Send(currentServer,
                    "/api/desktop/calendar?month=" + Uri.EscapeDataString(requestedMonth) +
                    "&scope=" + Uri.EscapeDataString(requestedScope), currentToken, null));
                if (closed || currentGeneration != generation) return;

                if (result.Status == 401 || result.Status == 403 || (result.Status >= 300 && result.Status < 400))
                {
                    SignOut("Votre session a expiré ou votre accès a changé. Veuillez vous reconnecter.");
                    return;
                }
                if (result.Status != 200)
                    throw new IOException("Serveur indisponible (" + result.Status + ").");

                Data response = result.Body;
                if (J.S(response, "month") != requestedMonth ||
                    J.S(response, "scope") != requestedScope ||
                    J.S(J.Child(response, "user"), "id") == "" ||
                    !(J.Get(response, "items") is System.Collections.IEnumerable))
                    throw new IOException("Réponse inattendue du serveur ERP.");

                string previous = data == null ? "" : J.Write(data["items"]);
                bool first = data == null;
                string previousAccess = data == null ? "" : J.Write(J.Child(data, "access"));
                string previousUser = data == null ? "" : J.Write(J.Child(data, "user"));
                bool wasOffline = offline;
                string currentAccess = J.Write(J.Child(response, "access")) + "|" + J.S(J.Child(response, "user"), "role");
                if (lastAccess != "" && lastAccess != currentAccess)
                {
                    cachedViews.Clear();
                    tasksView.Reset(token);
                    tasksView.Refresh();
                }
                lastAccess = currentAccess;
                data = response;
                string cacheKey = requestedMonth + "|" + requestedScope;
                if (cachedViews.Count >= 12 && !cachedViews.ContainsKey(cacheKey)) cachedViews.Clear();
                cachedViews[cacheKey] = response;
                offline = false;
                syncMessage = "";
                Persist();

                bool changed = first || wasOffline || previous != J.Write(data["items"]) ||
                    previousAccess != J.Write(J.Child(data, "access")) ||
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
            if (showingTasks && token != "" && tasksView != null)
            {
                tasksView.FillFooter(footerText);
                return;
            }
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
            EnsureTasksSession();
            UpdateNavigation();
            double offset = agendaScroll == null ? 0 : agendaScroll.VerticalOffset;
            string renderKey = MonthKey() + "|" + Key(selected) + "|" + filter + "|" + view + "|" + scope + "|" + detailId;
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
                RenderCalendar();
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
                        token = result.Cookie;
                        sessionRevision++;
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

            var serverText = UI.Text(server, 11, Muted, false);
            serverText.Margin = new Thickness(0, 20, 0, 0);
            serverText.TextAlignment = TextAlignment.Center;
            panel.Children.Add(serverText);

            body.Children.Add(new ScrollViewer { Content = panel, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
            Dispatcher.BeginInvoke(new Action(delegate { if (token == "") email.Focus(); }), DispatcherPriority.Input);
        }

        List<Data> Items() { return data == null ? new List<Data>() : J.Items(data, "items"); }

        List<Data> Filtered()
        {
            return Items().Where(i => filter == "all" || J.S(i, "kind") == filter).ToList();
        }

        static string KindColor(string kind)
        {
            if (kind == "task") return "#2563EB";
            if (kind == "appointment") return "#7C3AED";
            return "#D97706";
        }

        static string KindLabel(string kind)
        {
            if (kind == "task") return "Tâche";
            if (kind == "appointment") return "Rendez-vous";
            return "Rappel commercial";
        }

        static bool IsOverdue(Data item)
        {
            string kind = J.S(item, "kind");
            return !J.B(item, "done") && (kind == "task" || kind == "reminder") &&
                String.CompareOrdinal(J.S(item, "date"), Key(Today())) < 0;
        }

        void AddRow(UIElement element, bool fill)
        {
            int index = body.RowDefinitions.Count;
            body.RowDefinitions.Add(new RowDefinition {
                Height = fill ? new GridLength(1, GridUnitType.Star) : GridLength.Auto
            });
            Grid.SetRow(element, index);
            body.Children.Add(element);
        }

        void MoveMonth(int delta)
        {
            DateTime next = month.AddMonths(delta);
            if (next.Year < 2000 || next.Year > 2100) return;
            month = next;
            selected = next.Year == Today().Year && next.Month == Today().Month ? Today() : next;
            view = "day";
            ChangePeriod();
        }

        void GoToday()
        {
            bool changed = month.Year != Today().Year || month.Month != Today().Month;
            selected = Today();
            month = new DateTime(selected.Year, selected.Month, 1);
            view = "day";
            detailId = "";
            if (changed || data == null) ChangePeriod();
            else Render();
        }

        void RenderCalendar()
        {
            if (offline)
            {
                string message = data != null
                    ? "Hors connexion. Dernières données synchronisées : " + SyncedTime() + ". Nouvelle tentative automatique."
                    : "Hors connexion. Ce mois n'est pas disponible sur cet ordinateur. Nouvelle tentative automatique.";
                AddRow(Banner(message, "#FEF3C7", "#92400E"), false);
            }
            else if (data != null && J.B(data, "truncated"))
            {
                AddRow(Banner("Affichage limité aux premiers éléments. Choisissez « Mes éléments » ou ouvrez l'ERP pour tout consulter.", "#FEF3C7", "#92400E"), false);
            }

            var calendar = new StackPanel();
            var nav = new Grid { Margin = new Thickness(0, 0, 0, 6) };
            nav.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            nav.ColumnDefinitions.Add(new ColumnDefinition());
            nav.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            nav.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            var previous = UI.Button("‹", "Mois précédent", delegate { MoveMonth(-1); }, "Transparent", Ink);
            previous.FontSize = 20;
            previous.Padding = new Thickness(10, 0, 10, 2);
            nav.Children.Add(previous);
            var title = UI.Text(Capitalize(month.ToString("MMMM yyyy", UI.Fr)), 16, Ink, true);
            title.TextAlignment = TextAlignment.Center;
            Grid.SetColumn(title, 1);
            nav.Children.Add(title);
            var next = UI.Button("›", "Mois suivant", delegate { MoveMonth(1); }, "Transparent", Ink);
            next.FontSize = 20;
            next.Padding = new Thickness(10, 0, 10, 2);
            Grid.SetColumn(next, 2);
            nav.Children.Add(next);
            var todayButton = UI.Button("Aujourd'hui", "Aujourd'hui", GoToday, "#EEF2FF", Blue);
            todayButton.Margin = new Thickness(4, 2, 0, 2);
            Grid.SetColumn(todayButton, 3);
            nav.Children.Add(todayButton);
            if (uiScale > 100)
            {
                title.TextWrapping = TextWrapping.NoWrap;
                nav.Margin = new Thickness(0);
                calendar.Children.Add(new FitToWidth(nav) { Margin = new Thickness(0, 0, 0, 6) });
            }
            else calendar.Children.Add(nav);

            var days = new UniformGrid { Columns = 7 };
            foreach (string day in new[] { "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim" })
            {
                var label = UI.Text(day, 10, Muted, true);
                label.TextAlignment = TextAlignment.Center;
                label.Margin = new Thickness(0, 2, 0, 4);
                days.Children.Add(label);
            }

            int startOffset = ((int)month.DayOfWeek + 6) % 7;
            DateTime first = month.AddDays(-startOffset);
            int weeks = (int)Math.Ceiling((startOffset + DateTime.DaysInMonth(month.Year, month.Month)) / 7.0);
            var byDay = Filtered().GroupBy(i => J.S(i, "date")).ToDictionary(g => g.Key, g => g.ToList());
            double layoutHeight = collapsed ? expandedHeight : Height;
            bool compact = layoutHeight > 0 && layoutHeight / ScaleFactor < 650;

            for (int n = 0; n < weeks * 7; n++)
            {
                DateTime day = first.AddDays(n);
                string key = Key(day);
                bool isSelected = day.Date == selected.Date;
                bool isToday = day.Date == Today();
                List<Data> dayItems;
                if (!byDay.TryGetValue(key, out dayItems)) dayItems = new List<Data>();

                var content = new StackPanel { HorizontalAlignment = HorizontalAlignment.Center };
                var number = UI.Text(day.Day.ToString(UI.Fr), 12,
                    isSelected ? "#FFFFFF" : day.Month != month.Month ? "#94A3B8" : isToday ? Blue : Ink,
                    isSelected || isToday);
                number.TextAlignment = TextAlignment.Center;
                content.Children.Add(number);
                var dots = new StackPanel {
                    Orientation = Orientation.Horizontal,
                    HorizontalAlignment = HorizontalAlignment.Center,
                    Height = 5,
                    Margin = new Thickness(0, 2, 0, 0)
                };
                foreach (string kind in new[] { "task", "appointment", "reminder" })
                {
                    if (dayItems.Any(i => J.S(i, "kind") == kind))
                    {
                        dots.Children.Add(new System.Windows.Shapes.Ellipse {
                            Width = 4, Height = 4,
                            Margin = new Thickness(1, 0, 1, 0),
                            Fill = UI.Brush(isSelected ? "#FFFFFF" : KindColor(kind))
                        });
                    }
                }
                content.Children.Add(dots);

                string label = Capitalize(day.ToString("dddd d MMMM yyyy", UI.Fr)) +
                    " — " + dayItems.Count + (dayItems.Count > 1 ? " éléments" : " élément");
                var button = UI.Button(content, label, delegate
                {
                    selected = day;
                    view = "day";
                    if (day.Month != month.Month || day.Year != month.Year)
                    {
                        if (day.Year >= 2000 && day.Year <= 2100)
                        {
                            month = new DateTime(day.Year, day.Month, 1);
                            ChangePeriod();
                            return;
                        }
                    }
                    Render();
                }, isSelected ? Blue : isToday ? "#EEF2FF" : "Transparent", Ink);
                button.Padding = new Thickness(0, compact ? 1 : 3, 0, compact ? 1 : 3);
                button.Margin = new Thickness(1, 0, 1, 1);
                if (isToday && !isSelected)
                {
                    button.BorderBrush = UI.Brush("#A5B4FC");
                    button.BorderThickness = new Thickness(1);
                }
                days.Children.Add(button);
            }
            calendar.Children.Add(days);
            AddRow(new Border {
                Background = Brushes.White,
                CornerRadius = new CornerRadius(12),
                Padding = new Thickness(8),
                BorderBrush = UI.Brush("#E2E8F0"),
                BorderThickness = new Thickness(1),
                Child = calendar
            }, false);

            var filters = new UniformGrid { Columns = 4, Margin = new Thickness(0, 8, 0, 6) };
            AddFilter(filters, "all", "Tout", Blue);
            AddFilter(filters, "task", "Tâches", KindColor("task"));
            AddFilter(filters, "appointment", "Rendez-vous", KindColor("appointment"));
            AddFilter(filters, "reminder", "Rappels", KindColor("reminder"));
            AddRow(filters, false);

            var toolbar = new AdaptiveToolbar { Margin = new Thickness(0, 0, 0, 6) };
            var views = new StackPanel { Orientation = Orientation.Horizontal };
            int overdueCount = Filtered().Count(IsOverdue);
            AddView(views, "day", "Jour");
            AddView(views, "upcoming", "À venir");
            AddView(views, "overdue", "En retard" + (overdueCount > 0 ? " (" + overdueCount + ")" : ""));
            toolbar.Children.Add(views);

            var scopeButton = UI.Button(scope == "mine" ? "Mes éléments ▾" : "Équipe ▾",
                "Choisir les éléments affichés", null, "Transparent", "#334155");
            scopeButton.Padding = new Thickness(4, 3, 4, 3);
            scopeButton.FontSize = 11;
            scopeButton.Click += delegate
            {
                var menu = new ContextMenu();
                Menu(menu, "Mes éléments", delegate { SetScope("mine"); }, scope == "mine");
                Menu(menu, "Équipe — éléments autorisés", delegate { SetScope("all"); }, scope == "all");
                menu.PlacementTarget = scopeButton;
                menu.IsOpen = true;
            };
            toolbar.Children.Add(scopeButton);
            AddRow(toolbar, false);

            var list = new StackPanel();
            string heading;
            List<Data> shown;
            string todayKey = Key(Today());
            string endKey = Key(Today().AddDays(30));
            if (view == "upcoming")
            {
                heading = "À venir — 30 prochains jours";
                shown = Filtered().Where(i => !J.B(i, "done") &&
                    String.CompareOrdinal(J.S(i, "date"), todayKey) >= 0 &&
                    String.CompareOrdinal(J.S(i, "date"), endKey) <= 0).ToList();
            }
            else if (view == "overdue")
            {
                heading = "Tâches et rappels en retard";
                shown = Filtered().Where(IsOverdue).ToList();
            }
            else
            {
                heading = Capitalize(selected.ToString("dddd d MMMM", UI.Fr));
                shown = Filtered().Where(i => J.S(i, "date") == Key(selected)).ToList();
            }

            var userName = data == null ? "" : J.S(J.Child(data, "user"), "name");
            var headingGrid = new Grid { Margin = new Thickness(2, 0, 2, 6) };
            headingGrid.ColumnDefinitions.Add(new ColumnDefinition());
            headingGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            headingGrid.Children.Add(UI.Line(heading, 13, Ink, true));
            var userLabel = UI.Line(userName, 11, Muted, false);
            userLabel.MaxWidth = 130;
            userLabel.Margin = new Thickness(8, 0, 0, 0);
            Grid.SetColumn(userLabel, 1);
            headingGrid.Children.Add(userLabel);
            list.Children.Add(headingGrid);

            if (data == null)
            {
                list.Children.Add(Empty(offline ? "Données indisponibles" : "Chargement de votre agenda…",
                    offline ? "Reconnectez-vous à Internet, puis cliquez sur Actualiser." : "Synchronisation avec Vectora ERP."));
            }
            else if (shown.Count == 0)
            {
                string emptyTitle = view == "upcoming" ? "Aucun élément à venir" :
                    view == "overdue" ? "Aucun élément en retard" : "Aucun élément pour cette journée";
                string description = filter != "all" ? "Aucun élément ne correspond à ce filtre." :
                    scope == "mine" ? "Vous pouvez consulter les éléments de l'équipe autorisés pour votre compte avec le menu « Mes éléments »." :
                    "Les nouveaux éléments de l'ERP apparaîtront ici automatiquement.";
                Data access = J.Child(data, "access");
                if (!J.B(access, "tasks") && !J.B(access, "appointments") && !J.B(access, "reminders"))
                    description = "Votre compte n'a pas accès à ces éléments. Contactez un administrateur.";
                else if (filter != "all" && !Allowed(filter))
                    description = "Votre compte n'a pas accès à cette catégorie.";
                list.Children.Add(Empty(emptyTitle, description));
            }
            else
            {
                // Limit rendered cards to keep the widget responsive; narrow the view with filters.
                foreach (Data item in shown.Take(200)) list.Children.Add(Card(item));
                if (shown.Count > 200)
                    list.Children.Add(UI.Text("200 éléments affichés sur " + shown.Count + ". Utilisez les filtres pour affiner la liste.", 11, Muted, false));
            }

            agendaScroll = new ScrollViewer {
                Content = list,
                VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
                HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled
            };
            AddRow(agendaScroll, true);
        }

        bool Allowed(string kind)
        {
            Data access = J.Child(data, "access");
            if (kind == "task") return J.B(access, "tasks");
            if (kind == "appointment") return J.B(access, "appointments");
            return J.B(access, "reminders");
        }

        void SetScope(string value)
        {
            if (scope == value) return;
            scope = value;
            SaveSettings();
            ChangePeriod();
        }

        void AddFilter(Panel panel, string value, string label, string color)
        {
            bool active = filter == value;
            var button = UI.Button(label, "Filtrer : " + label, delegate { filter = value; Render(); },
                active ? color : "#FFFFFF", active ? "#FFFFFF" : color);
            button.Margin = new Thickness(1, 0, 1, 0);
            button.Padding = new Thickness(2, 5, 2, 5);
            button.FontSize = 11;
            button.FontWeight = FontWeights.SemiBold;
            panel.Children.Add(button);
        }

        void AddView(Panel panel, string value, string label)
        {
            var button = UI.Button(label, label, delegate { view = value; Render(); },
                view == value ? "#E2E8F0" : "Transparent", view == value ? Ink : Muted);
            button.FontSize = 11;
            button.Padding = new Thickness(6, 3, 6, 3);
            panel.Children.Add(button);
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

        string TimeLabel(Data item)
        {
            string time = J.S(item, "time");
            if (time == "") return "Journée";
            string end = J.S(item, "endTime");
            return end == "" ? time : time + " – " + end;
        }

        Button Card(Data item)
        {
            string kind = J.S(item, "kind");
            var grid = new Grid();
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(4) });
            grid.ColumnDefinitions.Add(new ColumnDefinition());
            grid.Children.Add(new Border {
                Background = UI.Brush(KindColor(kind)),
                CornerRadius = new CornerRadius(2),
                Margin = new Thickness(0, 1, 0, 1)
            });

            var panel = new StackPanel { Margin = new Thickness(9, 0, 0, 0) };
            string when = TimeLabel(item);
            if (view != "day")
            {
                DateTime date;
                if (DateTime.TryParseExact(J.S(item, "date"), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date))
                    when = date.ToString("dd/MM", UI.Fr) + " · " + when;
            }
            var meta = new Grid();
            meta.ColumnDefinitions.Add(new ColumnDefinition());
            meta.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            meta.Children.Add(UI.Line(KindLabel(kind) + " · " + when, 10, KindColor(kind), true));
            var status = UI.Text(IsOverdue(item) ? "En retard" : J.S(item, "status"), 10,
                IsOverdue(item) ? "#DC2626" : J.B(item, "done") ? "#047857" : Muted, false);
            Grid.SetColumn(status, 1);
            meta.Children.Add(status);
            panel.Children.Add(meta);

            var title = UI.Line(J.S(item, "title"), 13, J.B(item, "done") ? Muted : Ink, true);
            title.Margin = new Thickness(0, 3, 0, 1);
            if (J.B(item, "done")) title.TextDecorations = TextDecorations.Strikethrough;
            panel.Children.Add(title);

            string subtitle = J.S(item, "subtitle");
            if (scope == "all")
                subtitle = String.Join(" · ", new[] { subtitle, J.S(item, "assignee") }.Where(s => s != ""));
            if (subtitle != "") panel.Children.Add(UI.Line(subtitle, 11, Muted, false));
            Grid.SetColumn(panel, 1);
            grid.Children.Add(panel);

            string id = J.S(item, "id");
            var button = UI.Button(grid, "Détails : " + J.S(item, "title"), delegate { detailId = id; Render(); }, "#FFFFFF", Ink);
            button.HorizontalContentAlignment = HorizontalAlignment.Stretch;
            button.Padding = new Thickness(8);
            button.Margin = new Thickness(0, 0, 0, 5);
            button.BorderBrush = UI.Brush("#E2E8F0");
            button.BorderThickness = new Thickness(1);
            return button;
        }

        void RenderDetail(Data item)
        {
            var panel = new StackPanel { Margin = new Thickness(4, 4, 4, 4) };
            var back = UI.Button("‹ Retour au calendrier", "Retour au calendrier", delegate { detailId = ""; Render(); }, "#E2E8F0", Ink);
            back.HorizontalAlignment = HorizontalAlignment.Left;
            back.Margin = new Thickness(0, 0, 0, 16);
            panel.Children.Add(back);

            if (offline)
                panel.Children.Add(Banner("Hors connexion. Dernières données synchronisées : " + SyncedTime() + ".", "#FEF3C7", "#92400E"));

            string kind = J.S(item, "kind");
            panel.Children.Add(UI.Text(KindLabel(kind), 12, KindColor(kind), true));
            var title = UI.Text(J.S(item, "title"), 21, Ink, true);
            title.Margin = new Thickness(0, 6, 0, 18);
            panel.Children.Add(title);

            DateTime date;
            string day = J.S(item, "date");
            if (DateTime.TryParseExact(day, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date))
                day = Capitalize(date.ToString("dddd d MMMM yyyy", UI.Fr));
            Detail(panel, "Date", day + " · " + TimeLabel(item));
            Detail(panel, "Statut", IsOverdue(item) ? J.S(item, "status") + " · En retard" : J.S(item, "status"));
            Detail(panel, "Informations", J.S(item, "subtitle"));
            Detail(panel, "Responsable", J.S(item, "assignee"));
            Detail(panel, "Lieu", J.S(item, "location"));
            Detail(panel, "Téléphone", J.S(item, "phone"));
            Detail(panel, "Notes", J.S(item, "notes"));

            string path = J.S(item, "path");
            var open = UI.Button("Ouvrir dans Vectora ERP", "Ouvrir dans Vectora ERP", delegate { OpenErp(path); }, Blue, "#FFFFFF");
            open.Padding = new Thickness(12, 10, 12, 10);
            open.Margin = new Thickness(0, 10, 0, 0);
            panel.Children.Add(open);
            body.Children.Add(new ScrollViewer { Content = panel, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
        }

        void Detail(Panel panel, string label, string value)
        {
            if (String.IsNullOrWhiteSpace(value)) return;
            panel.Children.Add(UI.Text(label, 11, Muted, true));
            var text = UI.Text(value, 13, Ink, false);
            text.Margin = new Thickness(0, 3, 0, 13);
            panel.Children.Add(text);
        }

        DateTime lastNotificationCheck = DateTime.MinValue;

        void CheckNotifications()
        {
            if ((DateTime.UtcNow - lastNotificationCheck).TotalSeconds < 15) return;
            lastNotificationCheck = DateTime.UtcNow;
            if (data == null || J.B(settings, "notificationsDisabled")) return;

            var due = new List<Data>();
            foreach (Data item in Items())
            {
                if (J.B(item, "done") || !J.B(item, "mine") || J.S(item, "time") == "") continue;
                DateTime start;
                if (!DateTime.TryParse(J.S(item, "startsAt"), CultureInfo.InvariantCulture,
                    DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out start)) continue;
                double minutes = (start.ToUniversalTime() - DateTime.UtcNow).TotalMinutes;
                string key = J.S(item, "id") + "|" + J.S(item, "startsAt");
                if (minutes <= 10 && minutes >= -1 && notified.Add(key)) due.Add(item);
            }
            if (due.Count == 0) return;
            string title = due.Count == 1 ? KindLabel(J.S(due[0], "kind")) + " à " + J.S(due[0], "time") :
                due.Count + " événements à venir";
            string text = String.Join("\n", due.Take(3).Select(i => J.S(i, "title")));
            if (text.Length > 240) text = text.Substring(0, 240);
            tray.ShowBalloonTip(8000, title, text, System.Windows.Forms.ToolTipIcon.Info);
        }
        int sessionRevision;
        int tasksSessionRevision;

        public string SharedServer { get { return server; } }
        public string SharedToken { get { return token; } }
        public Data SharedSettings { get { return settings; } }
        public bool CanPersist
        {
            get
            {
                if (!remember || token == "") return false;
                if (linkedDesktop)
                {
                    Data shared = Store.Load("session.dat", true);
                    return J.S(shared, "token") == token && J.S(shared, "server") == server;
                }
                return true;
            }
        }

        public void SaveSharedSettings() { SaveSettings(); }
        public void EndSharedSession(string message) { SignOut(message); }
        public void OpenSharedErp(string path) { OpenErp(path); }
        public MenuItem SharedMenu(ContextMenu menu, string label, Action action, bool? check)
        {
            return Menu(menu, label, action, check);
        }
        public void UpdateSharedFooter() { UpdateFooter(); }

        public void CalendarChanged()
        {
            if (closed || token == "") return;
            // Discard any calendar response that started before the task was changed.
            generation++;
            cachedViews.Clear();
            Sync();
        }

        void EnsureTasksSession()
        {
            if (tasksView == null || tasksSessionRevision == sessionRevision) return;
            tasksSessionRevision = sessionRevision;
            tasksView.Reset(token);
            if (token != "") tasksView.Refresh();
        }

        void SyncAll()
        {
            if (token == "") return;
            EnsureTasksSession();
            Sync();
            tasksView.Refresh();
        }

        void SwitchView(bool tasks)
        {
            if (showingTasks == tasks) return;
            showingTasks = tasks;
            if (headerTitle != null) headerTitle.Text = tasks ? "Tâches du jour" : "Mon agenda";
            if (tasks) tasksView.Show();
            else Render();
            UpdateNavigation();
            UpdateFooter();
            SaveSettings();
        }

        void UpdateNavigation()
        {
            if (navigation == null) return;
            if (headerTitle != null) headerTitle.Text = showingTasks ? "Tâches du jour" : "Mon agenda";
            bool signedIn = token != "";
            navigation.Visibility = signedIn && !collapsed ? Visibility.Visible : Visibility.Collapsed;
            body.Visibility = !signedIn || !showingTasks ? Visibility.Visible : Visibility.Collapsed;
            if (tasksView != null)
                tasksView.Element.Visibility = signedIn && showingTasks ? Visibility.Visible : Visibility.Collapsed;

            navigation.Children.Clear();
            AddNavigation("Calendrier", false);
            AddNavigation("Tâches du jour", true);
        }

        void AddNavigation(string label, bool tasks)
        {
            bool active = showingTasks == tasks;
            var button = UI.Button(label, "Ouvrir : " + label, delegate { SwitchView(tasks); },
                active ? "#0F172A" : "#E2E8F0", active ? "#FFFFFF" : "#334155");
            button.FontSize = 13;
            button.FontWeight = FontWeights.SemiBold;
            button.Padding = new Thickness(8, 7, 8, 7);
            button.Margin = tasks ? new Thickness(3, 0, 0, 0) : new Thickness(0, 0, 3, 0);
            navigation.Children.Add(button);
        }

    }
}
