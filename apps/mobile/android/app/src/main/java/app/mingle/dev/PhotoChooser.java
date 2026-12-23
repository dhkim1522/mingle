package app.mingle.dev;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.webkit.MimeTypeMap;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.FileProvider;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;
import java.io.File;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Offers the camera and the gallery next to the file picker wherever a screen accepts photos, as iPhone already does. */
class PhotoChooser extends BridgeWebChromeClient {

    private final Bridge bridge;
    private final ActivityResultLauncher<Intent> launcher;
    private ValueCallback<Uri[]> waiting;
    private File photo;

    PhotoChooser(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
        launcher = bridge.registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), this::choose);
    }

    @Override
    public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
        Set<String> types = new LinkedHashSet<>();
        for (String accept : params.getAcceptTypes()) {
            String type = accept.startsWith(".")
                ? MimeTypeMap.getSingleton().getMimeTypeFromExtension(accept.substring(1).toLowerCase())
                : accept;
            if (type != null && !type.isEmpty()) types.add(type);
        }
        boolean photos = types.stream().anyMatch((type) -> type.startsWith("image/"));
        if (!photos || !bridge.getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) {
            return super.onShowFileChooser(view, callback, params);
        }
        boolean many = params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
        // ACTION_GET_CONTENT would show only the photo picker here and hide documents.
        Intent files = new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]))
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, many);
        Intent chooser = Intent.createChooser(files, null);
        List<Intent> extra = new ArrayList<>();
        extra.add(camera());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Intent gallery = new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*");
            if (many) gallery.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, MediaStore.getPickImagesMaxLimit());
            extra.add(gallery);
        }
        chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, extra.toArray(new Intent[0]));
        waiting = callback;
        try {
            launcher.launch(chooser);
        } catch (RuntimeException error) {
            waiting = null;
            return false;
        }
        return true;
    }

    private Intent camera() {
        File folder = new File(bridge.getContext().getCacheDir(), "camera");
        // The upload has read the previous photo by now, so nothing taken for work stays on the phone.
        File[] old = folder.listFiles();
        if (old != null) for (File file : old) file.delete();
        folder.mkdirs();
        photo = new File(folder, "photo-" + new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.ROOT).format(new Date()) + ".jpg");
        Uri target = FileProvider.getUriForFile(bridge.getContext(), bridge.getContext().getPackageName() + ".fileprovider", photo);
        Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
            .putExtra(MediaStore.EXTRA_OUTPUT, target)
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        intent.setClipData(ClipData.newRawUri(null, target));
        return intent;
    }

    private void choose(ActivityResult result) {
        ValueCallback<Uri[]> callback = waiting;
        waiting = null;
        if (callback == null) return;
        Uri[] chosen = null;
        if (result.getResultCode() == Activity.RESULT_OK) {
            ClipData many = result.getData() == null ? null : result.getData().getClipData();
            if (many != null && many.getItemCount() > 0) {
                chosen = new Uri[many.getItemCount()];
                for (int i = 0; i < chosen.length; i++) chosen[i] = many.getItemAt(i).getUri();
            } else {
                chosen = FileChooserParams.parseResult(result.getResultCode(), result.getData());
            }
            if ((chosen == null || chosen.length == 0) && photo != null && photo.length() > 0) {
                chosen = new Uri[] { Uri.fromFile(photo) };
            }
        }
        callback.onReceiveValue(chosen);
    }
}
