package digital.vectora.erp;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import android.util.Base64;
import android.webkit.CookieManager;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONObject;

final class VectoraWidgetData {
    static final Object LOCK = new Object();
    static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private static final String ALIAS = "VectoraAgendaWidget";
    private static long generation = 0;

    private VectoraWidgetData() {}

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("vectora_agenda_widget", Context.MODE_PRIVATE);
    }

    static String server(Context context) {
        try (InputStream input = context.getAssets().open("capacitor.config.json")) {
            String url = new JSONObject(read(input)).getJSONObject("server").getString("url");
            return url.replaceAll("/+$", "");
        } catch (Exception error) {
            return "";
        }
    }

    static String token(Context context) {
        String server = server(context);
        if (server.isEmpty()) return "";
        try {
            String cookies = CookieManager.getInstance().getCookie(server);
            if (cookies == null) return "";
            for (String part : cookies.split(";")) {
                String cookie = part.trim();
                if (cookie.startsWith("boostera_session=")) {
                    return cookie.substring("boostera_session=".length());
                }
            }
        } catch (Exception ignored) {
            // WebView may be unavailable while the system is starting.
        }
        return "";
    }

    static String hash(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            return Base64.encodeToString(digest, Base64.NO_WRAP);
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    static boolean expired(String token) {
        try {
            String[] parts = token.split("\\.");
            JSONObject payload = new JSONObject(new String(
                Base64.decode(parts[1], Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING),
                StandardCharsets.UTF_8
            ));
            return payload.optLong("exp", 0) * 1000L <= System.currentTimeMillis();
        } catch (Exception error) {
            return true;
        }
    }

    static SimpleDateFormat format(String pattern) {
        SimpleDateFormat format = new SimpleDateFormat(pattern, Locale.FRENCH);
        format.setTimeZone(TimeZone.getTimeZone("UTC"));
        return format;
    }

    static String today() {
        return format("yyyy-MM-dd").format(new Date(System.currentTimeMillis() + 3600000L));
    }

    static Calendar calendar(String day) {
        Calendar calendar = Calendar.getInstance(TimeZone.getTimeZone("UTC"), Locale.FRENCH);
        String[] parts = day.split("-");
        calendar.clear();
        calendar.set(Integer.parseInt(parts[0]), Integer.parseInt(parts[1]) - 1, Integer.parseInt(parts[2]));
        return calendar;
    }

    static String day(Calendar calendar) {
        return format("yyyy-MM-dd").format(calendar.getTime());
    }

    static String month(Context context) {
        String month = prefs(context).getString("month", "");
        return month.isEmpty() ? today().substring(0, 7) : month;
    }

    static String selected(Context context) {
        String selected = prefs(context).getString("selected", "");
        return selected.isEmpty() ? today() : selected;
    }

    static String scope(Context context, String key) {
        return "all".equals(prefs(context).getString(key, "mine")) ? "all" : "mine";
    }

    private static AtomicFile file(Context context) {
        return new AtomicFile(new File(context.getNoBackupFilesDir(), "vectora-agenda-widget.dat"));
    }

    private static SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (!store.containsAlias(ALIAS)) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(
                ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
            ).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build());
            generator.generateKey();
        }
        return (SecretKey) store.getKey(ALIAS, null);
    }

    static void clear(Context context) {
        synchronized (LOCK) {
            generation++;
            file(context).delete();
            prefs(context).edit().clear().apply();
        }
    }

    static JSONObject load(Context context) {
        synchronized (LOCK) {
            String token = token(context);
            if (token.isEmpty() || expired(token)) {
                if (file(context).getBaseFile().exists()) clear(context);
                return null;
            }
            AtomicFile file = file(context);
            if (!file.getBaseFile().exists()) return null;
            try (FileInputStream input = file.openRead()) {
                byte[] bytes = readBytes(input);
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, bytes, 0, 12));
                JSONObject saved = new JSONObject(new String(cipher.doFinal(bytes, 12, bytes.length - 12), StandardCharsets.UTF_8));
                if (!saved.optString("session").equals(hash(token)) || !saved.optString("server").equals(server(context))) {
                    clear(context);
                    return null;
                }
                return saved;
            } catch (Exception error) {
                file.delete();
                return null;
            }
        }
    }

    private static void save(Context context, JSONObject saved) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        byte[] iv = cipher.getIV();
        byte[] encrypted = cipher.doFinal(saved.toString().getBytes(StandardCharsets.UTF_8));
        AtomicFile file = file(context);
        FileOutputStream output = null;
        try {
            output = file.startWrite();
            output.write(iv);
            output.write(encrypted);
            file.finishWrite(output);
        } catch (Exception error) {
            if (output != null) file.failWrite(output);
            throw error;
        }
    }

    static void setScopes(Context context, String scope, String taskScope) {
        synchronized (LOCK) {
            SharedPreferences.Editor editor = prefs(context).edit();
            boolean changed = false;
            if (("mine".equals(scope) || "all".equals(scope)) && !scope.equals(scope(context, "scope"))) {
                editor.putString("scope", scope);
                changed = true;
            }
            if (("mine".equals(taskScope) || "all".equals(taskScope)) && !taskScope.equals(scope(context, "taskScope"))) {
                editor.putString("taskScope", taskScope);
                changed = true;
            }
            if (changed) {
                editor.apply();
                generation++;
                file(context).delete();
            }
        }
    }

    static void select(Context context, String month, String selected) {
        synchronized (LOCK) {
            boolean changed = !month.equals(month(context));
            SharedPreferences.Editor editor = prefs(context).edit();
            editor.putString("month", month.equals(today().substring(0, 7)) ? "" : month);
            editor.putString("selected", selected.equals(today()) ? "" : selected);
            editor.apply();
            if (changed) {
                generation++;
                JSONObject saved = load(context);
                if (saved != null) {
                    try {
                        saved.getJSONObject("data").remove("calendar");
                        save(context, saved);
                    } catch (Exception error) {
                        file(context).delete();
                    }
                }
            }
        }
    }

    static void sync(Context context) {
        String token;
        String server;
        String month;
        String scope;
        String taskScope;
        long current;
        synchronized (LOCK) {
            load(context);
            token = token(context);
            server = server(context);
            month = month(context);
            scope = scope(context, "scope");
            taskScope = scope(context, "taskScope");
            current = generation;
        }
        if (token.isEmpty() || expired(token) || server.isEmpty()) {
            VectoraAgendaWidget.renderAll(context);
            return;
        }
        HttpURLConnection connection = null;
        try {
            String path = server + "/api/mobile/widget?month=" + URLEncoder.encode(month, "UTF-8")
                + "&scope=" + scope + "&taskScope=" + taskScope;
            connection = (HttpURLConnection) new URL(path).openConnection();
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(15000);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setRequestProperty("Cookie", "boostera_session=" + token);
            connection.setRequestProperty("Cache-Control", "no-store");
            int status = connection.getResponseCode();
            if (status == 401 || status == 403 || (status >= 300 && status < 400)) {
                synchronized (LOCK) {
                    if (current == generation && token.equals(token(context))) clear(context);
                }
                return;
            }
            if (status != 200) throw new java.io.IOException("HTTP " + status);
            JSONObject data;
            try (InputStream input = connection.getInputStream()) {
                data = new JSONObject(read(input));
            }
            if (data.getJSONObject("user").optString("id").isEmpty()) throw new java.io.IOException("Invalid data");
            JSONObject calendar = data.getJSONObject("calendar");
            JSONObject tasks = data.getJSONObject("tasks");
            calendar.put("items", compact(calendar.getJSONArray("items")));
            tasks.put("items", compact(tasks.getJSONArray("items")));
            synchronized (LOCK) {
                if (current != generation || !token.equals(token(context))) return;
                JSONObject saved = new JSONObject();
                saved.put("session", hash(token));
                saved.put("server", server);
                saved.put("data", data);
                saved.put("offline", false);
                save(context, saved);
            }
        } catch (Exception error) {
            synchronized (LOCK) {
                if (current == generation && token.equals(token(context))) {
                    JSONObject saved = load(context);
                    if (saved == null) saved = new JSONObject();
                    try {
                        saved.put("session", hash(token));
                        saved.put("server", server);
                        saved.put("offline", true);
                        save(context, saved);
                    } catch (Exception ignored) {
                        file(context).delete();
                    }
                }
            }
        } finally {
            if (connection != null) connection.disconnect();
            VectoraAgendaWidget.renderAll(context);
        }
    }

    private static JSONArray compact(JSONArray items) throws Exception {
        JSONArray result = new JSONArray();
        String[] fields = {
            "id", "kind", "title", "date", "time", "status", "done", "subtitle",
            "noDueDate", "priority", "priorityLabel", "project", "canChange", "assignee"
        };
        for (int i = 0; i < items.length(); i++) {
            JSONObject source = items.getJSONObject(i);
            JSONObject item = new JSONObject();
            for (String field : fields) {
                if (source.has(field)) item.put(field, source.get(field));
            }
            result.put(item);
        }
        return result;
    }

    static void toggleTask(Context context, String id, boolean done, String userId) {
        String token;
        String server;
        String scope;
        long current;
        synchronized (LOCK) {
            JSONObject saved = load(context);
            if (saved == null || saved.optBoolean("offline")) return;
            JSONObject data = saved.optJSONObject("data");
            if (data == null || !data.optJSONObject("user").optString("id").equals(userId)) return;
            token = token(context);
            server = server(context);
            scope = scope(context, "taskScope");
            current = generation;
        }
        HttpURLConnection connection = null;
        String message = "";
        try {
            JSONObject body = new JSONObject();
            body.put("id", id);
            body.put("done", done);
            body.put("scope", scope);
            body.put("userId", userId);
            connection = (HttpURLConnection) new URL(server + "/api/desktop/tasks").openConnection();
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(15000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setRequestProperty("Cookie", "boostera_session=" + token);
            connection.setRequestProperty("Content-Type", "application/json");
            try (java.io.OutputStream output = connection.getOutputStream()) {
                output.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            int status = connection.getResponseCode();
            if (status == 401 || (status >= 300 && status < 400)) {
                synchronized (LOCK) {
                    if (current == generation && token.equals(token(context))) clear(context);
                }
                return;
            }
            if (status != 200) {
                message = status == 403
                    ? "Vous ne pouvez pas modifier cette tâche."
                    : "Impossible de modifier la tâche. Réessayez.";
            }
        } catch (Exception error) {
            message = "Modification non confirmée. Vérifiez votre connexion.";
        } finally {
            if (connection != null) connection.disconnect();
        }
        sync(context);
        synchronized (LOCK) {
            if (!message.isEmpty() && token.equals(token(context))) {
                JSONObject saved = load(context);
                if (saved != null) {
                    try {
                        saved.put("message", message);
                        save(context, saved);
                    } catch (Exception ignored) {}
                }
            }
        }
        VectoraAgendaWidget.renderAll(context);
    }

    static byte[] readBytes(InputStream input) throws java.io.IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int count;
        while ((count = input.read(buffer)) != -1) {
            output.write(buffer, 0, count);
            if (output.size() > 4 * 1024 * 1024) throw new java.io.IOException("Response too large");
        }
        return output.toByteArray();
    }

    static String read(InputStream input) throws java.io.IOException {
        return new String(readBytes(input), StandardCharsets.UTF_8);
    }
}
