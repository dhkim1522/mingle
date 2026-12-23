package app.mingle.dev;

import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import org.json.JSONObject;

/** Shows the connection screen when a page fails to load. It returns to the address that failed. */
class Reconnect extends BridgeWebViewClient {

    private final Bridge bridge;
    private String failed;

    Reconnect(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        if (request.isForMainFrame()) failed = request.getUrl().toString();
    }

    /** The server answered with 4xx or 5xx. Failed images and API calls stay on the page. */
    @Override
    public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
        if (request.isForMainFrame()) failed = request.getUrl().toString();
    }

    /** Takes the place of the failed page, so the back button does not stop at the same screen twice. */
    @Override
    public void onPageFinished(WebView view, String url) {
        super.onPageFinished(view, url);
        if (failed == null) return;
        String screen = JSONObject.quote(bridge.getErrorUrl() + "#" + failed);
        failed = null;
        view.evaluateJavascript("location.replace(" + screen + ")", null);
    }
}
