import SwiftUI
import Capacitor
import WebKit

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        ViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

private class ViewController: CAPBridgeViewController {
    override func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView {
        WebView(frame: frame, configuration: configuration)
    }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(SaveFilePlugin())
        bridge?.registerPluginInstance(PushPlugin())
        // iPhone has no back button. A swipe from the edge returns to the previous screen.
        webView?.allowsBackForwardNavigationGestures = true
    }
}

private class WebView: WKWebView {
    /// Capacitor opens the connection screen when a load fails. It returns to the screen that was open.
    override func load(_ request: URLRequest) -> WKNavigation? {
        guard let screen = request.url, screen.lastPathComponent == "index.html", let open = url else {
            return super.load(request)
        }
        // Already on the connection screen, which still holds the address.
        if open.scheme != "https" { return reload() }
        // Takes the place of the open screen, so a swipe back does not stop at the same screen twice.
        callAsyncJavaScript(
            "location.replace(screen)",
            arguments: ["screen": "\(screen.absoluteString)#\(open.absoluteString)"],
            in: nil,
            in: .page
        )
        return nil
    }
}

extension WebViewDelegationHandler {
    /// The server answered with 4xx or 5xx. Capacitor would show that answer as a page with no way back.
    /// Cancelling counts as a failed load, which opens the connection screen. Images and API calls never come here.
    @objc(webView:decidePolicyForNavigationResponse:decisionHandler:)
    func webView(
        _ webView: WKWebView,
        decidePolicyFor response: WKNavigationResponse,
        decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
    ) {
        let status = (response.response as? HTTPURLResponse)?.statusCode ?? 200
        decisionHandler(response.isForMainFrame && status >= 400 ? .cancel : .allow)
    }
}
