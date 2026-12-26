package digital.vectora.erp;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

// Handles clicks on items in the home-screen widget's scrollable list.
public class VectoraWidgetClickActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent source = getIntent();
        if (source != null && "toggle".equals(source.getStringExtra("command"))) {
            Intent toggle = new Intent(this, VectoraAgendaWidget.class);
            toggle.setAction(VectoraAgendaWidget.ACTION);
            toggle.putExtra("command", "toggle");
            toggle.putExtra("value", source.getStringExtra("value"));
            toggle.putExtra("done", source.getBooleanExtra("done", false));
            toggle.putExtra("user", source.getStringExtra("user"));
            sendBroadcast(toggle);
        } else if (source != null) {
            String tab = "tasks".equals(source.getStringExtra("tab")) ? "tasks" : "calendar";
            Intent open = new Intent(this, MainActivity.class);
            open.setAction(VectoraAgendaWidget.OPEN);
            open.putExtra("tab", tab);
            open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(open);
        }
        finish();
        overridePendingTransition(0, 0);
    }
}
