using System;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;

namespace VectoraAgenda
{
    partial class WidgetWindow
    {
        const double ExpandedMinWidth = 320;
        const double ExpandedMinHeight = 360;
        const double CollapsedWidth = 250;
        const double CollapsedHeight = 46;

        bool collapsed;
        double expandedWidth;
        double expandedHeight;
        double collapsedShift;
        Grid footerWrapper;
        Grid resizeLayer;
        DispatcherTimer layoutSaveTimer;

        [StructLayout(LayoutKind.Sequential)]
        struct CursorPoint { public int X; public int Y; }

        [DllImport("user32.dll")]
        static extern bool GetCursorPos(out CursorPoint point);

        static double Clamp(double value, double min, double max)
        {
            return Math.Max(min, Math.Min(value, Math.Max(min, max)));
        }

        Matrix DeviceToDip()
        {
            var source = PresentationSource.FromVisual(this);
            if (source != null && source.CompositionTarget != null)
                return source.CompositionTarget.TransformFromDevice;
            return Matrix.Identity;
        }

        Rect CurrentWorkArea()
        {
            IntPtr handle = new WindowInteropHelper(this).Handle;
            if (handle == IntPtr.Zero) return SystemParameters.WorkArea;
            var screen = System.Windows.Forms.Screen.FromHandle(handle);
            var r = screen.WorkingArea;
            Matrix m = DeviceToDip();
            return new Rect(m.Transform(new Point(r.Left, r.Top)), m.Transform(new Point(r.Right, r.Bottom)));
        }

        ScrollViewer AdaptiveScroll(Grid grid)
        {
            var viewer = new ScrollViewer {
                VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
                HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled,
                ClipToBounds = true,
                Focusable = false
            };
            var content = new AdaptiveContent(grid) { Viewer = viewer };
            viewer.Content = content;
            viewer.SizeChanged += delegate { content.InvalidateMeasure(); };
            viewer.PreviewMouseWheel += delegate(object sender, MouseWheelEventArgs e)
            {
                if (viewer.ScrollableHeight <= 0) return;
                var inner = FindInnerScroll(e.OriginalSource as DependencyObject, viewer);
                if (inner != null && inner.ScrollableHeight > 0)
                {
                    if (e.Delta < 0 && inner.VerticalOffset < inner.ScrollableHeight) return;
                    if (e.Delta > 0 && inner.VerticalOffset > 0) return;
                }
                viewer.ScrollToVerticalOffset(viewer.VerticalOffset - e.Delta / 3.0);
                e.Handled = true;
            };
            return viewer;
        }

        static ScrollViewer FindInnerScroll(DependencyObject element, ScrollViewer outer)
        {
            while (element != null && element != outer)
            {
                var scroll = element as ScrollViewer;
                if (scroll != null) return scroll;
                if (element is Visual || element is System.Windows.Media.Media3D.Visual3D)
                    element = VisualTreeHelper.GetParent(element);
                else
                    element = LogicalTreeHelper.GetParent(element);
            }
            return null;
        }

        void InitializeLayout()
        {
            resizeLayer = new Grid();
            AddResizeThumb(-1, 0, HorizontalAlignment.Left, VerticalAlignment.Stretch, Cursors.SizeWE, false);
            AddResizeThumb(1, 0, HorizontalAlignment.Right, VerticalAlignment.Stretch, Cursors.SizeWE, false);
            AddResizeThumb(0, -1, HorizontalAlignment.Stretch, VerticalAlignment.Top, Cursors.SizeNS, false);
            AddResizeThumb(0, 1, HorizontalAlignment.Stretch, VerticalAlignment.Bottom, Cursors.SizeNS, false);
            AddResizeThumb(-1, -1, HorizontalAlignment.Left, VerticalAlignment.Top, Cursors.SizeNWSE, false);
            AddResizeThumb(1, -1, HorizontalAlignment.Right, VerticalAlignment.Top, Cursors.SizeNESW, false);
            AddResizeThumb(-1, 1, HorizontalAlignment.Left, VerticalAlignment.Bottom, Cursors.SizeNESW, false);
            AddResizeThumb(1, 1, HorizontalAlignment.Right, VerticalAlignment.Bottom, Cursors.SizeNWSE, true);

            layoutSaveTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(600) };
            layoutSaveTimer.Tick += delegate
            {
                layoutSaveTimer.Stop();
                if (!closed) SaveSettings();
            };
            SizeChanged += delegate
            {
                if (!IsLoaded || closed) return;
                layoutSaveTimer.Stop();
                layoutSaveTimer.Start();
            };
            Closed += delegate { layoutSaveTimer.Stop(); };

