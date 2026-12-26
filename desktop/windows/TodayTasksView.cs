using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;

namespace VectoraAgenda
{
    using Data = Dictionary<string, object>;

    // The today's tasks view shares the window and session of the combined widget.
    class TodayTasksView
    {
        const string Ink = "#0F172A";
        const string Muted = "#64748B";
        const string Blue = "#4F46E5";

        readonly WidgetWindow host;
        public readonly Grid Element;
        Grid body { get { return Element; } }
        string server { get { return host.SharedServer; } }
        string token = "";
        Data data;
        string scope = "mine";
        string view = "today";
        string detailId = "";
        string syncMessage = "";
        bool offline;
        bool syncing;
        bool pendingSync;
        int generation;
        int sessionVersion;
        string lastToday;
        DateTime lastAttempt = DateTime.MinValue;
        bool closed;
        bool changing;
        string changingId = "";
        string actionMessage = "";
        string undoId = "";
        string undoTitle = "";
        bool renderedTruncated;
        ScrollViewer agendaScroll;
        string previousRenderKey = "";

        public TodayTasksView(WidgetWindow owner)
        {
            host = owner;
            Element = new Grid { Margin = new Thickness(12, 10, 12, 6) };
            scope = J.S(host.SharedSettings, "tasksScope") == "all" ? "all" : "mine";
            lastToday = Key(Today());
            token = host.SharedToken;
            if (token != "")
            {
                Data cached = Store.Load("tasks-cache.dat", true);
                if (J.S(cached, "server") == server && J.S(cached, "session") == SessionHash(token) &&
                    J.S(J.Child(cached, "data"), "scope") == scope)
                {
                    data = J.Child(cached, "data");
                    syncMessage = "Données enregistrées · synchronisation…";
                }
                else Store.Delete("tasks-cache.dat");
            }
        }

        public void Reset(string newToken)
        {
            generation++;
            sessionVersion++;
            token = newToken;
            data = null;
            detailId = "";
            offline = false;
            pendingSync = false;
            syncMessage = "";
            actionMessage = "";
            undoId = "";
            undoTitle = "";
            lastToday = Key(Today());
            Store.Delete("tasks-cache.dat");
            Render();
        }

        public static string SessionHash(string value)
        {
            using (var sha = System.Security.Cryptography.SHA256.Create())
                return Convert.ToBase64String(sha.ComputeHash(System.Text.Encoding.UTF8.GetBytes(value)));
        }

        public void Dispose()
        {
            closed = true;
            generation++;
        }

        public void Refresh() { Sync(); }

        public void Tick()
        {
            if (closed || token == "") return;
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
            if (!syncing && !changing && (DateTime.UtcNow - lastAttempt).TotalSeconds >= interval) Sync();
        }

        public bool CloseDetail()
        {
            if (detailId == "") return false;
            detailId = "";
            Render();
            return true;
        }

        public void Show() { Render(); }

        public void Persist()
        {
            try
            {
                if (host.CanPersist && token != "" && token == host.SharedToken && data != null)
                    Store.Save("tasks-cache.dat", J.Map("server", server, "session", SessionHash(token), "data", data), true);
                else if (!host.CanPersist || token == "" || data == null)
                {
                    if (token == host.SharedToken) Store.Delete("tasks-cache.dat");
                }
            }
            catch
            {
                syncMessage = "Impossible d'enregistrer les données sur cet ordinateur.";
            }
        }

        void SaveSettings()
        {
            host.SharedSettings["tasksScope"] = scope;
            host.SaveSharedSettings();
        }

        void SignOut(string message) { host.EndSharedSession(message); }
        void OpenErp(string path) { host.OpenSharedErp(path); }
        MenuItem Menu(ContextMenu menu, string label, Action action, bool? check)
        {
            return host.SharedMenu(menu, label, action, check);
        }

        static DateTime AlgeriaNow() { return DateTime.UtcNow.AddHours(1); }

        static DateTime Today() { return AlgeriaNow().Date; }

        static string Key(DateTime date) { return date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture); }

        static string Capitalize(string text)
        {
            return String.IsNullOrEmpty(text) ? "" : Char.ToUpper(text[0], UI.Fr) + text.Substring(1);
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

        public void UpdateFooter() { host.UpdateSharedFooter(); }

        public void FillFooter(TextBlock footerText)
        {
            if (syncing || changing)
            {
                footerText.Text = changing ? "Enregistrement…" : "Synchronisation…";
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

            if (token == "") { UpdateFooter(); return; }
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
                    host.CalendarChanged();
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


    }
}
