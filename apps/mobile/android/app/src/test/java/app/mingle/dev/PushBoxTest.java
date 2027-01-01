package app.mingle.dev;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;

import java.security.GeneralSecurityException;
import java.util.Base64;
import org.json.JSONObject;
import org.junit.Test;

public class PushBoxTest {

    // Sealed by `sealFor` in `apps/server/src/phone-push.ts`. The key is made up for this test.
    private static final String KEY = "-wIJEBceJSwzOkFIT1ZdZGtyeYCHjpWco6qxuL_GzdQ";
    private static final String BOX =
        "jfJb5eywL0ZAgoCWDwwl+DZQ1tXEw1OrgKbPrEpNlAvOzbwokeyjl3hRDkLYifQyCkhd1eQEcAbE117mNcZq2VEkvAboOF5y8pQQBx/HyIfxjNQb" +
        "QViAHZhmr7YtAbBZmERncA==";

    @Test
    public void opensWhatTheServerSealed() throws Exception {
        JSONObject note = PushBox.open(KEY, BOX);
        assertEquals("n-1", note.getString("id"));
        assertEquals("밍글", note.getString("title"));
        assertEquals("새 메시지가 도착했어요.", note.getString("body"));
    }

    @Test
    public void refusesAnotherKeyAndAChangedBox() {
        String other = "A" + KEY.substring(1);
        assertThrows(GeneralSecurityException.class, () -> PushBox.open(other, BOX));
        for (int at : new int[] { 0, 20, -1 }) {
            byte[] bytes = Base64.getDecoder().decode(BOX);
            bytes[at < 0 ? bytes.length + at : at] ^= 1;
            String changed = Base64.getEncoder().encodeToString(bytes);
            assertThrows(GeneralSecurityException.class, () -> PushBox.open(KEY, changed));
        }
    }
}
