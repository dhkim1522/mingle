package app.mingle.dev;

import android.content.Context;
import android.content.SharedPreferences;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONException;
import org.json.JSONObject;

/** Opens what the server sealed for this installation (`apps/server/src/phone-push.ts`). Google never gets the key. */
final class PushBox {

    private PushBox() {}

    /** Made once and kept in the app's own storage, which is left out of backups. */
    static synchronized String key(Context context) {
        SharedPreferences saved = context.getSharedPreferences("push", Context.MODE_PRIVATE);
        String key = saved.getString("key", null);
        if (key == null) {
            byte[] bytes = new byte[32];
            new SecureRandom().nextBytes(bytes);
            key = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
            saved.edit().putString("key", key).commit();
        }
        return key;
    }

    /** iv(12) + ciphertext + tag(16). */
    static JSONObject open(String key, String box) throws GeneralSecurityException, JSONException {
        byte[] bytes = Base64.getDecoder().decode(box);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        SecretKeySpec secret = new SecretKeySpec(Base64.getUrlDecoder().decode(key), "AES");
        cipher.init(Cipher.DECRYPT_MODE, secret, new GCMParameterSpec(128, bytes, 0, 12));
        return new JSONObject(new String(cipher.doFinal(bytes, 12, bytes.length - 12), StandardCharsets.UTF_8));
    }
}
