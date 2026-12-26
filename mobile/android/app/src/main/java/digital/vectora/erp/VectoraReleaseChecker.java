package digital.vectora.erp;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

public class VectoraReleaseChecker {
    private static final String PREFS = "vectora_updates";
    private static final String REVISION_KEY = "content_revision";
    private final Activity activity;
    private final Bridge bridge;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private boolean checking = false;

    public VectoraReleaseChecker(Activity activity, Bridge bridge) {
        this.activity = activity;
        this.bridge = bridge;
    }

    public void check() {
        if (checking || bridge == null) return;
        checking = true;
        new Thread(
            () -> {
                try {
                    String serverUrl = bridge.getServerUrl();
                    if (serverUrl == null || serverUrl.isEmpty()) return;
                    JSONObject release = fetchRelease(serverUrl.replaceAll("/$", "") + "/api/mobile/release");
                    if (release == null) return;

                    String installedVersion = installedVersion();
                    String minVersion = release.getJSONObject("minNativeVersion").optString("android", "1.0.0");
                    String latestVersion = release.getJSONObject("latestNativeVersion").optString("android", "1.0.0");
                    String apkUrl = release.isNull("androidApkUrl") ? null : release.optString("androidApkUrl", null);
                    String contentRevision = release.optString("contentRevision", "");

                    if (compareSemver(installedVersion, minVersion) < 0) {
                        mainHandler.post(() -> showNativeUpdateDialog(true, apkUrl));
                        return;
                    }
                    if (compareSemver(installedVersion, latestVersion) < 0) {
                        mainHandler.post(() -> showNativeUpdateDialog(false, apkUrl));
                    }

                    SharedPreferences prefs = activity.getSharedPreferences(PREFS, Activity.MODE_PRIVATE);
                    String previous = prefs.getString(REVISION_KEY, null);
                    prefs.edit().putString(REVISION_KEY, contentRevision).apply();
                    if (previous != null && !previous.equals(contentRevision)) {
                        mainHandler.post(this::reloadErp);
                    }
                } catch (Exception ignored) {
                    // Keep the ERP usable if the release endpoint is unavailable.
                } finally {
                    checking = false;
                }
            }
        )
            .start();
    }

    private JSONObject fetchRelease(String url) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(10000);
        connection.setReadTimeout(10000);
        connection.setRequestProperty("Cache-Control", "no-cache");
        connection.connect();
        if (connection.getResponseCode() != 200) {
            connection.disconnect();
            return null;
        }
        StringBuilder body = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                body.append(line);
            }
        } finally {
            connection.disconnect();
        }
        return new JSONObject(body.toString());
    }

    private String installedVersion() {
        try {
            PackageInfo info = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0);
            return info.versionName != null ? info.versionName : "1.0.0";
        } catch (Exception ignored) {
            return "1.0.0";
        }
    }

    private void reloadErp() {
        WebView webView = bridge.getWebView();
        if (webView == null) return;
        webView.clearCache(true);
        webView.reload();
    }

    private void showNativeUpdateDialog(boolean required, String apkUrl) {
        AlertDialog.Builder builder = new AlertDialog.Builder(activity)
            .setTitle(required ? "Mise à jour requise" : "Mise à jour disponible")
            .setMessage(
                required
                    ? "Cette version Android est trop ancienne. Installez le nouvel APK pour continuer."
                    : "Une nouvelle version Android est disponible. Les pages de l'ERP se mettent déjà à jour toutes seules."
            )
            .setCancelable(!required);
        if (apkUrl != null && !apkUrl.isEmpty()) {
            builder.setPositiveButton(
                "Installer",
                (dialog, which) -> {
                    VectoraUpdatePlugin plugin = new VectoraUpdatePlugin();
                    plugin.installApkFromChecker(activity, apkUrl);
                }
            );
        }
        if (!required) {
            builder.setNegativeButton("Plus tard", (dialog, which) -> dialog.dismiss());
        }
        builder.show();
    }

    static int compareSemver(String left, String right) {
        String[] a = left.split("\\.");
        String[] b = right.split("\\.");
        int length = Math.max(Math.max(a.length, b.length), 3);
        for (int i = 0; i < length; i++) {
            int leftPart = i < a.length ? parsePart(a[i]) : 0;
            int rightPart = i < b.length ? parsePart(b[i]) : 0;
            if (leftPart != rightPart) return leftPart > rightPart ? 1 : -1;
        }
        return 0;
    }

    private static int parsePart(String value) {
        try {
            return Integer.parseInt(value.replaceAll("[^0-9].*$", ""));
        } catch (Exception ignored) {
            return 0;
        }
    }
}
