using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;

namespace VectoraERP
{
    using Data = Dictionary<string, object>;

    partial class MainWindow
    {
        readonly string notificationPath = Path.Combine(Files.DataDir, "notifications.dat");
        string notificationDevice;
        string notificationToken = "";
        int notificationGeneration;
        bool notificationPolling;
        HttpWebRequest notificationRequest;
        DateTime nextNotificationPoll = DateTime.MinValue;
        DateTime lastNotificationReminders = DateTime.MinValue;
        List<string> notificationAcks = new List<string>();
        Window notificationWindow;
        StackPanel notificationStack;
        DispatcherTimer notificationTimer;

        string NotificationDevice()
        {
            if (notificationDevice == null)
            {
                string saved = Json.S(settings, "notificationDevice");
                if (!System.Text.RegularExpressions.Regex.IsMatch(saved, "^[a-f0-9]{32}$"))
                {
                    saved = Guid.NewGuid().ToString("N");
                    settings["notificationDevice"] = saved;
                    Files.Save(settingsPath, settings, false);
                }
                notificationDevice = saved;
            }
            return notificationDevice;
        }

        string NotificationPreferenceKey()
        {
            return Files.Hash(Encoding.UTF8.GetBytes(server + "|" + owner));
        }

        bool DesktopNotificationsEnabled()
        {
            if (owner == "") return false;
            object value;
            Data preferences = settings.TryGetValue("notificationPreferences", out value) ? value as Data : null;
            string key = NotificationPreferenceKey();
            if (preferences != null && preferences.ContainsKey(key)) return Json.B(preferences, key);
            return true;
        }

        void RememberNotificationsEnabled(bool enabled)
        {
            if (owner == "") return;
            object value;
            Data preferences = settings.TryGetValue("notificationPreferences", out value) ? value as Data : null;
            if (preferences == null)
            {
                preferences = new Data();
                settings["notificationPreferences"] = preferences;
            }
            string key = NotificationPreferenceKey();
            if (preferences.ContainsKey(key) && Json.B(preferences, key) == enabled) return;
            preferences[key] = enabled;
            SaveSettings();
        }

        bool KeepInBackground()
        {
            if (settings.ContainsKey("background")) return Json.B(settings, "background");
            return currentToken != "" && DesktopNotificationsEnabled();
        }

        async Task InitializeDesktopNotifications()
        {
            string device = NotificationDevice();
            string script =
                "(function(){if(window===window.top&&location.origin===" + Json.Write(new Data { { "origin", origin.GetLeftPart(UriPartial.Authority) } }) +
                ".origin){Object.defineProperty(window,'vectoraDesktopNotifications',{value:'" + device + "'});}})();";
            await core.AddScriptToExecuteOnDocumentCreatedAsync(script);
        }

        class NotificationResponse
        {
            public int Status;
            public Data Body;
        }

