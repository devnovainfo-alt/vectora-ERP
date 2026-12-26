package digital.vectora.erp;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.CookieManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(
    name = "VectoraNotifications",
    permissions = {
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class VectoraNotificationsPlugin extends Plugin {
    private interface Work {
        JSONObject run(Context context) throws Exception;
    }

    private boolean trusted(PluginCall call) {
        try {
            String server = VectoraWidgetData.server(getContext());
            String current = getBridge().getWebView().getUrl();
            if (!server.isEmpty() && current != null) {
                Uri a = Uri.parse(server);
                Uri b = Uri.parse(current);
                if (a.getScheme() != null && a.getScheme().equalsIgnoreCase(b.getScheme()) &&
                    a.getAuthority() != null && a.getAuthority().equalsIgnoreCase(b.getAuthority())) {
                    return true;
                }
            }
        } catch (Exception ignored) {}
        call.reject("Requête non autorisée.");
        return false;
    }

    private void execute(PluginCall call, Work work) {
        Context context = getContext().getApplicationContext();
        VectoraNotifications.EXECUTOR.execute(() -> {
            try {
                call.resolve(new JSObject(work.run(context).toString()));
            } catch (Exception error) {
                String message = error instanceof java.io.IOException
                    ? "Impossible de contacter le serveur. Vérifiez votre connexion."
                    : error.getMessage();
                call.reject(message == null || message.isEmpty() ? "Notifications momentanément indisponibles." : message);
            }
        });
    }

    private void trustedExecute(PluginCall call, Work work) {
        getActivity().runOnUiThread(() -> {
            if (trusted(call)) execute(call, work);
        });
    }

    @PluginMethod
    public void status(PluginCall call) {
        trustedExecute(call, VectoraNotifications::status);
    }

    @PluginMethod
    public void enable(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!trusted(call)) return;
            Context context = getContext().getApplicationContext();
            CookieManager.getInstance().flush();
            String token = VectoraWidgetData.token(context);
            if (token.isEmpty() || VectoraWidgetData.expired(token)) {
                call.reject("Votre session a expiré. Veuillez vous reconnecter.");
                return;
            }
            if (Build.VERSION.SDK_INT >= 33 &&
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                call.getData().put("session", VectoraNotifications.hash(token));
                requestPermissionForAlias("notifications", call, "permissionResult");
                return;
            }
            execute(call, c -> VectoraNotifications.enable(c, token));
        });
    }

    @PermissionCallback
    private void permissionResult(PluginCall call) {
        if (call == null) return;
        Context context = getContext().getApplicationContext();
        String token = VectoraWidgetData.token(context);
        if (!VectoraNotifications.hash(token).equals(call.getString("session", ""))) {
            call.reject("Votre session a changé. Réessayez.");
            return;
        }
        execute(call, c -> VectoraNotifications.enable(c, token));
    }

    @PluginMethod
    public void disable(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!trusted(call)) return;
            Context context = getContext().getApplicationContext();
            String token = VectoraWidgetData.token(context);
            VectoraNotifications.clear(context);
            execute(call, c -> {
                if (!token.isEmpty() && !VectoraWidgetData.expired(token)) {
                    try {
                        VectoraNotifications.request(c, token, "disable", null);
                    } catch (Exception ignored) {
                        // The next status request removes the server registration.
                    }
                }
                JSONObject result = new JSONObject();
                result.put("enabled", false);
                result.put("permission", VectoraNotifications.allowed(c));
                result.put("categories", new JSONArray());
                result.put("delivery", "periodic");
                return result;
            });
        });
    }

    @PluginMethod
    public void preferences(PluginCall call) {
        JSONArray categories = call.getData().optJSONArray("categories");
        if (categories == null) {
            call.reject("Catégories de notification invalides.");
            return;
        }
        trustedExecute(call, c -> VectoraNotifications.preferences(c, categories));
    }

    @PluginMethod
    public void test(PluginCall call) {
        trustedExecute(call, VectoraNotifications::test);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!trusted(call)) return;
            try {
                Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
                getActivity().startActivity(intent);
                call.resolve();
            } catch (Exception error) {
                call.reject("Impossible d'ouvrir les paramètres Android.");
            }
        });
    }

    @PluginMethod
    public void clear(PluginCall call) {
        VectoraNotifications.clear(getContext().getApplicationContext());
        call.resolve();
    }
}