            if (J.B(settings, "collapsed")) SetCollapsed(true, false);
        }

        void AddResizeThumb(int horizontal, int vertical, HorizontalAlignment h, VerticalAlignment v, Cursor cursor, bool visible)
        {
            var thumb = new Thumb {
                HorizontalAlignment = h,
                VerticalAlignment = v,
                Cursor = cursor,
                Focusable = false
            };
            bool corner = horizontal != 0 && vertical != 0;
            if (corner)
            {
                thumb.Width = visible ? 18 : 12;
                thumb.Height = visible ? 18 : 12;
            }
            else if (horizontal != 0)
            {
                thumb.Width = 6;
                thumb.Margin = new Thickness(0, 14, 0, 14);
            }
            else
            {
                thumb.Height = 6;
                thumb.Margin = new Thickness(14, 0, 14, 0);
            }
            string path = visible
                ? "<Path Data='M 4,14 L 14,4 M 9,14 L 14,9' Stroke='#475569' StrokeThickness='1.5'/>"
                : "";
            thumb.Template = (ControlTemplate)System.Windows.Markup.XamlReader.Parse(
                "<ControlTemplate xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' TargetType='Thumb'>" +
                "<Border Background='Transparent'>" + path + "</Border></ControlTemplate>");
            if (visible)
            {
                thumb.ToolTip = "Faire glisser pour redimensionner le widget";
                UI.Name(thumb, "Redimensionner");
            }

            CursorPoint start = new CursorPoint();
            double startLeft = 0, startTop = 0, startWidth = 0, startHeight = 0;
            Rect area = Rect.Empty;
            thumb.DragStarted += delegate
            {
                GetCursorPos(out start);
                startLeft = Left;
                startTop = Top;
                startWidth = Width;
                startHeight = Height;
                area = CurrentWorkArea();
            };
            thumb.DragDelta += delegate(object sender, DragDeltaEventArgs e)
            {
                if (collapsed || area.IsEmpty) return;
                CursorPoint now;
                if (!GetCursorPos(out now)) return;
                Vector delta = DeviceToDip().Transform(new Vector(now.X - start.X, now.Y - start.Y));
                if (horizontal < 0)
                {
                    double right = startLeft + startWidth;
                    double max = Math.Max(MinWidth, right - area.Left);
                    double width = Clamp(startWidth - delta.X, MinWidth, max);
                    Left = right - width;
                    Width = width;
                }
                else if (horizontal > 0)
                {
                    Width = Clamp(startWidth + delta.X, MinWidth, Math.Max(MinWidth, area.Right - startLeft));
                }
                if (vertical < 0)
                {
                    double bottom = startTop + startHeight;
                    double max = Math.Max(MinHeight, bottom - area.Top);
                    double height = Clamp(startHeight - delta.Y, MinHeight, max);
                    Top = bottom - height;
                    Height = height;
                }
                else if (vertical > 0)
                {
                    Height = Clamp(startHeight + delta.Y, MinHeight, Math.Max(MinHeight, area.Bottom - startTop));
                }
            };
            thumb.DragCompleted += delegate { FinishResize(); };
            resizeLayer.Children.Add(thumb);
        }

