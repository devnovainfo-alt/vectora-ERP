package digital.vectora.erp;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

public class VectoraNotificationClickActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent source = getIntent();
        Intent open = new Intent(this, MainActivity.class);
        open.setAction(VectoraNotifications.OPEN);
        if (source != null) {
            open.putExtra("url", VectoraNotifications.safePath(source.getStringExtra("url")));
            open.putExtra("session", source.getStringExtra("session"));
        }
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        startActivity(open);
        finish();
        overridePendingTransition(0, 0);
    }
}
