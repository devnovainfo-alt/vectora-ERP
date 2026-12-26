package digital.vectora.erp;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import android.util.Log;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.FirebaseMessaging;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

final class VectoraNotifications {
    static final Object LOCK = new Object();
    static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    static final String CHANNEL = "vectora_erp_notifications";
    static final String TAG = "vectora_erp_notification";
    static final String OPEN = "digital.vectora.erp.OPEN_NOTIFICATION";
    private static final int JOB_ID = 73002;
    private static long generation = 0;
    private static String cachedToken = null;
    private static long tokenTime = 0;
    private static long reminderTime = 0;

    private VectoraNotifications() {}

    static final class ApiError extends Exception {
        final int status;
        ApiError(int status, String message) {
            super(message);
            this.status = status;
        }
    }

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("vectora_android_notifications", Context.MODE_PRIVATE);
    }

    static String hash(String value) {
        try {
            byte[] bytes = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder result = new StringBuilder();
            for (byte b : bytes) result.append(String.format(java.util.Locale.ROOT, "%02x", b & 0xff));
            return result.toString();
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    static String device(Context context) {
        synchronized (LOCK) {
            String id = prefs(context).getString("device", "");
            if (id.isEmpty()) {
                id = UUID.randomUUID().toString().replace("-", "");
                prefs(context).edit().putString("device", id).commit();
            }
            return id;
        }
    }

    static void channel(Context context) {
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        NotificationChannel channel = new NotificationChannel(
            CHANNEL, "Notifications Vectora ERP", NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Tâches, rendez-vous, messages et autres alertes de Vectora ERP.");
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        manager.createNotificationChannel(channel);
    }

    static boolean allowed(Context context) {
        if (Build.VERSION.SDK_INT >= 33 &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        channel(context);
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
        return manager.areNotificationsEnabled() &&
            (channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE);
    }

    static void clear(Context context) {
        synchronized (LOCK) {
            generation++;
            String id = prefs(context).getString("device", "");
            prefs(context).edit().clear().putString("device", id).commit();
            cachedToken = null;
            tokenTime = 0;
            reminderTime = 0;
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            try {
                for (StatusBarNotification notification : manager.getActiveNotifications()) {
                    if (TAG.equals(notification.getTag())) manager.cancel(TAG, notification.getId());
                }
            } catch (Exception error) {
                Log.w("VectoraNotifications", "Unable to clear notifications", error);
            }
            JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler != null) scheduler.cancel(JOB_ID);
        }
    }

    static boolean active(Context context) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(context);
            if (!p.getBoolean("enabled", false)) return false;
            String token = VectoraWidgetData.token(context);
            if (token.isEmpty() || VectoraWidgetData.expired(token) ||
                !hash(token).equals(p.getString("session", "")) ||
                !VectoraWidgetData.server(context).equals(p.getString("server", ""))) {
                clear(context);
                return false;
            }
            return true;
        }
    }

    static void schedule(Context context) {
        synchronized (LOCK) {
            if (!active(context)) return;
            JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler == null || scheduler.getPendingJob(JOB_ID) != null) return;
            JobInfo job = new JobInfo.Builder(JOB_ID, new ComponentName(context, VectoraNotificationJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(15 * 60 * 1000L)
                .setPersisted(true)
                .build();
            scheduler.schedule(job);
        }
    }

    private static FirebaseApp defaultApp(Context context) {
        for (FirebaseApp app : FirebaseApp.getApps(context)) {
            if (FirebaseApp.DEFAULT_APP_NAME.equals(app.getName())) return app;
        }
        return null;
    }

    static synchronized boolean initializeFirebase(Context context) {
        try {
            String saved = prefs(context).getString("firebase", "");
            if (saved.isEmpty()) return false;
            JSONObject config = new JSONObject(saved);
            FirebaseOptions options = new FirebaseOptions.Builder()
                .setProjectId(config.getString("projectId"))
                .setApplicationId(config.getString("applicationId"))
                .setApiKey(config.getString("apiKey"))
                .setGcmSenderId(config.getString("senderId"))
                .build();
            FirebaseApp app = defaultApp(context);
            if (app != null && !app.getOptions().equals(options)) {
                app.delete();
                app = null;
            }
            if (app == null) FirebaseApp.initializeApp(context.getApplicationContext(), options);
            return true;
        } catch (Exception | LinkageError error) {
            Log.w("VectoraNotifications", "Firebase initialization unavailable", error);
            return false;
        }
    }

    static void invalidateToken() {
        synchronized (LOCK) {
            cachedToken = null;
            tokenTime = 0;
        }
    }

    // Returns null when Firebase is configured but temporarily unable to provide a token.
    private static String firebaseToken(Context context, JSONObject response, long current) {
        JSONObject config = response.optJSONObject("firebase");
        synchronized (LOCK) {
            if (generation != current) return null;
            if (config == null) {
                prefs(context).edit().remove("firebase").apply();
                cachedToken = null;
                return "";
            }
            String value = config.toString();
            if (!value.equals(prefs(context).getString("firebase", ""))) {
                prefs(context).edit().putString("firebase", value).commit();
                cachedToken = null;
                tokenTime = 0;
            }
            long age = System.currentTimeMillis() - tokenTime;
            if (tokenTime != 0 && age < (cachedToken == null ? 5 * 60 * 1000L : 30 * 60 * 1000L)) {
                return cachedToken;
            }
        }
        String result = null;
        try {
            if (initializeFirebase(context)) {
                FirebaseMessaging messaging = FirebaseMessaging.getInstance();
                messaging.setAutoInitEnabled(true);
                Task<String> task = messaging.getToken();
                result = Tasks.await(task, 8, TimeUnit.SECONDS);
            }
        } catch (Exception | LinkageError error) {
            Log.w("VectoraNotifications", "Firebase token unavailable", error);
        }
        synchronized (LOCK) {
            if (generation != current) return null;
            cachedToken = result;
            tokenTime = System.currentTimeMillis();
        }
        return result;
    }

    static JSONObject request(Context context, String token, String action, JSONObject extra) throws Exception {
        String server = VectoraWidgetData.server(context);
        if (server.isEmpty()) throw new Exception("Serveur indisponible.");
        JSONObject body = extra == null ? new JSONObject() : new JSONObject(extra.toString());
        body.put("action", action);
        body.put("device", device(context));
        HttpURLConnection connection = (HttpURLConnection) new URL(server + "/api/mobile/notifications").openConnection();
        try {
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(20000);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setRequestProperty("Cookie", "boostera_session=" + token);
            connection.setRequestProperty("Content-Type", "application/json");
            try (OutputStream output = connection.getOutputStream()) {
                output.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            int status = connection.getResponseCode();
            InputStream input = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            String text = "";
            if (input != null) {
                try (InputStream stream = input) {
                    text = VectoraWidgetData.read(stream);
                }
            }
            JSONObject data = null;
            try {
                data = new JSONObject(text);
            } catch (Exception ignored) {}
            if (status != 200 || data == null) {
                String message = data != null ? data.optString("error", "") : "";
                if (message.isEmpty()) message = "Notifications momentanément indisponibles.";
                throw new ApiError(status, message);
            }
            return data;
        } finally {
            connection.disconnect();
        }
    }

    private static String requireToken(Context context) throws Exception {
        String token = VectoraWidgetData.token(context);
        if (token.isEmpty() || VectoraWidgetData.expired(token)) {
            clear(context);
            throw new ApiError(401, "Votre session a expiré. Veuillez vous reconnecter.");
        }
        return token;
    }

    private static void checkCurrent(Context context, String token, long current) throws Exception {
        if (generation != current || !token.equals(VectoraWidgetData.token(context))) {
            throw new Exception("Votre session a changé. Réessayez.");
        }
    }

    private static JSONObject clientStatus(Context context, JSONObject data) throws Exception {
        JSONObject result = new JSONObject();
        boolean permission = allowed(context);
        result.put("enabled", active(context) && data.optBoolean("enabled", false) && permission);
        result.put("permission", permission);
        result.put("categories", data.optJSONArray("categories") != null ? data.optJSONArray("categories") : new JSONArray());
        result.put("delivery", data.optString("delivery", "periodic"));
        return result;
    }

    static JSONObject status(Context context) throws Exception {
        active(context);
        String token = VectoraWidgetData.token(context);
        if (token.isEmpty() || VectoraWidgetData.expired(token)) {
            JSONObject result = new JSONObject();
            result.put("enabled", false);
            result.put("permission", allowed(context));
            result.put("categories", new JSONArray());
            result.put("signedOut", true);
            return result;
        }
        long current;
        synchronized (LOCK) { current = generation; }
        try {
            JSONObject data = request(context, token, "status", null);
            boolean remove;
            synchronized (LOCK) {
                checkCurrent(context, token, current);
                remove = !active(context) && data.optBoolean("enabled");
            }
            if (remove) data = request(context, token, "disable", null);
            synchronized (LOCK) {
                checkCurrent(context, token, current);
                if (active(context) && !data.optBoolean("enabled")) clear(context);
                return clientStatus(context, data);
            }
        } catch (ApiError error) {
            handleUnauthorized(context, token, current, error);
            throw error;
        }
    }

    static JSONObject enable(Context context, String expectedToken) throws Exception {
        active(context);
        String token = requireToken(context);
        if (expectedToken != null && !expectedToken.equals(token)) {
            throw new Exception("Votre session a changé. Réessayez.");
        }
        if (!allowed(context)) {
            throw new Exception("Les notifications sont bloquées. Autorisez-les dans les paramètres Android de Vectora ERP.");
        }
        long current;
        synchronized (LOCK) { current = generation; }
        JSONObject initial = request(context, token, "status", null);
        if (!hash(token).equals(initial.optString("session"))) {
            throw new Exception("Votre session a changé. Réessayez.");
        }
        invalidateToken();
        String fcm = firebaseToken(context, initial, current);
        synchronized (LOCK) {
            checkCurrent(context, token, current);
            prefs(context).edit()
                .putBoolean("enabled", true)
                .putString("session", hash(token))
                .putString("server", VectoraWidgetData.server(context))
                .commit();
        }
        try {
            JSONObject extra = new JSONObject();
            if (fcm != null) extra.put("fcmToken", fcm);
            JSONObject data = request(context, token, "enable", extra);
            synchronized (LOCK) {
                if (generation == current && token.equals(VectoraWidgetData.token(context))) {
                    if (fcm != null) prefs(context).edit().putString("registeredToken", fcm).apply();
                    schedule(context);
                    return clientStatus(context, data);
                }
            }
            try { request(context, token, "disable", null); } catch (Exception ignored) {}
            throw new Exception("Votre session a changé. Réessayez.");
        } catch (Exception error) {
            synchronized (LOCK) {
                if (generation == current) clear(context);
            }
            throw error;
        }
    }

    static JSONObject preferences(Context context, JSONArray categories) throws Exception {
        String token = requireToken(context);
        if (!active(context)) throw new Exception("Activez les notifications sur ce téléphone.");
        JSONObject extra = new JSONObject();
        extra.put("categories", categories);
        long current;
        synchronized (LOCK) { current = generation; }
        JSONObject data = request(context, token, "preferences", extra);
        synchronized (LOCK) {
            checkCurrent(context, token, current);
            return clientStatus(context, data);
        }
    }

    static JSONObject test(Context context) throws Exception {
        String token = requireToken(context);
        if (!active(context)) throw new Exception("Activez les notifications sur ce téléphone.");
        if (!allowed(context)) throw new Exception("Autorisez les notifications dans les paramètres Android de Vectora ERP.");
        JSONObject data = request(context, token, "test", null);
        // Firebase delivers the test itself; retrieve it directly when using periodic checks.
        if (!data.optBoolean("pushed")) poll(context, true);
        return data;
    }

    private static void handleUnauthorized(Context context, String token, long current, ApiError error) {
        if (error.status == 401 || (error.status >= 300 && error.status < 400)) {
            synchronized (LOCK) {
                if (generation == current && token.equals(VectoraWidgetData.token(context))) clear(context);
            }
        }
    }

    private static LinkedHashSet<String> readSet(Context context, String key) {
        LinkedHashSet<String> result = new LinkedHashSet<>();
        try {
            JSONArray array = new JSONArray(prefs(context).getString(key, "[]"));
            for (int i = 0; i < array.length(); i++) result.add(array.getString(i));
        } catch (Exception ignored) {}
        return result;
    }

    private static JSONArray array(Iterable<String> values) {
        JSONArray result = new JSONArray();
        for (String value : values) result.put(value);
        return result;
    }

    static String safePath(String path) {
        if (path == null || !path.startsWith("/") || path.startsWith("//") || path.contains("\\")) return "/dashboard";
        for (int i = 0; i < path.length(); i++) {
            if (Character.isISOControl(path.charAt(i))) return "/dashboard";
        }
        try {
            URI uri = new URI(path);
            if (uri.isAbsolute() || uri.getRawAuthority() != null) return "/dashboard";
            String normalized = uri.normalize().toString();
            if (!normalized.startsWith("/") || normalized.startsWith("//")) return "/dashboard";
            return path;
        } catch (Exception error) {
            return "/dashboard";
        }
    }

    static void poll(Context context, boolean throwErrors) throws Exception {
        if (!active(context)) return;
        String token;
        long current;
        synchronized (LOCK) {
            token = VectoraWidgetData.token(context);
            current = generation;
        }
        try {
            for (int page = 0; page < 3; page++) {
                JSONObject extra = new JSONObject();
                LinkedHashSet<String> ack;
                synchronized (LOCK) {
                    if (generation != current || !active(context)) return;
                    ack = readSet(context, "ack");
                }
                List<String> ackList = new ArrayList<>(ack);
                if (ackList.size() > 100) ackList = ackList.subList(0, 100);
                extra.put("ack", array(ackList));
                boolean reminders = System.currentTimeMillis() - reminderTime > 5 * 60 * 1000L;
                if (reminders) extra.put("reminders", true);
                JSONObject data = request(context, token, "poll", extra);
                if (reminders) reminderTime = System.currentTimeMillis();

                synchronized (LOCK) {
                    if (generation != current || !active(context)) return;
                    if (!hash(token).equals(data.optString("session")) || !data.optBoolean("enabled")) {
                        clear(context);
                        return;
                    }
                    LinkedHashSet<String> remaining = readSet(context, "ack");
                    remaining.removeAll(ackList);
                    prefs(context).edit().putString("ack", array(remaining).toString()).commit();
                }

                String fcm = firebaseToken(context, data, current);
                synchronized (LOCK) {
                    if (generation != current || !active(context)) return;
                    JSONArray notifications = data.optJSONArray("notifications");
                    LinkedHashSet<String> seen = readSet(context, "seen");
                    LinkedHashSet<String> pending = readSet(context, "ack");
                    if (notifications != null && allowed(context)) {
                        for (int i = 0; i < notifications.length(); i++) {
                            JSONObject item = notifications.optJSONObject(i);
                            if (item == null) continue;
                            String id = item.optString("id", "");
                            if (id.isEmpty()) continue;
                            if (!seen.contains(id)) {
                                show(context, item, hash(token));
                                seen.add(id);
                            }
                            pending.add(id);
                        }
                    }
                    while (seen.size() > 200) seen.remove(seen.iterator().next());
                    prefs(context).edit()
                        .putString("seen", array(seen).toString())
                        .putString("ack", array(pending).toString())
                        .commit();
                    schedule(context);
                }

                String registered = data.optString("delivery", "periodic");
                boolean updateToken = fcm != null && (
                    (!fcm.isEmpty() && (!"firebase".equals(registered) || !fcm.equals(prefs(context).getString("registeredToken", "")))) ||
                    (fcm.isEmpty() && "firebase".equals(registered))
                );
                LinkedHashSet<String> pending;
                synchronized (LOCK) {
                    if (generation != current || !active(context)) return;
                    pending = readSet(context, "ack");
                }
                if (!pending.isEmpty() || updateToken) {
                    JSONObject confirm = new JSONObject();
                    List<String> list = new ArrayList<>(pending);
                    if (list.size() > 100) list = list.subList(0, 100);
                    confirm.put("ack", array(list));
                    if (updateToken) confirm.put("fcmToken", fcm);
                    JSONObject confirmed = request(context, token, "poll", confirm);
                    synchronized (LOCK) {
                        if (generation != current || !active(context)) return;
                        LinkedHashSet<String> remaining = readSet(context, "ack");
                        remaining.removeAll(list);
                        SharedPreferences.Editor edit = prefs(context).edit().putString("ack", array(remaining).toString());
                        if (updateToken) edit.putString("registeredToken", fcm);
                        edit.commit();
                        if (!confirmed.optBoolean("enabled")) {
                            clear(context);
                            return;
                        }
                        JSONArray more = confirmed.optJSONArray("notifications");
                        if (more == null || more.length() == 0 || !allowed(context)) return;
                    }
                } else {
                    return;
                }
            }
        } catch (ApiError error) {
            handleUnauthorized(context, token, current, error);
            if (throwErrors) throw error;
        } catch (Exception error) {
            if (throwErrors) throw error;
            Log.w("VectoraNotifications", "Notification check failed: " + error.getMessage());
        }
    }

    private static void show(Context context, JSONObject item, String session) {
        channel(context);
        String id = item.optString("id");
        Intent intent = new Intent(context, VectoraNotificationClickActivity.class);
        intent.setData(Uri.parse("vectora-notification://open/" + Uri.encode(id)));
        intent.putExtra("url", safePath(item.optString("url", "/dashboard")));
        intent.putExtra("session", session);
        PendingIntent pending = PendingIntent.getActivity(
            context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        Notification publicVersion = new Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.vectora_notification)
            .setContentTitle("Vectora ERP")
            .setContentText("Vous avez une nouvelle notification.")
            .build();
        String message = item.optString("message", "");
        Notification notification = new Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.vectora_notification)
            .setColor(0xff0891b2)
            .setContentTitle(item.optString("title", "VECTORA DIGITAL"))
            .setContentText(message)
            .setStyle(new Notification.BigTextStyle().bigText(message))
            .setContentIntent(pending)
            .setAutoCancel(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion)
            .setWhen(item.optLong("createdAt", System.currentTimeMillis()))
            .setShowWhen(true)
            .build();
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        manager.notify(TAG, id.hashCode(), notification);
    }

    static void backgroundPoll(Context context) {
        Context app = context.getApplicationContext();
        EXECUTOR.execute(() -> {
            try {
                poll(app, false);
            } catch (Exception error) {
                Log.w("VectoraNotifications", "Notification check failed", error);
            }
        });
    }
}
