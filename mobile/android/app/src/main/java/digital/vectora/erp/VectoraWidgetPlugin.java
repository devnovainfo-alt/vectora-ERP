package digital.vectora.erp;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.webkit.CookieManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "VectoraWidget")
public class VectoraWidgetPlugin extends Plugin {
    private boolean trusted() {
        String server = VectoraWidgetData.server(getContext());
        // The bridge only exposes native plugins to the configured application origin.
        return !server.isEmpty();
    }

    @PluginMethod
    public void sync(PluginCall call) {
        if (!trusted()) {
            call.reject("Serveur indisponible.");
            return;
        }
        Context context = getContext().getApplicationContext();
        VectoraWidgetData.setScopes(context, call.getString("scope"), call.getString("taskScope"));
        CookieManager.getInstance().flush();
        VectoraAgendaWidget.renderAll(context);
        if (VectoraAgendaWidget.ids(context).length > 0) {
            VectoraWidgetData.EXECUTOR.execute(() -> VectoraWidgetData.sync(context));
        }
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        Context context = getContext().getApplicationContext();
        VectoraWidgetData.clear(context);
        VectoraAgendaWidget.renderAll(context);
        call.resolve();
    }

    @PluginMethod
    public void pin(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            Context context = getContext();
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            boolean requested = false;
            if (manager.isRequestPinAppWidgetSupported()) {
                requested = manager.requestPinAppWidget(new ComponentName(context, VectoraAgendaWidget.class), null, null);
            }
            JSObject result = new JSObject();
            result.put("requested", requested);
            call.resolve(result);
        });
    }
}
