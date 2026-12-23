package app.mingle.dev;

import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SaveFilePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        if (bridge == null) return;
        bridge.getWebView().setWebChromeClient(new PhotoChooser(bridge));
        bridge.setWebViewClient(
            new BridgeWebViewClient(bridge) {
                @Override
                public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                    // The connection screen returns to the address that failed.
                    if (request.isForMainFrame()) view.loadUrl(bridge.getErrorUrl() + "#" + request.getUrl());
                }
            }
        );
        bridge.addWebViewListener(
            new WebViewListener() {
                private boolean failed;

                @Override
                public void onPageLoaded(WebView view) {
                    // Going back must not return to a load that failed before the retry.
                    if (isConnecting(view)) failed = true;
                    else if (failed) {
                        failed = false;
                        view.clearHistory();
                    }
                }
            }
        );
        getOnBackPressedDispatcher().addCallback(
            this,
            new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    goBack(bridge.getWebView());
                }
            }
        );
    }

    /** The web view writes cookies late. An app closed right after a login would lose it. */
    @Override
    public void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    /** An open dialog, list or menu closes first, then the previous screen shows, and the first screen leaves the app. */
    private void goBack(WebView view) {
        view.evaluateJavascript("dispatchEvent(new Event('mingle:back', { cancelable: true }))", (unhandled) -> {
            if ("false".equals(unhandled)) return;
            if (view.canGoBack() && !isConnecting(view)) view.goBack();
            else moveTaskToBack(true);
        });
    }

    /** The connection screen is the only page inside the app itself. */
    private boolean isConnecting(WebView view) {
        String url = view.getUrl();
        return url != null && url.startsWith(bridge.getLocalUrl() + "/");
    }
}
