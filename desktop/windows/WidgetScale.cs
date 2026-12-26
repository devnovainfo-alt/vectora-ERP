using System;
using System.Globalization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;

namespace VectoraAgenda
{
    partial class WidgetWindow
    {
        const int MinScale = 70;
        const int MaxScale = 130;
        int uiScale = 100;

        double ScaleFactor { get { return uiScale / 100.0; } }
        double CurrentCollapsedWidth { get { return Math.Ceiling(CollapsedWidth * ScaleFactor); } }
        double CurrentCollapsedHeight { get { return Math.Ceiling(CollapsedHeight * ScaleFactor); } }

        void InitializeScale()
        {
            double saved = Number("scale", 100);
            uiScale = saved >= MinScale && saved <= MaxScale ? (int)Math.Round(saved) : 100;
            ApplyScaleTransform();
            if (uiScale > 100) RebuildHeaderPin();

            EventManager.RegisterClassHandler(typeof(ContextMenu), ContextMenu.OpenedEvent,
                new RoutedEventHandler(delegate(object sender, RoutedEventArgs e)
                {
                    var menu = sender as ContextMenu;
                    if (menu != null && !closed) menu.LayoutTransform = new ScaleTransform(ScaleFactor, ScaleFactor);
                }));

            PreviewKeyDown += delegate(object sender, KeyEventArgs e)
            {
                if ((Keyboard.Modifiers & ModifierKeys.Control) == 0) return;
                var key = e.Key == System.Windows.Input.Key.System ? e.SystemKey : e.Key;
                if (key == System.Windows.Input.Key.OemPlus || key == System.Windows.Input.Key.Add)
                {
                    SetScale(uiScale + 5);
                    e.Handled = true;
                }
                else if (key == System.Windows.Input.Key.OemMinus || key == System.Windows.Input.Key.Subtract)
                {
                    SetScale(uiScale - 5);
                    e.Handled = true;
                }
                else if (key == System.Windows.Input.Key.D0 || key == System.Windows.Input.Key.NumPad0)
                {
                    SetScale(100);
                    e.Handled = true;
                }
            };
            PreviewMouseWheel += delegate(object sender, MouseWheelEventArgs e)
            {
                if ((Keyboard.Modifiers & ModifierKeys.Control) == 0) return;
                if (e.Delta != 0) SetScale(uiScale + (e.Delta > 0 ? 5 : -5));
                e.Handled = true;
            };
        }

        static Viewbox FitTitle(TextBlock text)
        {
            return new Viewbox {
                Child = text,
                Stretch = Stretch.Uniform,
                StretchDirection = StretchDirection.DownOnly,
                HorizontalAlignment = HorizontalAlignment.Left,
                Margin = new Thickness(0, 0, 6, 0)
            };
        }

        void ApplyScaleTransform()
        {
            if (uiScale == 100) root.LayoutTransform = Transform.Identity;
            else root.LayoutTransform = new ScaleTransform(ScaleFactor, ScaleFactor);
        }

        void SetScale(int value)
        {
            if (closed) return;
            value = Math.Max(MinScale, Math.Min(MaxScale, value));
            if (value == uiScale) return;
            int oldScale = uiScale;
            uiScale = value;
            bool headerFitChanged = (oldScale > 100) != (uiScale > 100);
            ApplyScaleTransform();
            if (headerFitChanged) RebuildHeaderPin();

            if (collapsed)
            {
                Rect area = CurrentWorkArea();
                bool anchorRight = Left + Width / 2 > area.Left + area.Width / 2;
                double right = Left + Width;
                double width = Math.Min(expandedWidth, CurrentCollapsedWidth);
                double height = CurrentCollapsedHeight;
                MinWidth = Math.Min(ExpandedMinWidth, width);
                MinHeight = Math.Min(MinHeight, height);
                MaxHeight = Double.PositiveInfinity;
                Width = width;
                Height = height;
                MinHeight = height;
                MaxHeight = height;
                if (anchorRight) Left = right - width;
                Left = Clamp(Left, area.Left, area.Right - Width);
                Top = Clamp(Top, area.Top, area.Bottom - Height);
                collapsedShift = anchorRight ? expandedWidth - width : 0;
            }

            UpdateLayout();
            if (IsLoaded && !collapsed && token != "" && detailId == "" && !showingTasks) Render();
            SaveSettings();
        }

        void AddScaleMenu(ContextMenu menu)
        {
            var scale = new MenuItem {
                Header = "Mise à l'échelle (" + uiScale.ToString(CultureInfo.InvariantCulture) + " %)"
            };
            foreach (int preset in new[] { 70, 80, 90, 100, 110, 120, 130 })
            {
                int value = preset;
                var item = new MenuItem {
                    Header = value.ToString(CultureInfo.InvariantCulture) + " %" + (value == 100 ? " (par défaut)" : ""),
                    IsCheckable = true,
                    IsChecked = uiScale == value
                };
                item.Click += delegate { SetScale(value); };
                scale.Items.Add(item);
            }
            scale.Items.Add(new Separator());
            var custom = new MenuItem { Header = "Personnaliser l'échelle…" };
            custom.Click += delegate { ShowScaleDialog(); };
            scale.Items.Add(custom);
            menu.Items.Add(scale);
        }

