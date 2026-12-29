import UserNotifications

/// iPhone runs this for every notification before showing it, even when the app is closed.
class NotificationService: UNNotificationServiceExtension {
    private var deliver: ((UNNotificationContent) -> Void)?
    private var received: UNNotificationContent?

    override func didReceive(
        _ request: UNNotificationRequest,
        withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        deliver = contentHandler
        received = request.content
        guard let content = request.content.mutableCopy() as? UNMutableNotificationContent,
              let box = content.userInfo["box"] as? String,
              let key = PushBox.savedKey(),
              let note = try? PushBox.open(box, key: key) else {
            // The server's plain text names nobody and quotes nothing.
            return contentHandler(request.content)
        }
        content.title = note.title
        content.body = note.body
        content.userInfo = ["id": note.id]
        contentHandler(content)
    }

    override func serviceExtensionTimeWillExpire() {
        if let received { deliver?(received) }
    }
}