        void FinishResize()
        {
            UpdateLayout();
            SaveSettings();
            if (!collapsed && token != "" && detailId == "") Render();
        }

        void ToggleCollapsed()
        {
            SetCollapsed(!collapsed, true);
        }

        void SetCollapsed(bool value, bool save)
        {
            if (closed || collapsed == value) return;
            if (value)
            {
                expandedWidth = Width;
                expandedHeight = Height;
                Rect area = CurrentWorkArea();
                double width = Math.Min(expandedWidth, CurrentCollapsedWidth);
                bool anchorRight = Left + expandedWidth / 2 > area.Left + area.Width / 2;
                collapsedShift = anchorRight ? expandedWidth - width : 0;
                collapsed = true;
                MinWidth = Math.Min(ExpandedMinWidth, width);
                MinHeight = CurrentCollapsedHeight;
                Width = width;
                Height = CurrentCollapsedHeight;
                MaxHeight = CurrentCollapsedHeight;
                Left += collapsedShift;
            }
            else
            {
                collapsed = false;
                MaxHeight = Double.PositiveInfinity;
                MinWidth = ExpandedMinWidth;
                MinHeight = ExpandedMinHeight;
                Width = expandedWidth;
                Height = expandedHeight;
                Left -= collapsedShift;
                collapsedShift = 0;
                KeepOnScreen();
            }

            contentGrid.Visibility = collapsed ? Visibility.Collapsed : Visibility.Visible;
            footerWrapper.Visibility = collapsed ? Visibility.Collapsed : Visibility.Visible;
            resizeLayer.Visibility = collapsed ? Visibility.Collapsed : Visibility.Visible;
            RebuildHeaderPin();
            UpdateNavigation();
            UpdateLayout();
            if (!collapsed && IsLoaded && token != "" && detailId == "" && !showingTasks) Render();
            if (save) SaveSettings();
        }

        void KeepOnScreen()
        {
            Rect area = CurrentWorkArea();
            if (!collapsed)
            {
                Width = Clamp(Width, MinWidth, area.Width);
                Height = Clamp(Height, MinHeight, area.Height);
            }
            Left = Clamp(Left, area.Left, area.Right - Width);
            Top = Clamp(Top, area.Top, area.Bottom - Height);
        }

        void ApplySize(double width, double height, bool save)
        {
            if (collapsed) SetCollapsed(false, false);
            Rect area = CurrentWorkArea();
            bool anchorRight = Left + Width / 2 > area.Left + area.Width / 2;
            double right = Left + Width;
            Width = Clamp(width, ExpandedMinWidth, area.Width);
            Height = Clamp(height, ExpandedMinHeight, area.Height);
            if (anchorRight) Left = right - Width;
            KeepOnScreen();
            UpdateLayout();
            if (save) FinishResize();
        }

        void AddSizeMenu(ContextMenu menu)
        {
            var sizes = new MenuItem { Header = "Taille du widget" };
            AddSizeItems(sizes);
            menu.Items.Add(sizes);
        }

        void AddSizeItems(ItemsControl sizes)
        {
            AddSizeOption(sizes, "Petit (360 × 420)", 360, 420);
            AddSizeOption(sizes, "Moyen (420 × 600)", 420, 600);
            AddSizeOption(sizes, "Grand (600 × 800)", 600, 800);
            sizes.Items.Add(new Separator());
            var custom = new MenuItem { Header = "Personnaliser la taille…" };
            custom.Click += delegate { ShowCustomSize(); };
            sizes.Items.Add(custom);
            AddSizeOption(sizes, "Rétablir la taille par défaut (420 × 760)", 420, 760);
        }