        NotificationResponse SendNotificationRequest(string token, Data body, int timeout, bool track)
        {
            body["device"] = NotificationDeviceForRequest;
            var request = (HttpWebRequest)WebRequest.Create(server + "/api/desktop/notifications");
            request.Method = "POST";
            request.ContentType = "application/json";
            request.Timeout = timeout;
            request.ReadWriteTimeout = timeout;
            request.AllowAutoRedirect = false;
            request.UserAgent = "VectoraDesktop/" + Program.Version;
            request.Headers[HttpRequestHeader.Cookie] = "boostera_session=" + token;
            if (track)
            {
                notificationRequest = request;
            }
            try
            {
                byte[] bytes = Encoding.UTF8.GetBytes(Json.Write(body));
                request.ContentLength = bytes.Length;
                using (var stream = request.GetRequestStream()) stream.Write(bytes, 0, bytes.Length);
                using (var response = (HttpWebResponse)request.GetResponse())
                using (var reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                    return new NotificationResponse { Status = (int)response.StatusCode, Body = Json.Read(reader.ReadToEnd()) };
            }
            catch (WebException ex)
            {
                var response = ex.Response as HttpWebResponse;
                if (response == null) throw;
                using (response)
                {
                    Data error = new Data();
                    try
                    {
                        using (var reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                            error = Json.Read(reader.ReadToEnd());
                    }
                    catch { }
                    return new NotificationResponse { Status = (int)response.StatusCode, Body = error };
                }
            }
            finally
            {
                if (track && notificationRequest == request) notificationRequest = null;
            }
        }

        string NotificationDeviceForRequest { get { return notificationDevice ?? ""; } }

        void SaveNotificationAcks()
        {
            try
            {
                if (notificationToken == "")
                {
                    Files.Delete(notificationPath);
                    return;
                }
                Files.Save(notificationPath, new Data {
                    { "server", server },
                    { "session", Files.Hash(Encoding.UTF8.GetBytes(notificationToken)) },
                    { "ack", notificationAcks.ToArray() }
                }, true);
            }
            catch { }
        }

        void AbortNotificationRequest()
        {
            try
            {
                var request = notificationRequest;
                if (request != null) request.Abort();
            }
            catch { }
        }

        void ResetDesktopNotifications(string token)
        {
            if (notificationToken == token) return;
            NotificationDevice();
            string previous = notificationToken;
            bool initial = notificationGeneration == 0;
            notificationGeneration++;
            AbortNotificationRequest();
            CloseNotificationWindow();

            Data saved = Files.Load(notificationPath, true);
            notificationToken = token;
            notificationAcks = new List<string>();
            nextNotificationPoll = DateTime.MinValue;
            lastNotificationReminders = DateTime.MinValue;

            if (token != "" && Json.S(saved, "server") == server &&
                Json.S(saved, "session") == Files.Hash(Encoding.UTF8.GetBytes(token)))
            {
                object ack;
                if (saved.TryGetValue("ack", out ack) && ack is IEnumerable && !(ack is string))
                    foreach (object id in (IEnumerable)ack)
                        if (id is string) notificationAcks.Add((string)id);
            }

            if (previous == "" && initial)
            {
                // The previous application session may have ended before it detected a logout.
                string savedSession = Json.S(saved, "session");
                if (savedSession != "" && (token == "" || savedSession != Files.Hash(Encoding.UTF8.GetBytes(token))))
                    Files.Delete(notificationPath);
            }

            if (previous != "")
            {
                string oldToken = previous;
                Task.Run(new Action(delegate
                {
                    try
                    {
                        SendNotificationRequest(oldToken, new Data { { "action", "logout" } }, 8000, false);
                    }
                    catch { }
                }));
            }
            SaveNotificationAcks();
        }

        bool notificationWakeRequested;

        void WakeDesktopNotifications()
        {
            nextNotificationPoll = DateTime.MinValue;
            if (notificationPolling)
            {
                notificationWakeRequested = true;
                AbortNotificationRequest();
            }
        }

        async void PollDesktopNotifications()
        {
            if (closed || !sessionKnown) return;
            if (notificationToken != currentToken) ResetDesktopNotifications(currentToken);
            if (currentToken == "" || notificationPolling ||
                DateTime.UtcNow < nextNotificationPoll) return;

            string token = currentToken;
            string user = owner;
            int generation = notificationGeneration;
            if (Expired(DecodeToken(token)))
            {
                CloseNotificationWindow();
                return;
            }

            notificationPolling = true;
            bool reminders = (DateTime.UtcNow - lastNotificationReminders).TotalSeconds >= 60;
            if (reminders) lastNotificationReminders = DateTime.UtcNow;
            string[] ack = notificationAcks.Take(100).ToArray();
            bool enabled = DesktopNotificationsEnabled();
            int delay = 1000;
            try
            {
                var body = new Data {
                    { "action", "poll" },
                    { "ack", ack },
                    { "reminders", reminders },
                    { "wait", enabled }
                };
                NotificationResponse response = await Task.Run(() => SendNotificationRequest(token, body, 25000, true));
                if (closed || generation != notificationGeneration || token != currentToken) return;

                if (response.Status == 401 || response.Status == 403)
                {
                    CloseNotificationWindow();
                    notificationAcks.Clear();
                    SaveNotificationAcks();
                    delay = 30000;
                    CheckConnection(true);
                    return;
                }
                if (response.Status == 404)
                {
                    // An older server may not yet provide desktop notifications.
                    delay = 60000;
                    return;
                }
                if (response.Status != 200) throw new IOException("Notifications indisponibles.");
                if (Json.S(response.Body, "userId") != user) throw new IOException("Session différente.");

                notificationAcks.RemoveAll(id => ack.Contains(id));
                bool nowEnabled = Json.B(response.Body, "enabled");
                RememberNotificationsEnabled(nowEnabled);
                if (!nowEnabled)
                {
                    CloseNotificationWindow();
                    delay = 15000;
                }
                else
                {
                    object items;
                    var received = new List<Data>();
                    if (response.Body.TryGetValue("notifications", out items) && items is IEnumerable && !(items is string))
                    {
                        foreach (object item in (IEnumerable)items)
                        {
                            Data notification = item as Data;
                            if (notification == null) continue;
                            string id = Json.S(notification, "id");
                            if (id == "" || notificationAcks.Contains(id)) continue;
                            received.Add(notification);
                        }
                    }
                    if (received.Count > 0)
                    {
                        DisplayDesktopNotifications(received, token);
                        foreach (Data notification in received) notificationAcks.Add(Json.S(notification, "id"));
                        delay = 0;
                        try
                        {
                            if (core != null && SameOrigin(core.Source))
                                await core.ExecuteScriptAsync("window.dispatchEvent(new Event('crm:new-notification'));");
                        }
                        catch { }
                    }
                }
                if (!closed && generation == notificationGeneration) SaveNotificationAcks();
            }
            catch
            {
                delay = 5000;
            }
            finally
            {
                notificationPolling = false;
                if (!closed)
                    nextNotificationPoll = generation == notificationGeneration && !notificationWakeRequested
                        ? DateTime.UtcNow.AddMilliseconds(delay)
                        : DateTime.MinValue;
                notificationWakeRequested = false;
            }
        }

        async void SetDesktopNotifications(bool enabled)
        {
            if (currentToken == "")
            {
                MessageBox.Show(this, "Connectez-vous à Vectora ERP pour modifier les notifications.", "Vectora ERP");
                return;
            }
            string token = currentToken;
            int generation = notificationGeneration;
            try
            {
                NotificationDevice();
                var response = await Task.Run(() => SendNotificationRequest(token,
                    new Data { { "action", enabled ? "enable" : "disable" } }, 10000, false));
                if (closed || generation != notificationGeneration || token != currentToken) return;
                if (response.Status != 200) throw new IOException();
                RememberNotificationsEnabled(enabled);
                if (!enabled) CloseNotificationWindow();
                WakeDesktopNotifications();
                if (core != null && SameOrigin(core.Source))
                    await core.ExecuteScriptAsync("window.dispatchEvent(new Event('vectora-desktop-notifications'));");
            }
            catch
            {
                if (!closed) MessageBox.Show(this, "Impossible de modifier les notifications. Vérifiez votre connexion.", "Vectora ERP");
            }
        }

        async void TestDesktopNotifications()
        {
            if (currentToken == "")
            {
                MessageBox.Show(this, "Connectez-vous à Vectora ERP pour recevoir des notifications.", "Vectora ERP");
                return;
            }
            string token = currentToken;
            try
            {
                NotificationDevice();
                var response = await Task.Run(() => SendNotificationRequest(token, new Data { { "action", "test" } }, 10000, false));
                if (closed || token != currentToken) return;
                if (response.Status != 200)
                {
                    string error = Json.S(response.Body, "error");
                    MessageBox.Show(this, error == "" ? "Impossible d'envoyer la notification de test." : error, "Vectora ERP");
                }
            }
            catch
            {
                if (!closed) MessageBox.Show(this, "Impossible d'envoyer la notification de test. Vérifiez votre connexion.", "Vectora ERP");
            }
        }

        [DllImport("user32.dll")]
        static extern int GetWindowLong(IntPtr hWnd, int index);
        [DllImport("user32.dll")]
        static extern int SetWindowLong(IntPtr hWnd, int index, int value);

        void CloseNotificationWindow()
        {
            if (notificationTimer != null)
            {
                notificationTimer.Stop();
                notificationTimer = null;
            }
            Window window = notificationWindow;
            notificationWindow = null;
            notificationStack = null;
            if (window != null)
            {
                try { window.Close(); } catch { }
            }
        }

        void EnsureNotificationWindow()
        {
            if (notificationWindow != null) return;
            var window = new Window {
                Title = "Notifications Vectora ERP",
                Width = 370,
                SizeToContent = SizeToContent.Height,
                WindowStyle = WindowStyle.None,
                ResizeMode = ResizeMode.NoResize,
                AllowsTransparency = true,
                Background = Brushes.Transparent,
                ShowInTaskbar = false,
                ShowActivated = false,
                Topmost = true,
                FontFamily = new FontFamily("Segoe UI")
            };
            notificationStack = new StackPanel { Margin = new Thickness(6) };
            window.Content = notificationStack;
            window.SourceInitialized += delegate
            {
                IntPtr handle = new WindowInteropHelper(window).Handle;
                // Do not take focus from the application the user is working in.
                SetWindowLong(handle, -20, GetWindowLong(handle, -20) | 0x08000000 | 0x00000080);
            };
            window.SizeChanged += delegate
            {
                Rect area = SystemParameters.WorkArea;
                window.Left = area.Right - window.ActualWidth - 12;
                window.Top = area.Bottom - window.ActualHeight - 12;
            };
            window.Closed += delegate
            {
                if (notificationWindow == window)
                {
                    notificationWindow = null;
                    notificationStack = null;
                }
            };
            notificationWindow = window;
            notificationTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(1) };
            notificationTimer.Tick += delegate
            {
                if (notificationStack == null) return;
                if (notificationWindow != null && notificationWindow.IsMouseOver) return;
                foreach (Border card in notificationStack.Children.Cast<Border>().ToArray())
                {
                    if ((DateTime)card.Tag <= DateTime.UtcNow) RemoveNotificationCard(card);
                }
            };
            notificationTimer.Start();
        }

        void RemoveNotificationCard(Border card)
        {
            if (notificationStack == null) return;
            notificationStack.Children.Remove(card);
            if (notificationStack.Children.Count == 0) CloseNotificationWindow();
        }

        void DisplayDesktopNotifications(List<Data> received, string token)
        {
            if (received.Count > 3)
            {
                var summary = new Data {
                    { "title", received.Count + " nouvelles notifications" },
                    { "message", String.Join("\n", received.Take(3).Select(n => Json.S(n, "title"))) },
                    { "url", "/dashboard" }
                };
                AddNotificationCard(summary, token);
            }
            else
            {
                foreach (Data notification in received) AddNotificationCard(notification, token);
            }
            try { System.Media.SystemSounds.Asterisk.Play(); } catch { }
        }

        void AddNotificationCard(Data notification, string token)
        {
            EnsureNotificationWindow();
            while (notificationStack.Children.Count >= 4) notificationStack.Children.RemoveAt(0);

            string title = Json.S(notification, "title");
            string message = Json.S(notification, "message");
            string url = Program.SafePath(Json.S(notification, "url"));
            if (url == "") url = "/dashboard";

            var card = new Border {
                Background = Brushes.White,
                BorderBrush = StyleUi.Brush("#C7D2FE"),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(14, 10, 10, 12),
                Margin = new Thickness(0, 0, 0, 8),
                Tag = DateTime.UtcNow.AddSeconds(10),
                Effect = new System.Windows.Media.Effects.DropShadowEffect {
                    BlurRadius = 8, ShadowDepth = 1, Opacity = 0.2
                }
            };
            var panel = new StackPanel();
            var top = new DockPanel();
            var dismiss = StyleUi.Button("×", delegate { RemoveNotificationCard(card); }, false);
            dismiss.Padding = new Thickness(6, 0, 6, 0);
            dismiss.BorderThickness = new Thickness(0);
            dismiss.ToolTip = "Fermer la notification";
            System.Windows.Automation.AutomationProperties.SetName(dismiss, "Fermer la notification");
            DockPanel.SetDock(dismiss, Dock.Right);
            top.Children.Add(dismiss);
            top.Children.Add(StyleUi.Text("VECTORA ERP", 10, "#4F46E5", true));
            panel.Children.Add(top);

            var contentPanel = new StackPanel();
            var heading = StyleUi.Text(title == "" ? "Vectora ERP" : title, 14, "#0F172A", true);
            heading.MaxHeight = 42;
            heading.TextTrimming = TextTrimming.CharacterEllipsis;
            contentPanel.Children.Add(heading);
            if (message != "")
            {
                var text = StyleUi.Text(message, 12, "#475569", false);
                text.Margin = new Thickness(0, 4, 0, 0);
                text.MaxHeight = 66;
                text.TextTrimming = TextTrimming.CharacterEllipsis;
                contentPanel.Children.Add(text);
            }
            var open = new Button {
                Content = contentPanel,
                Background = Brushes.Transparent,
                BorderThickness = new Thickness(0),
                Padding = new Thickness(0, 4, 4, 0),
                HorizontalContentAlignment = HorizontalAlignment.Stretch,
                Cursor = Cursors.Hand
            };
            System.Windows.Automation.AutomationProperties.SetName(open, "Ouvrir la notification : " + title);
            open.Click += delegate
            {
                RemoveNotificationCard(card);
                if (closed || token == "" || token != currentToken) return;
                ShowMain();
                Navigate(url);
            };
            panel.Children.Add(open);
            card.Child = panel;
            notificationStack.Children.Add(card);
            if (!notificationWindow.IsVisible)
            {
                Rect area = SystemParameters.WorkArea;
                notificationWindow.Left = area.Right - notificationWindow.Width - 12;
                notificationWindow.Top = area.Bottom - 160;
                notificationWindow.Show();
            }
        }

        void StopDesktopNotifications()
        {
            notificationGeneration++;
            AbortNotificationRequest();
            CloseNotificationWindow();
        }
    }
}
