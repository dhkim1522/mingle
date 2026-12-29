package app.mingle.dev;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.security.GeneralSecurityException;
import java.util.Map;
import org.json.JSONException;
import org.json.JSONObject;

/** Runs even when the app is closed, so it shows what the server sent without asking the server again. */
public class PushService extends FirebaseMessagingService {

    static final String ID = "app.mingle.dev.notification";

    @Override
    public void onMessageReceived(RemoteMessage message) {
        Map<String, String> data = message.getData();
        if (!data.containsKey("box")) return;
        try {
            JSONObject note = PushBox.open(PushBox.key(this), data.get("box"));
            show(this, note.getString("id"), note.getString("title"), note.getString("body"), note.getBoolean("sound"));
        } catch (GeneralSecurityException | JSONException | IllegalArgumentException error) {
            // The sound setting is inside the box as well, so an unreadable one stays quiet.
            show(this, null, getString(R.string.app_name), data.get("plain"), false);
        }
    }

    static void show(Context context, String id, String title, String body, boolean sound) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        // Android ties the sound to a channel, so the sound setting picks one of two.
        String channel = sound ? "alerts" : "silent";
        NotificationChannel made = new NotificationChannel(
            channel,
            context.getString(sound ? R.string.alerts : R.string.silent_alerts),
            NotificationManager.IMPORTANCE_HIGH
        );
        if (!sound) made.setSound(null, null);
        manager.createNotificationChannel(made);
        Intent open = new Intent(context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(ID, id);
        String tag = id == null ? "mingle" : id;
        PendingIntent tap = PendingIntent.getActivity(
            context,
            tag.hashCode(),
            open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        Notification notification = new Notification.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(context.getColor(R.color.brand))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new Notification.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(tap)
            .build();
        manager.notify(tag, 0, notification);
    }
}
