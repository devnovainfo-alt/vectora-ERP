package digital.vectora.erp;

import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private VectoraReleaseChecker releaseChecker;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private String lastSession = null;

    private final Runnable sessionMonitor = new Runnable() {
        @Override
        public void run() {
            String session = VectoraWidgetData.token(MainActivity.this);
            if (lastSession == null || !lastSession.equals(session)) {
                lastSession = session;
                refreshWidget();
            }
            handler.postDelayed(this, 2000);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(VectoraUpdatePlugin.class);
        registerPlugin(VectoraWidgetPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        releaseChecker = new VectoraReleaseChecker(this, getBridge());
        releaseChecker.check();
        openWidget(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        openWidget(intent);
    }

    private void openWidget(Intent intent) {
        if (intent == null || !VectoraAgendaWidget.OPEN.equals(intent.getAction())) return;
        String tab = "tasks".equals(intent.getStringExtra("tab")) ? "taches" : "calendrier";
        intent.setAction(Intent.ACTION_MAIN);
        String server = VectoraWidgetData.server(this);
        if (!server.isEmpty() && getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().loadUrl(server + "/widget-mobile?vue=" + tab);
        }
    }

    private void refreshWidget() {
        android.content.Context context = getApplicationContext();
        if (VectoraAgendaWidget.ids(context).length == 0) return;
        VectoraAgendaWidget.renderAll(context);
        VectoraWidgetData.EXECUTOR.execute(() -> VectoraWidgetData.sync(context));
    }

    @Override
    public void onResume() {
        super.onResume();
        if (releaseChecker != null) {
            releaseChecker.check();
        }
        lastSession = null;
        handler.removeCallbacks(sessionMonitor);
        handler.post(sessionMonitor);
    }

    @Override
    public void onPause() {
        handler.removeCallbacks(sessionMonitor);
        CookieManager.getInstance().flush();
        refreshWidget();
        super.onPause();
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(sessionMonitor);
        super.onDestroy();
    }
}
