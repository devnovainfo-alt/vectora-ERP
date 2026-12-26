package digital.vectora.erp;

import android.content.Context;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;
import java.util.concurrent.TimeUnit;

public class VectoraMessagingService extends FirebaseMessagingService {
    @Override
    public void onMessageReceived(RemoteMessage message) {
        Map<String, String> data = message.getData();
        if (!"vectora-notifications".equals(data.get("type"))) return;
        Context context = getApplicationContext();
        if (!VectoraNotifications.active(context)) return;
        String session = VectoraNotifications.prefs(context).getString("session", "");
        if (!session.equals(data.get("session"))) return;
        synchronize(context);
    }

    @Override
    public void onDeletedMessages() {
        synchronize(getApplicationContext());
    }

    @Override
    public void onNewToken(String token) {
        Context context = getApplicationContext();
        VectoraNotifications.invalidateToken();
        if (VectoraNotifications.active(context)) VectoraNotifications.backgroundPoll(context);
    }

    private void synchronize(Context context) {
        if (!VectoraNotifications.active(context)) return;
        try {
            VectoraNotifications.EXECUTOR.submit(() -> {
                try {
                    VectoraNotifications.poll(context, false);
                } catch (Exception ignored) {}
            }).get(18, TimeUnit.SECONDS);
        } catch (Exception ignored) {
            // Pending notifications remain available for the next check.
        }
    }
}