        void AddSizeOption(ItemsControl parent, string label, double width, double height)
        {
            Rect area = CurrentWorkArea();
            double w = Clamp(width, ExpandedMinWidth, area.Width);
            double h = Clamp(height, ExpandedMinHeight, area.Height);
            double currentWidth = collapsed ? expandedWidth : Width;
            double currentHeight = collapsed ? expandedHeight : Height;
            var item = new MenuItem {
                Header = label,
                IsCheckable = true,
                IsChecked = Math.Abs(currentWidth - w) < 2 && Math.Abs(currentHeight - h) < 2
            };
            item.Click += delegate { ApplySize(width, height, true); };
            parent.Items.Add(item);
        }

        void OpenHeaderMenu(FrameworkElement anchor)
        {
            var menu = new ContextMenu();
            Menu(menu, collapsed ? "Déplier le widget" : "Plier le widget", ToggleCollapsed, null);
            AddSizeMenu(menu);
            AddScaleMenu(menu);
            menu.Items.Add(new Separator());
            Menu(menu, "Masquer en arrière-plan", HideWidget, null);
            menu.PlacementTarget = anchor;
            menu.Placement = PlacementMode.MousePoint;
            menu.IsOpen = true;
        }

        void ShowCustomSize()
        {
            if (collapsed) SetCollapsed(false, true);
            Rect area = CurrentWorkArea();
            double oldWidth = Width, oldHeight = Height, oldLeft = Left, oldTop = Top;

            var dialog = new Window {
                Title = "Taille du widget",
                Owner = this,
                Width = 360,
                SizeToContent = SizeToContent.Height,
                ResizeMode = ResizeMode.NoResize,
                WindowStartupLocation = WindowStartupLocation.CenterScreen,
                ShowInTaskbar = false,
                Topmost = Topmost,
                Background = UI.Brush("#F3F6FC"),
                FontFamily = FontFamily
            };
            var panel = new StackPanel { Margin = new Thickness(20) };
            bool applying = false;
            Slider widthSlider = null, heightSlider = null;

            widthSlider = SizeSlider(panel, "Largeur", ExpandedMinWidth, Math.Max(ExpandedMinWidth, Math.Floor(area.Width)), Width);
            heightSlider = SizeSlider(panel, "Hauteur", ExpandedMinHeight, Math.Max(ExpandedMinHeight, Math.Floor(area.Height)), Height);
            RoutedPropertyChangedEventHandler<double> changed = delegate
            {
                if (applying) return;
                ApplySize(widthSlider.Value, heightSlider.Value, false);
            };
            widthSlider.ValueChanged += changed;
            heightSlider.ValueChanged += changed;

            var buttons = new StackPanel {
                Orientation = Orientation.Horizontal,
                HorizontalAlignment = HorizontalAlignment.Right,
                Margin = new Thickness(0, 8, 0, 0)
            };
            var cancel = UI.Button("Annuler", "Annuler", delegate { dialog.DialogResult = false; }, "#E2E8F0", "#334155");
            cancel.IsCancel = true;
            cancel.Margin = new Thickness(0, 0, 8, 0);
            var apply = UI.Button("Appliquer", "Appliquer", delegate { dialog.DialogResult = true; }, Blue, "#FFFFFF");
            apply.IsDefault = true;
            buttons.Children.Add(cancel);
            buttons.Children.Add(apply);
            panel.Children.Add(buttons);
            dialog.Content = panel;

            if (dialog.ShowDialog() == true)
            {
                FinishResize();
            }
            else if (!closed)
            {
                applying = true;
                Width = oldWidth;
                Height = oldHeight;
                Left = oldLeft;
                Top = oldTop;
                FinishResize();
            }
        }

