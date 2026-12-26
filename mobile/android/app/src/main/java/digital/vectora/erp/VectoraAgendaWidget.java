package digital.vectora.erp;

import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;
import java.text.ParseException;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

public class VectoraAgendaWidget extends AppWidgetProvider {
    static final String ACTION = "digital.vectora.erp.WIDGET_ACTION";
    static final String OPEN = "digital.vectora.erp.OPEN_WIDGET";
    static final int PERIODIC_JOB = 73001;
    private static final int INDIGO = 0xFF4F46E5;
    private static final int INK = 0xFF0F172A;

    static int[] ids(Context context) {
        return AppWidgetManager.getInstance(context).getAppWidgetIds(new ComponentName(context, VectoraAgendaWidget.class));
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        schedule(context);
        renderAll(context);
        refreshAsync(context);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        renderAll(context);
    }

    @Override
    public void onEnabled(Context context) {
        schedule(context);
    }

    @Override
    public void onDisabled(Context context) {
        JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler != null) scheduler.cancel(PERIODIC_JOB);
    }

    static void schedule(Context context) {
        if (ids(context).length == 0) return;
        JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler == null || scheduler.getPendingJob(PERIODIC_JOB) != null) return;
        scheduler.schedule(new JobInfo.Builder(PERIODIC_JOB, new ComponentName(context, VectoraWidgetJob.class))
            .setPeriodic(30 * 60 * 1000L)
            .build());
    }

    private void refreshAsync(Context context) {
        PendingResult result = goAsync();
        Context app = context.getApplicationContext();
        VectoraWidgetData.EXECUTOR.execute(() -> {
            try {
                if (ids(app).length > 0) VectoraWidgetData.sync(app);
            } finally {
                result.finish();
            }
        });
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (ACTION.equals(action)) {
            Context app = context.getApplicationContext();
            String command = intent.getStringExtra("command");
            String value = intent.getStringExtra("value");
            if (command == null) return;
            if (value == null) value = "";
            boolean network = false;
            switch (command) {
                case "tab":
                    VectoraWidgetData.prefs(app).edit().putString("tab", "tasks".equals(value) ? "tasks" : "calendar").apply();
                    break;
                case "taskFilter":
                    VectoraWidgetData.prefs(app).edit().putString("taskFilter", value).apply();
                    break;
                case "scope": {
                    String key = "tasks".equals(VectoraWidgetData.prefs(app).getString("tab", "calendar")) ? "taskScope" : "scope";
                    String next = "all".equals(VectoraWidgetData.scope(app, key)) ? "mine" : "all";
                    VectoraWidgetData.setScopes(app, key.equals("scope") ? next : null, key.equals("taskScope") ? next : null);
                    network = true;
                    break;
                }
                case "month": {
                    try {
                        Calendar calendar = VectoraWidgetData.calendar(VectoraWidgetData.month(app) + "-01");
                        calendar.add(Calendar.MONTH, Integer.parseInt(value));
                        if (calendar.get(Calendar.YEAR) < 2000 || calendar.get(Calendar.YEAR) > 2100) return;
                        String month = VectoraWidgetData.day(calendar).substring(0, 7);
                        String today = VectoraWidgetData.today();
                        VectoraWidgetData.select(app, month, month.equals(today.substring(0, 7)) ? today : month + "-01");
                        network = true;
                    } catch (RuntimeException error) {
                        return;
                    }
                    break;
                }
                case "day":
                    if (value.matches("\\d{4}-\\d{2}-\\d{2}")) {
                        int year = Integer.parseInt(value.substring(0, 4));
                        if (year >= 2000 && year <= 2100) {
                            network = !value.substring(0, 7).equals(VectoraWidgetData.month(app));
                            VectoraWidgetData.select(app, value.substring(0, 7), value);
                        }
                    }
                    break;
                case "today":
                    network = !VectoraWidgetData.month(app).equals(VectoraWidgetData.today().substring(0, 7));
                    VectoraWidgetData.select(app, VectoraWidgetData.today().substring(0, 7), VectoraWidgetData.today());
                    break;
                case "refresh":
                    network = true;
                    break;
                case "toggle": {
                    PendingResult result = goAsync();
                    String id = value;
                    boolean done = intent.getBooleanExtra("done", false);
                    String user = intent.getStringExtra("user");
                    VectoraWidgetData.EXECUTOR.execute(() -> {
                        try {
                            VectoraWidgetData.toggleTask(app, id, done, user == null ? "" : user);
                        } finally {
                            result.finish();
                        }
                    });
                    return;
                }
                default:
                    return;
            }
            renderAll(app);
            if (network) refreshAsync(app);
            return;
        }
        if (Intent.ACTION_DATE_CHANGED.equals(action) || Intent.ACTION_TIME_CHANGED.equals(action)
            || Intent.ACTION_TIMEZONE_CHANGED.equals(action)) {
            renderAll(context);
            refreshAsync(context);
            return;
        }
        super.onReceive(context, intent);
    }

    private static int flags() {
        return PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    }

    static PendingIntent action(Context context, String command, String value) {
        Intent intent = new Intent(context, VectoraAgendaWidget.class);
        intent.setAction(ACTION);
        intent.setData(new Uri.Builder().scheme("vectora-widget").authority(command).appendPath(value).build());
        intent.putExtra("command", command);
        intent.putExtra("value", value);
        return PendingIntent.getBroadcast(context, 0, intent, flags());
    }

    static PendingIntent open(Context context, String tab) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(OPEN);
        intent.setData(Uri.parse("vectora-widget://open/" + tab));
        intent.putExtra("tab", tab);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, 0, intent, flags());
    }

    static List<JSONObject> list(JSONArray array) {
        List<JSONObject> result = new ArrayList<>();
        if (array != null) {
            for (int i = 0; i < array.length(); i++) {
                JSONObject item = array.optJSONObject(i);
                if (item != null) result.add(item);
            }
        }
        return result;
    }

    static boolean overdueTask(JSONObject item, String today) {
        return !item.optBoolean("done") && !item.optBoolean("noDueDate")
            && item.optString("date").compareTo(today) < 0;
    }

    static List<JSONObject> visibleItems(Context context, JSONObject saved) {
        List<JSONObject> result = new ArrayList<>();
        if (saved == null) return result;
        JSONObject data = saved.optJSONObject("data");
        if (data == null) return result;
        if ("tasks".equals(VectoraWidgetData.prefs(context).getString("tab", "calendar"))) {
            JSONObject tasks = data.optJSONObject("tasks");
            String today = VectoraWidgetData.today();
            String filter = VectoraWidgetData.prefs(context).getString("taskFilter", "today");
            for (JSONObject item : list(tasks == null ? null : tasks.optJSONArray("items"))) {
                boolean todayItem = today.equals(item.optString("date"));
                if (("overdue".equals(filter) && overdueTask(item, today))
                    || ("done".equals(filter) && todayItem && item.optBoolean("done"))
                    || ("today".equals(filter) && todayItem && !item.optBoolean("done"))) {
                    result.add(item);
                }
            }
        } else {
            JSONObject calendar = data.optJSONObject("calendar");
            String selected = VectoraWidgetData.selected(context);
            for (JSONObject item : list(calendar == null ? null : calendar.optJSONArray("items"))) {
                if (selected.equals(item.optString("date"))) result.add(item);
            }
        }
        return result;
    }

    static String capital(String value) {
        return value.isEmpty() ? value : value.substring(0, 1).toUpperCase(java.util.Locale.FRENCH) + value.substring(1);
    }

    private static RemoteViews cell(Context context, String text, boolean selected) {
        RemoteViews cell = new RemoteViews(context.getPackageName(), R.layout.vectora_widget_cell);
        cell.setTextViewText(R.id.vw_cell, text);
        cell.setTextColor(R.id.vw_cell, selected ? 0xFFFFFFFF : INK);
        cell.setInt(R.id.vw_cell, "setBackgroundResource", selected ? R.drawable.vectora_widget_selected : 0);
        return cell;
    }

    private static void tab(RemoteViews views, int id, boolean selected) {
        views.setInt(id, "setBackgroundResource", selected ? R.drawable.vectora_widget_selected : R.drawable.vectora_widget_normal);
        views.setTextColor(id, selected ? 0xFFFFFFFF : INK);
    }

    static void renderAll(Context context) {
        int[] ids = ids(context);
        if (ids.length == 0) return;
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        synchronized (VectoraWidgetData.LOCK) {
            JSONObject saved = VectoraWidgetData.load(context);
            for (int id : ids) {
                manager.updateAppWidget(id, render(context, manager, id, saved));
            }
            manager.notifyAppWidgetViewDataChanged(ids, R.id.vw_list);
        }
    }

    @SuppressWarnings("deprecation")
    private static RemoteViews render(Context context, AppWidgetManager manager, int id, JSONObject saved) {
        String pkg = context.getPackageName();
        RemoteViews views = new RemoteViews(pkg, R.layout.vectora_widget);
        boolean tasksTab = "tasks".equals(VectoraWidgetData.prefs(context).getString("tab", "calendar"));
        String tabName = tasksTab ? "tasks" : "calendar";
        String token = VectoraWidgetData.token(context);
        boolean signedIn = !token.isEmpty() && !VectoraWidgetData.expired(token);
        JSONObject data = saved == null ? null : saved.optJSONObject("data");
        boolean offline = saved != null && saved.optBoolean("offline");
        String today = VectoraWidgetData.today();

        views.setOnClickPendingIntent(R.id.vw_title, open(context, tabName));
        views.setOnClickPendingIntent(R.id.vw_refresh, action(context, "refresh", ""));
        views.setOnClickPendingIntent(R.id.vw_calendar_tab, action(context, "tab", "calendar"));
        views.setOnClickPendingIntent(R.id.vw_tasks_tab, action(context, "tab", "tasks"));
        views.setOnClickPendingIntent(R.id.vw_scope, action(context, "scope", ""));
        views.setOnClickPendingIntent(R.id.vw_empty, open(context, tabName));
        views.setOnClickPendingIntent(R.id.vw_footer, open(context, tabName));
        tab(views, R.id.vw_calendar_tab, !tasksTab);
        tab(views, R.id.vw_tasks_tab, tasksTab);

        String scope = VectoraWidgetData.scope(context, tasksTab ? "taskScope" : "scope");
        views.setTextViewText(R.id.vw_scope, "all".equals(scope) ? "Équipe" : "Moi");
        views.setContentDescription(R.id.vw_scope, "all".equals(scope)
            ? "Équipe. Afficher mes éléments" : "Mes éléments. Afficher les éléments autorisés de l'équipe");

        views.removeAllViews(R.id.vw_calendar);
        views.removeAllViews(R.id.vw_task_filters);
        views.setViewVisibility(R.id.vw_calendar, signedIn && !tasksTab ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.vw_task_filters, signedIn && tasksTab ? View.VISIBLE : View.GONE);

        String message = "";
        String empty = offline ? "Données indisponibles. Touchez Actualiser pour réessayer." : "Synchronisation avec Vectora ERP…";

        if (!signedIn) {
            empty = "Ouvrez Vectora ERP et connectez-vous pour afficher votre agenda.";
        } else if (!tasksTab) {
            String month = VectoraWidgetData.month(context);
            String selected = VectoraWidgetData.selected(context);
            Calendar first = VectoraWidgetData.calendar(month + "-01");
            RemoteViews navigation = new RemoteViews(pkg, R.layout.vectora_widget_month);
            navigation.setTextViewText(R.id.vw_month, capital(VectoraWidgetData.format("MMMM yyyy").format(first.getTime())));
            navigation.setOnClickPendingIntent(R.id.vw_previous, action(context, "month", "-1"));
            navigation.setOnClickPendingIntent(R.id.vw_next, action(context, "month", "1"));
            navigation.setOnClickPendingIntent(R.id.vw_today, action(context, "today", ""));
            views.addView(R.id.vw_calendar, navigation);

            JSONObject calendarData = data == null ? null : data.optJSONObject("calendar");
            List<JSONObject> items = list(calendarData == null ? null : calendarData.optJSONArray("items"));

            Bundle options = manager.getAppWidgetOptions(id);
            int height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 400);
            // On a short widget, show only the week containing the selected day.
            boolean compact = height > 0 && height < 300;
            int offset = (first.get(Calendar.DAY_OF_WEEK) + 5) % 7;
            int weeks = (int) Math.ceil((offset + first.getActualMaximum(Calendar.DAY_OF_MONTH)) / 7.0);
            Calendar start = (Calendar) first.clone();
            start.add(Calendar.DAY_OF_MONTH, -offset);
            if (compact) {
                start = VectoraWidgetData.calendar(selected);
                start.add(Calendar.DAY_OF_MONTH, -((start.get(Calendar.DAY_OF_WEEK) + 5) % 7));
                weeks = 1;
            }

            RemoteViews weekdays = new RemoteViews(pkg, R.layout.vectora_widget_row);
            for (String name : new String[] {"L", "M", "M", "J", "V", "S", "D"}) {
                RemoteViews label = cell(context, name, false);
                label.setTextColor(R.id.vw_cell, 0xFF64748B);
                weekdays.addView(R.id.vw_row, label);
            }
            views.addView(R.id.vw_calendar, weekdays);

            for (int week = 0; week < weeks; week++) {
                RemoteViews row = new RemoteViews(pkg, R.layout.vectora_widget_row);
                for (int weekday = 0; weekday < 7; weekday++) {
                    Calendar day = (Calendar) start.clone();
                    day.add(Calendar.DAY_OF_MONTH, week * 7 + weekday);
                    String key = VectoraWidgetData.day(day);
                    int count = 0;
                    for (JSONObject item : items) if (key.equals(item.optString("date"))) count++;
                    String label = String.valueOf(day.get(Calendar.DAY_OF_MONTH));
                    if (count > 0) label += " •";
                    boolean active = key.equals(selected);
                    RemoteViews cell = cell(context, label, active);
                    if (!active) {
                        if (!key.startsWith(month)) cell.setTextColor(R.id.vw_cell, 0xFF94A3B8);
                        else if (key.equals(today) || count > 0) cell.setTextColor(R.id.vw_cell, INDIGO);
                    }
                    cell.setContentDescription(R.id.vw_cell,
                        capital(VectoraWidgetData.format("EEEE d MMMM").format(day.getTime())) + ", " + count + " élément(s)");
                    cell.setOnClickPendingIntent(R.id.vw_cell, action(context, "day", key));
                    row.addView(R.id.vw_row, cell);
                }
                views.addView(R.id.vw_calendar, row);
            }
            message = capital(VectoraWidgetData.format("EEEE d MMMM").format(VectoraWidgetData.calendar(selected).getTime()));
            if (calendarData != null) empty = "Aucun élément pour cette journée";
        } else {
            JSONObject tasks = data == null ? null : data.optJSONObject("tasks");
            int remaining = 0, overdue = 0, done = 0;
            for (JSONObject item : list(tasks == null ? null : tasks.optJSONArray("items"))) {
                if (overdueTask(item, today)) overdue++;
                if (today.equals(item.optString("date"))) {
                    if (item.optBoolean("done")) done++;
                    else remaining++;
                }
            }
            String filter = VectoraWidgetData.prefs(context).getString("taskFilter", "today");
            String[][] filters = {
                {"today", "À faire (" + remaining + ")"},
                {"overdue", "En retard (" + overdue + ")"},
                {"done", "Terminées (" + done + ")"}
            };
            for (String[] entry : filters) {
                boolean activeFilter = entry[0].equals(filter);
                RemoteViews filterView = new RemoteViews(pkg, R.layout.vectora_widget_filter);
                filterView.setTextViewText(R.id.vw_cell, entry[1]);
                filterView.setTextColor(R.id.vw_cell, activeFilter ? 0xFFFFFFFF : INK);
                filterView.setInt(R.id.vw_cell, "setBackgroundResource",
                    activeFilter ? R.drawable.vectora_widget_selected : 0);
                filterView.setOnClickPendingIntent(R.id.vw_cell, action(context, "taskFilter", entry[0]));
                views.addView(R.id.vw_task_filters, filterView);
            }
            message = capital(VectoraWidgetData.format("EEEE d MMMM").format(VectoraWidgetData.calendar(today).getTime()));
            if (tasks != null) {
                if (!tasks.optBoolean("allowed")) empty = "Votre compte n'a pas accès aux tâches.";
                else if ("overdue".equals(filter)) empty = "Aucune tâche en retard";
                else if ("done".equals(filter)) empty = "Aucune tâche terminée aujourd'hui";
                else empty = done > 0 ? "Toutes les tâches du jour sont terminées" : "Aucune tâche pour aujourd'hui";
                if (!today.equals(tasks.optString("today"))) message += " · Données d'un jour précédent";
            }
        }

        if (saved != null && !saved.optString("message").isEmpty()) {
            message += (message.isEmpty() ? "" : "\n") + saved.optString("message");
        }
        views.setTextViewText(R.id.vw_message, message);
        views.setViewVisibility(R.id.vw_message, message.isEmpty() ? View.GONE : View.VISIBLE);
        views.setTextViewText(R.id.vw_empty, empty);

        Intent service = new Intent(context, VectoraWidgetListService.class);
        service.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        service.setData(Uri.parse("vectora-widget://list/" + id));
        views.setRemoteAdapter(R.id.vw_list, service);
        views.setEmptyView(R.id.vw_list, R.id.vw_empty);

        Intent template = new Intent(context, VectoraWidgetClickActivity.class);
        int mutable = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
        views.setPendingIntentTemplate(R.id.vw_list,
            PendingIntent.getActivity(context, 0, template, PendingIntent.FLAG_UPDATE_CURRENT | mutable));

        String footer = "";
        if (data != null) {
            String synced = "";
            try {
                java.text.SimpleDateFormat parser = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", java.util.Locale.US);
                parser.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
                Date date = parser.parse(data.optString("syncedAt"));
                if (date != null) {
                    Date local = new Date(date.getTime() + 3600000L);
                    String day = VectoraWidgetData.format("yyyy-MM-dd").format(local);
                    synced = VectoraWidgetData.format(day.equals(today) ? "HH:mm" : "dd/MM HH:mm").format(local);
                }
            } catch (ParseException ignored) {}
            footer = offline ? "Hors connexion · " + synced : "Synchronisé à " + synced;
        } else if (offline) {
            footer = "Hors connexion";
        }
        views.setTextViewText(R.id.vw_footer, footer);
        views.setTextColor(R.id.vw_footer, offline ? 0xFFB45309 : 0xFF64748B);
        return views;
    }
}
