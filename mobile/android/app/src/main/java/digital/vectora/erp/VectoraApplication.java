package digital.vectora.erp;

import android.app.Application;

public class VectoraApplication extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        if (VectoraNotifications.prefs(this).getBoolean("enabled", false)) {
            VectoraNotifications.initializeFirebase(this);
        }
    }
}
