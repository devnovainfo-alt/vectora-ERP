package digital.vectora.erp;

import android.content.Context;
import android.content.Intent;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.StrikethroughSpan;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

public class VectoraWidgetListService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext());
    }

    private static class Factory implements RemoteViewsFactory {
        private final Context context;
        private List<JSONObject> items = new ArrayList<>();
        private boolean tasks;
        private boolean offline;
        private String user = "";
        private String session = "";

        Factory(Context context) {
            this.context = context;
        }

        @Override public void onCreate() {}

        @Override
        public void onDataSetChanged() {
            synchronized (VectoraWidgetData.LOCK) {
                JSONObject saved = VectoraWidgetData.load(context);
                items = VectoraAgendaWidget.visibleItems(context, saved);
                tasks = "tasks".equals(VectoraWidgetData.prefs(context).getString("tab", "calendar"));
                offline = saved != null && saved.optBoolean("offline");
                session = saved == null ? "" : saved.optString("session");
                JSONObject data = saved == null ? null : saved.optJSONObject("data");
                user = data == null ? "" : data.optJSONObject("user").optString("id");
            }
        }

        @Override public void onDestroy() { items.clear(); }
        @Override public int getCount() { return items.size(); }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position < 0 || position >= items.size()) return null;
            String token = VectoraWidgetData.token(context);
            if (token.isEmpty() || VectoraWidgetData.expired(token) || !session.equals(VectoraWidgetData.hash(token))) {
                return null;
            }
            JSONObject item = items.get(position);
            RemoteViews view = new RemoteViews(context.getPackageName(), R.layout.vectora_widget_item);
            boolean done = item.optBoolean("done");
            String title = item.optString("title");
            SpannableString text = new SpannableString(title);
            if (done) text.setSpan(new StrikethroughSpan(), 0, title.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            view.setTextViewText(R.id.vw_item_title, text);
            view.setTextColor(R.id.vw_item_title, done ? 0xFF64748B : 0xFF0F172A);

            String today = VectoraWidgetData.today();
            int color = 0xFF2563EB;
            String subtitle;
            if (tasks) {
                String priority = item.optString("priority");
                if ("URGENT".equals(priority)) color = 0xFFDC2626;
                else if ("HIGH".equals(priority)) color = 0xFFD97706;
                String when;
                if (item.optBoolean("noDueDate")) when = "Sans échéance";
                else if (today.equals(item.optString("date"))) {
                    when = item.optString("time").isEmpty() ? "Aujourd'hui" : item.optString("time");
                } else {
                    String date = item.optString("date");
                    when = date.length() == 10 ? date.substring(8, 10) + "/" + date.substring(5, 7) : date;
                }
                subtitle = join(when, item.optString("priorityLabel"), item.optString("project"));
                view.setViewVisibility(R.id.vw_item_check, View.VISIBLE);
                view.setTextViewText(R.id.vw_item_check, done ? "☑" : "☐");
                boolean editable = item.optBoolean("canChange") && !offline;
                view.setTextColor(R.id.vw_item_check, editable ? 0xFF0D9488 : 0xFF94A3B8);
                view.setContentDescription(R.id.vw_item_check, (done ? "Rouvrir : " : "Terminer : ") + title);
                Intent check = new Intent();
                if (editable) {
                    check.putExtra("command", "toggle");
                    check.putExtra("value", item.optString("id"));
                    check.putExtra("done", !done);
                    check.putExtra("user", user);
                } else {
                    check.putExtra("command", "open");
                    check.putExtra("tab", "tasks");
                }
                view.setOnClickFillInIntent(R.id.vw_item_check, check);
            } else {
                String kind = item.optString("kind");
                String label = "Tâche";
                if ("appointment".equals(kind)) {
                    color = 0xFF7C3AED;
                    label = "Rendez-vous";
                } else if ("reminder".equals(kind)) {
                    color = 0xFFD97706;
                    label = "Rappel";
                }
                String time = item.optString("time");
                subtitle = join(label, time.isEmpty() ? "Journée" : time, item.optString("subtitle"), item.optString("status"));
                view.setViewVisibility(R.id.vw_item_check, View.GONE);
            }
            view.setInt(R.id.vw_item_color, "setBackgroundColor", color);
            view.setTextViewText(R.id.vw_item_subtitle, subtitle);
            Intent open = new Intent();
            open.putExtra("command", "open");
            open.putExtra("tab", tasks ? "tasks" : "calendar");
            view.setOnClickFillInIntent(R.id.vw_item, open);
            view.setOnClickFillInIntent(R.id.vw_item_content, open);
            return view;
        }

        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 1; }
        @Override public long getItemId(int position) { return position; }
        @Override public boolean hasStableIds() { return false; }

        private static String join(String... values) {
            List<String> parts = new ArrayList<>();
            for (String value : values) if (value != null && !value.isEmpty()) parts.add(value);
            return android.text.TextUtils.join(" · ", parts);
        }
    }
}
