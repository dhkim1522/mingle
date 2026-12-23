package app.mingle.dev;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;

/** Lets the user pick where a file goes. The system screen needs no storage permission. */
@CapacitorPlugin(name = "SaveFile")
public class SaveFilePlugin extends Plugin {

    // Not startActivityForResult: that would write the whole file into the saved activity state.
    private ActivityResultLauncher<Intent> launcher;
    private PluginCall waiting;

    @Override
    public void load() {
        launcher = bridge.registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), this::write);
    }

    @PluginMethod
    public void save(PluginCall call) {
        if (waiting != null) {
            call.reject("Another file is being saved.");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("type", "application/octet-stream"))
            .putExtra(Intent.EXTRA_TITLE, call.getString("name"));
        waiting = call;
        try {
            launcher.launch(intent);
        } catch (RuntimeException error) {
            waiting = null;
            call.reject("The save screen could not open.", error);
        }
    }

    private void write(ActivityResult result) {
        PluginCall call = waiting;
        waiting = null;
        if (call == null) return;
        Uri target = result.getData() == null ? null : result.getData().getData();
        // Closing the system screen is a choice, not a failure.
        if (result.getResultCode() != Activity.RESULT_OK || target == null) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        execute(() -> {
            try (OutputStream out = getContext().getContentResolver().openOutputStream(target)) {
                if (out == null) throw new IOException("No output stream.");
                out.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
                call.resolve(new JSObject().put("saved", true));
            } catch (IOException | RuntimeException error) {
                call.reject("The file could not be saved.", error);
            }
        });
    }
}
