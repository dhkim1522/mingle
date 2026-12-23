import Capacitor
import UIKit

/// Hands a file from the web screens to the share sheet, where it can be saved to Files or Photos.
@objc(SaveFilePlugin)
class SaveFilePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "SaveFilePlugin"
    let jsName = "SaveFile"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise)
    ]

    @objc func save(_ call: CAPPluginCall) {
        guard let name = call.getString("name"),
              let data = Data(base64Encoded: call.getString("data") ?? "") else {
            return call.reject("파일을 저장하지 못했어요.")
        }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let file = folder.appendingPathComponent(name.replacingOccurrences(of: "/", with: "_"))
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try data.write(to: file, options: .completeFileProtection)
        } catch {
            return call.reject("파일을 저장하지 못했어요.")
        }
        DispatchQueue.main.async {
            let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
            sheet.completionWithItemsHandler = { activity, completed, _, error in
                // Leaving "Save to Files" keeps the sheet open, and it still needs the file.
                if completed || activity == nil { try? FileManager.default.removeItem(at: folder) }
                if error != nil { call.reject("파일을 저장하지 못했어요.") } else { call.resolve() }
            }
            self.bridge?.viewController?.present(sheet, animated: true)
        }
    }
}