        void ShowScaleDialog()
        {
            if (closed) return;
            if (!IsVisible) ShowWidget();
            var dialog = new Window {
                Title = "Mise à l'échelle du widget",
                Owner = this,
                Width = 380,
                SizeToContent = SizeToContent.Height,
                ResizeMode = ResizeMode.NoResize,
                WindowStartupLocation = WindowStartupLocation.CenterScreen,
                ShowInTaskbar = false,
                Topmost = Topmost,
                Background = UI.Brush("#F3F6FC"),
                FontFamily = FontFamily
            };
            var panel = new StackPanel { Margin = new Thickness(20) };
            var title = UI.Text("Mise à l'échelle du widget", 18, Ink, true);
            title.Margin = new Thickness(0, 0, 0, 8);
            panel.Children.Add(title);
            var description = UI.Text("Ajustez la taille des textes et des boutons sans modifier la taille de la fenêtre.", 13, Muted, false);
            description.Margin = new Thickness(0, 0, 0, 16);
            panel.Children.Add(description);

            var valueText = UI.Text("", 24, Blue, true);
            valueText.HorizontalAlignment = HorizontalAlignment.Center;
            valueText.Margin = new Thickness(0, 0, 0, 12);
            panel.Children.Add(valueText);

            var row = new Grid { Margin = new Thickness(0, 0, 0, 16) };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            row.ColumnDefinitions.Add(new ColumnDefinition());
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            var slider = new Slider {
                Minimum = MinScale,
                Maximum = MaxScale,
                Value = uiScale,
                TickFrequency = 5,
                IsSnapToTickEnabled = true,
                SmallChange = 5,
                LargeChange = 10,
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(12, 0, 12, 0)
            };
            UI.Name(slider, "Échelle du widget");
            var minus = UI.Button("−", "Réduire l'échelle", delegate { slider.Value = Math.Max(MinScale, uiScale - 5); }, "#E2E8F0", Ink);
            var plus = UI.Button("+", "Augmenter l'échelle", delegate { slider.Value = Math.Min(MaxScale, uiScale + 5); }, "#E2E8F0", Ink);
            minus.Width = 36;
            plus.Width = 36;
            minus.FontSize = 18;
            plus.FontSize = 18;
            Grid.SetColumn(slider, 1);
            Grid.SetColumn(plus, 2);
            row.Children.Add(minus);
            row.Children.Add(slider);
            row.Children.Add(plus);
            panel.Children.Add(row);

            var presets = new UniformGrid { Columns = 7, Margin = new Thickness(0, 0, 0, 12) };
            var presetButtons = new System.Collections.Generic.List<Button>();
            foreach (int preset in new[] { 70, 80, 90, 100, 110, 120, 130 })
            {
                int value = preset;
                string label = value.ToString(CultureInfo.InvariantCulture) + " %";
                var button = UI.Button(label, label, delegate { slider.Value = value; }, "#E2E8F0", Ink);
                button.Tag = value;
                button.Padding = new Thickness(0, 5, 0, 5);
                button.FontSize = 11;
                button.Margin = new Thickness(2);
                presetButtons.Add(button);
                presets.Children.Add(button);
            }
            panel.Children.Add(presets);

            var note = UI.Text("Le changement est immédiat et enregistré automatiquement. Vous pouvez aussi utiliser Ctrl + molette de la souris sur le widget.", 12, Muted, false);
            note.Margin = new Thickness(0, 0, 0, 16);
            panel.Children.Add(note);

            var buttons = new DockPanel { LastChildFill = false };
            var reset = UI.Button("Réinitialiser à 100 %", "Réinitialiser à 100 %", delegate { slider.Value = 100; }, "#E2E8F0", Ink);
            DockPanel.SetDock(reset, Dock.Left);
            var close = UI.Button("Fermer", "Fermer les paramètres d'échelle", delegate { dialog.Close(); }, Blue, "#FFFFFF");
            close.IsDefault = true;
            close.IsCancel = true;
            DockPanel.SetDock(close, Dock.Right);
            buttons.Children.Add(reset);
            buttons.Children.Add(close);
            panel.Children.Add(buttons);

            Action refresh = delegate
            {
                valueText.Text = uiScale.ToString(CultureInfo.InvariantCulture) + " %";
                minus.IsEnabled = uiScale > MinScale;
                plus.IsEnabled = uiScale < MaxScale;
                reset.IsEnabled = uiScale != 100;
                foreach (Button button in presetButtons)
                {
                    bool active = (int)button.Tag == uiScale;
                    button.Background = UI.Brush(active ? Blue : "#E2E8F0");
                    button.Foreground = UI.Brush(active ? "#FFFFFF" : Ink);
                }
            };
            slider.ValueChanged += delegate
            {
                SetScale((int)Math.Round(slider.Value));
                refresh();
            };
            refresh();
            dialog.Content = panel;
            dialog.ShowDialog();
        }
    }

    // Fits a horizontal row into a narrow widget when its content is enlarged.
    class FitToWidth : Decorator
    {
        readonly FrameworkElement content;
        public FitToWidth(FrameworkElement content)
        {
            this.content = content;
            Child = content;
        }

        protected override Size MeasureOverride(Size available)
        {
            double next = 1;
            if (!Double.IsInfinity(available.Width) && available.Width > 0)
            {
                content.LayoutTransform = Transform.Identity;
                content.Measure(new Size(Double.PositiveInfinity, Double.PositiveInfinity));
                double natural = content.DesiredSize.Width;
                if (natural > available.Width) next = available.Width / natural;
            }
            if (next < 1) content.LayoutTransform = new ScaleTransform(next, next);
            else content.LayoutTransform = Transform.Identity;
            content.Measure(available);
            return new Size(
                Double.IsInfinity(available.Width) ? content.DesiredSize.Width : available.Width,
                content.DesiredSize.Height);
        }

        protected override Size ArrangeOverride(Size finalSize)
        {
            content.Arrange(new Rect(finalSize));
            return finalSize;
        }
    }
}