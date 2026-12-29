import Capacitor
import FirebaseCore
import FirebaseMessaging
import UIKit
import UserNotifications

/// iPhone reports the notification that opened a closed app before the web screen exists.
/// Capacitor takes over as the delegate once it does.
class FirstTap: NSObject, UNUserNotificationCenterDelegate {
    var id: String?

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        id = response.notification.request.content.userInfo["id"] as? String
        completionHandler()
    }
}

/// Notifications for the web screens. `apps/web/src/product/device.ts` is the only caller.
@objc(PushPlugin)
class PushPlugin: CAPPlugin, CAPBridgedPlugin, NotificationHandlerProtocol {
    let identifier = "PushPlugin"
    let jsName = "Push"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "permission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "register", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "opened", returnType: CAPPluginReturnPromise)
    ]
    private let center = UNUserNotificationCenter.current()
    private static let tap = FirstTap()
    private var waiting: [CAPPluginCall] = []

    /// The file comes from the Firebase project and stays out of the repository. Without it the app has no notifications.
    static func configure() {
        UNUserNotificationCenter.current().delegate = tap
        if Bundle.main.url(forResource: "GoogleService-Info", withExtension: "plist") != nil { FirebaseApp.configure() }
    }

    override func load() {
        bridge?.notificationRouter.pushNotificationHandler = self
        bridge?.notificationRouter.localNotificationHandler = self
        let notifications = NotificationCenter.default
        notifications.addObserver(
            self, selector: #selector(registered), name: .capacitorDidRegisterForRemoteNotifications, object: nil)
        notifications.addObserver(
            self, selector: #selector(refused), name: .capacitorDidFailToRegisterForRemoteNotifications, object: nil)
    }

    func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }

    func didReceive(response: UNNotificationResponse) {
        guard let id = response.notification.request.content.userInfo["id"] as? String else { return }
        Self.tap.id = id
        bridge?.webView?.evaluateJavaScript("dispatchEvent(new Event('mingle:notification'))")
    }

    @objc func opened(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(Self.tap.id.map { ["id": $0] } ?? [:])
            Self.tap.id = nil
        }
    }

    @objc func permission(_ call: CAPPluginCall) {
        guard FirebaseApp.app() != nil else { return call.reject("Notifications are not set up.") }
        center.getNotificationSettings { settings in
            switch settings.authorizationStatus {
            case .notDetermined: call.resolve(["status": "default"])
            case .denied: call.resolve(["status": "denied"])
            default: call.resolve(["status": "granted"])
            }
        }
    }

    @objc func request(_ call: CAPPluginCall) {
        guard FirebaseApp.app() != nil else { return call.reject("Notifications are not set up.") }
        center.requestAuthorization(options: [.alert, .sound]) { _, _ in self.permission(call) }
    }

    @objc func register(_ call: CAPPluginCall) {
        guard FirebaseApp.app() != nil else { return call.reject("Notifications are not set up.") }
        DispatchQueue.main.async {
            self.waiting.append(call)
            UIApplication.shared.registerForRemoteNotifications()
            // Some networks block Apple's servers, and iPhone then reports neither success nor failure.
            DispatchQueue.main.asyncAfter(deadline: .now() + 20) {
                guard let late = self.waiting.firstIndex(where: { $0 === call }) else { return }
                self.waiting.remove(at: late).reject("The phone could not be registered.")
            }
        }
    }

    /// Apple answers first, and Firebase then turns that answer into the token the server uses.
    @objc private func registered(_ notification: Notification) {
        guard let token = notification.object as? Data, FirebaseApp.app() != nil else { return }
        Messaging.messaging().apnsToken = token
        // Deprecated in favor of installation IDs, but Android and the server still address phones by this token.
        Messaging.messaging().token { token, error in
            DispatchQueue.main.async {
                guard let token, let key = PushBox.key() else { return self.fail(error) }
                let secret = key.base64EncodedString()
                    .replacingOccurrences(of: "+", with: "-")
                    .replacingOccurrences(of: "/", with: "_")
                    .replacingOccurrences(of: "=", with: "")
                self.finish { $0.resolve(["platform": "ios", "token": token, "key": secret]) }
            }
        }
    }

    @objc private func refused(_ notification: Notification) {
        fail(notification.object as? Error)
    }

    private func fail(_ error: Error?) {
        finish { $0.reject("The phone could not be registered.", nil, error) }
    }

    private func finish(_ answer: (CAPPluginCall) -> Void) {
        let calls = waiting
        waiting = []
        calls.forEach(answer)
    }

    @objc func show(_ call: CAPPluginCall) {
        let content = UNMutableNotificationContent()
        content.title = call.getString("title") ?? ""
        content.body = call.getString("body") ?? ""
        if call.getBool("sound") ?? true { content.sound = .default }
        center.add(UNNotificationRequest(identifier: "mingle", content: content, trigger: nil)) { error in
            if let error { call.reject("The notification could not be shown.", nil, error) } else { call.resolve() }
        }
    }

    @objc func clear(_ call: CAPPluginCall) {
        center.removeAllDeliveredNotifications()
        DispatchQueue.main.async {
            Self.tap.id = nil
            call.resolve()
        }
    }
}