        Slider SizeSlider(Panel panel, string label, double min, double max, double value)
        {
            var text = UI.Text("", 13, Ink, true);
            text.Margin = new Thickness(0, 0, 0, 6);
            var slider = new Slider {
                Minimum = min,
                Maximum = max,
                Value = Clamp(value, min, max),
                TickFrequency = 10,
                IsSnapToTickEnabled = true,
                SmallChange = 10,
                LargeChange = 50,
                Margin = new Thickness(0, 0, 0, 18)
            };
            UI.Name(slider, label);
            text.Text = label + " : " + Math.Round(slider.Value).ToString(CultureInfo.InvariantCulture);
            slider.ValueChanged += delegate
            {
                text.Text = label + " : " + Math.Round(slider.Value).ToString(CultureInfo.InvariantCulture);
            };
            panel.Children.Add(text);
            panel.Children.Add(slider);
            return slider;
        }
    }

    // Keeps the inner list scrollable at normal sizes and lets the whole content
    // scroll when the widget is too small to show all controls.
    class AdaptiveContent : Decorator
    {
        readonly Grid grid;
        public ScrollViewer Viewer;

        public AdaptiveContent(Grid grid)
        {
            this.grid = grid;
            Child = grid;
            ClipToBounds = true;
        }

        protected override Size MeasureOverride(Size constraint)
        {
            double viewport = Viewer == null ? constraint.Height : Viewer.ActualHeight;
            if (viewport <= 0 || Double.IsInfinity(viewport))
                viewport = Double.IsInfinity(constraint.Height) ? 600 : constraint.Height;

            double width = constraint.Width;
            double required = 0;
            if (grid.RowDefinitions.Count > 0)
            {
                bool fill = false;
                foreach (UIElement child in grid.Children)
                {
                    if (child.Visibility == Visibility.Collapsed) continue;
                    int row = Grid.GetRow(child);
                    if (row < grid.RowDefinitions.Count && grid.RowDefinitions[row].Height.IsStar)
                    {
                        fill = true;
                        continue;
                    }
                    double available = Double.IsInfinity(width) ? width :
                        Math.Max(0, width - grid.Margin.Left - grid.Margin.Right);
                    child.Measure(new Size(available, Double.PositiveInfinity));
                    required += child.DesiredSize.Height;
                }
                required = fill ? required + grid.Margin.Top + grid.Margin.Bottom + 130 : 0;
            }
            double target = Math.Max(viewport, required);
            grid.Measure(new Size(width, target));
            return new Size(Double.IsInfinity(width) ? grid.DesiredSize.Width : width, target);
        }

        protected override Size ArrangeOverride(Size arrangeSize)
        {
            grid.Arrange(new Rect(arrangeSize));
            return arrangeSize;
        }
    }
    class AdaptiveToolbar : Panel
    {
        protected override Size MeasureOverride(Size availableSize)
        {
            double width = 0, height = 0;
            foreach (UIElement child in InternalChildren)
            {
                child.Measure(new Size(Double.PositiveInfinity, Double.PositiveInfinity));
                width += child.DesiredSize.Width;
                height = Math.Max(height, child.DesiredSize.Height);
            }
            if (width > availableSize.Width)
            {
                height = 0;
                foreach (UIElement child in InternalChildren) height += child.DesiredSize.Height;
                width = availableSize.Width;
            }
            return new Size(width, height);
        }

        protected override Size ArrangeOverride(Size finalSize)
        {
            if (InternalChildren.Count < 2) return finalSize;
            UIElement first = InternalChildren[0], second = InternalChildren[1];
            if (first.DesiredSize.Width + second.DesiredSize.Width <= finalSize.Width)
            {
                first.Arrange(new Rect(0, 0, first.DesiredSize.Width, finalSize.Height));
                second.Arrange(new Rect(finalSize.Width - second.DesiredSize.Width, 0, second.DesiredSize.Width, finalSize.Height));
            }
            else
            {
                first.Arrange(new Rect(0, 0, finalSize.Width, first.DesiredSize.Height));
                second.Arrange(new Rect(0, first.DesiredSize.Height, Math.Min(finalSize.Width, second.DesiredSize.Width), second.DesiredSize.Height));
            }
            return finalSize;
        }
    }
}
