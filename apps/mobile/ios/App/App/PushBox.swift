import CryptoKit
import Foundation
import Security

/// Opens what the server sealed for this installation (`apps/server/src/phone-push.ts`). Google and Apple never get the key.
/// The app makes the key and the notification extension reads it, so both targets contain this file.
enum PushBox {
    struct Note: Decodable {
        let id: String
        let title: String
        let body: String
    }

    /// The box is nonce(12) + ciphertext + tag(16), which is CryptoKit's own combined form.
    static func open(_ box: String, key: Data) throws -> Note {
        guard let bytes = Data(base64Encoded: box) else { throw CocoaError(.coderInvalidValue) }
        let plain = try AES.GCM.open(AES.GCM.SealedBox(combined: bytes), using: SymmetricKey(data: key))
        return try JSONDecoder().decode(Note.self, from: plain)
    }

    static func savedKey() -> Data? {
        var found: CFTypeRef?
        let query = item.merging([kSecReturnData: true]) { $1 } as CFDictionary
        return SecItemCopyMatching(query, &found) == errSecSuccess ? found as? Data : nil
    }

    static func key() -> Data? {
        if let saved = savedKey() { return saved }
        let made = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }
        // The extension also runs while the phone is locked.
        let values: [CFString: Any] = [
            kSecValueData: made,
            kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        return SecItemAdd(item.merging(values) { $1 } as CFDictionary, nil) == errSecSuccess ? made : nil
    }

    private static var item: [CFString: Any] {
        var query: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: "push",
            kSecAttrAccount: "key"
        ]
        if let group = Bundle.main.object(forInfoDictionaryKey: "MingleKeychainGroup") as? String {
            query[kSecAttrAccessGroup] = group
        }
        return query
    }
}
