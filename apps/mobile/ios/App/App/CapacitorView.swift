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
        // iPhone has no back button. A swipe from the edge returns to the previous screen.
        webView?.allowsBackForwardNavigationGestures = true
    }
}

private class WebView: WKWebView {
    /// Capacitor opens the connection screen when a load fails. It returns to the screen that was open.
    override func load(_ request: URLRequest) -> WKNavigation? {
        var request = request
        if let page = request.url, page.lastPathComponent == "index.html", let open = url, open.scheme == "https" {
            request.url = URL(string: "\(page.absoluteString)#\(open.absoluteString)")
        }
        return super.load(request)
    }
}
