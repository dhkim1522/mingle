package app.mingle.dev;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;

/** Notifications for the web screens. `apps/web/src/product/device.ts` is the only caller. */
@CapacitorPlugin(
    name = "Push",
    permissions = @Permission(alias = "alerts", strings = { Manifest.permission.POST_NOTIFICATIONS })
)
public class PushPlugin extends Plugin {

    private String opened;

    @Override
    public void load() {
        remember(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (remember(intent)) bridge.eval("dispatchEvent(new Event('mingle:notification'))", null);
    }

    private boolean remember(Intent intent) {
        // Opening the app from the recent list repeats the old intent.
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return false;
        String id = intent.getStringExtra(PushService.ID);
        if (id == null) return false;
        intent.removeExtra(PushService.ID);
        opened = id;
        return true;
    }

    @PluginMethod
    public void opened(PluginCall call) {
        JSObject result = new JSObject();
        if (opened != null) result.put("id", opened);
        opened = null;
        call.resolve(result);
    }

    @PluginMethod
    public void permission(PluginCall call) {
        // An app built without the Firebase file cannot receive anything.
        if (FirebaseApp.getApps(getContext()).isEmpty()) call.reject("Notifications are not set up.");
        else call.resolve(status());
    }

    @PluginMethod
    public void request(PluginCall call) {
        if (status().getString("status").equals("default")) requestPermissionForAlias("alerts", call, "answered");
        else permission(call);
    }

    @PermissionCallback
    private void answered(PluginCall call) {
        saved().edit().putBoolean("asked", true).apply();
        permission(call);
    }

    private SharedPreferences saved() {
        return getContext().getSharedPreferences("push", Context.MODE_PRIVATE);
    }

    /** After one answer only the phone's own settings change it, so the app does not ask at every start. */
    private JSObject status() {
        boolean ask = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && !saved().getBoolean("asked", false);
        boolean on = getContext().getSystemService(NotificationManager.class).areNotificationsEnabled();
        return new JSObject().put("status", on ? "granted" : ask ? "default" : "denied");
    }

    @PluginMethod
    public void register(PluginCall call) {
        if (FirebaseApp.getApps(getContext()).isEmpty()) {
            call.reject("Notifications are not set up.");
            return;
        }
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener((task) -> {
            if (!task.isSuccessful()) {
                call.reject("The phone could not be registered.", task.getException());
                return;
            }
            call.resolve(
                new JSObject()
                    .put("platform", "android")
                    .put("token", task.getResult())
                    .put("key", PushBox.key(getContext()))
            );
        });
    }

    @PluginMethod
    public void show(PluginCall call) {
        PushService.show(
            getContext(),
            call.getString("id"),
            call.getString("title"),
            call.getString("body"),
            call.getBoolean("sound", true)
        );
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        opened = null;
        getContext().getSystemService(NotificationManager.class).cancelAll();
        call.resolve();
    }
}
