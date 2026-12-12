import Foundation
import CryptoKit
import LocalAuthentication
import Security

enum WalletWriter {
    typealias Object = [String: Any]
    typealias Payment = WalletInbox.Payment
    enum Failure: Error { case unavailable }

    private struct Config: Decodable {
        let origin: String?
        let apiKey: String?
        let keywords: [String: [String]]
    }

    private static let config: Config? = {
        guard let file = Bundle.main.url(forResource: "wallet-config", withExtension: "json", subdirectory: "public"),
              let data = try? Data(contentsOf: file) else { return nil }
        return try? JSONDecoder().decode(Config.self, from: data)
    }()

    private static func row(_ payment: Payment, settings: Object) throws -> Object {
        guard settings["currency"] as? String ?? "EUR" == "EUR",
              let method = payment.paymentMethod, let timestamp = payment.createdAt else { throw Failure.unavailable }
        let hidden = settings["hiddenCategories"] as? [String] ?? []
        let text = " " + payment.description.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil)
            .components(separatedBy: CharacterSet.alphanumerics.inverted).filter { !$0.isEmpty }.joined(separator: " ") + " "
        var category = "altro"
        var longest = 0
        for (name, words) in config?.keywords ?? [:] where !hidden.contains(name) {
            for word in words where word.count > longest && text.contains(" " + word + " ") {
                category = name
                longest = word.count
            }
        }
        func limited(_ value: String, _ size: Int) -> String {
            var result = ""
            for character in value {
                if result.utf16.count + String(character).utf16.count > size { break }
                result.append(character)
            }
            return result.isEmpty ? "Apple Pay" : result
        }
        return ["id": payment.owner + "_" + payment.id, "user_id": payment.owner, "schema_version": 2,
                "type": "expense", "amount_minor": payment.amountMinor, "currency": "EUR",
                "description": limited(payment.description, 200), "payment_method": limited(method, 100),
                "date_key": payment.dateKey, "category": category, "created_at": timestamp, "updated_at": timestamp]
    }

    // Only called on cold launch, synchronously on the main actor before a scene can open.
    @MainActor static func insertLocal(_ payment: Payment) throws -> Bool {
        let directory = URL.libraryDirectory.appending(path: "ducat")
        let file = directory.appending(path: "local-data.json")
        var snapshot: Object
        do {
            guard let stored = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? Object else { return false }
            snapshot = stored
        } catch CocoaError.fileReadNoSuchFile {
            let temporary = directory.appending(path: "local-data.tmp.json")
            do {
                _ = try temporary.resourceValues(forKeys: [.fileSizeKey])
                return false
            } catch CocoaError.fileReadNoSuchFile {
                // A new local profile may not have saved its first snapshot yet.
            }
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            snapshot = ["format": "ducat-local", "version": 1, "revision": 0, "records": Object()]
        }
        guard snapshot["format"] as? String == "ducat-local", snapshot["version"] as? Int == 1,
              let revision = snapshot["revision"] as? Int, revision >= 0, revision < Int.max,
              var records = snapshot["records"] as? [String: Object] else { return false }
        let settings = records["preferences"]?["settings"] as? Object ?? [:]
        var transactions = records["transactions"] ?? [:]
        let id = payment.owner + "_" + payment.id
        if transactions[id] != nil { return true }
        transactions[id] = try row(payment, settings: settings)
        records["transactions"] = transactions
        snapshot["records"] = records
        snapshot["revision"] = revision + 1
        try JSONSerialization.data(withJSONObject: snapshot).write(to: file, options: .atomic)
        return true
    }

    private static func secret(_ service: String, _ account: String) throws -> Data {
        let context = LAContext()
        context.interactionNotAllowed = true
        let query: Object = [kSecClass as String: kSecClassGenericPassword,
                             kSecAttrService as String: "com.ducatapp.ducat." + service,
                             kSecAttrAccount as String: account, kSecReturnData as String: true,
                             kSecUseAuthenticationContext as String: context]
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data else { throw Failure.unavailable }
        return data
    }

    // Same HKDF purposes, authenticated contexts and nonce|ciphertext|tag as vaultCrypto.js.
    struct Vault {
        let uid: String
        let dataKey: SymmetricKey
        let idKey: SymmetricKey

        static func context(_ parts: [String]) throws -> Data {
            try JSONSerialization.data(withJSONObject: ["ducat-vault", 1] as [Any] + parts, options: .withoutEscapingSlashes)
        }

        init(uid: String, secret: Data) throws {
            guard secret.count == 32 else { throw Failure.unavailable }
            self.uid = uid
            func derive(_ purpose: String) throws -> SymmetricKey {
                HKDF<SHA256>.deriveKey(inputKeyMaterial: SymmetricKey(data: secret), salt: Data(uid.utf8),
                                      info: try Self.context([purpose]), outputByteCount: 32)
            }
            dataKey = try derive("data")
            idKey = try derive("id")
        }

        func id(_ kind: String, _ id: String) throws -> String {
            HMAC<SHA256>.authenticationCode(for: try Self.context([kind, id]), using: idKey)
                .map { String(format: "%02x", $0) }.joined()
        }

        func open(_ item: Object, _ name: String, _ id: String) throws -> Object {
            guard let value = item["ciphertext"] as? String, let data = Data(base64Encoded: value) else { throw Failure.unavailable }
            let bytes = try AES.GCM.open(AES.GCM.SealedBox(combined: data), using: dataKey,
                                         authenticating: Self.context([uid, name, id]))
            guard let result = try JSONSerialization.jsonObject(with: bytes) as? Object else { throw Failure.unavailable }
            return result
        }

        func seal(_ record: Object, _ id: String) throws -> String {
            let bytes = try JSONSerialization.data(withJSONObject: record)
            let box = try AES.GCM.seal(bytes, using: dataKey, authenticating: Self.context([uid, "record", id]))
            guard let combined = box.combined else { throw Failure.unavailable }
            return combined.base64EncodedString()
        }
    }

    static func insertCloud(_ payment: Payment, device: String) async throws -> Bool {
        let uid = payment.owner
        guard UUID(uuidString: uid) != nil, device.count == 32, device.allSatisfy({ $0.isHexDigit }),
              let origin = config?.origin, origin.hasPrefix("https://"), let apiKey = config?.apiKey,
              let session = try JSONSerialization.jsonObject(with: secret("auth", "ducat-auth")) as? Object,
              (session["user"] as? Object)?["id"] as? String == uid,
              let token = session["access_token"] as? String else { return false }
        let vault = try Vault(uid: uid, secret: secret("archive", uid))
        let client = URLSession(configuration: .ephemeral)
        defer { client.invalidateAndCancel() }
        func request(_ path: String, body: Object? = nil) async throws -> Data {
            guard let url = URL(string: origin + "/rest/v1/" + path) else { throw Failure.unavailable }
            var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 3)
            req.setValue(apiKey, forHTTPHeaderField: "apikey")
            req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
            if let body {
                req.httpMethod = "POST"
                req.setValue("application/json", forHTTPHeaderField: "Content-Type")
                req.httpBody = try JSONSerialization.data(withJSONObject: body)
            }
            let (data, response) = try await client.data(for: req)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw Failure.unavailable }
            return data
        }
        func select(_ path: String) async throws -> [Object] {
            let data = try await request(path + "&user_id=eq." + uid)
            guard let rows = try JSONSerialization.jsonObject(with: data) as? [Object] else { throw Failure.unavailable }
            return rows
        }
        let id = uid + "_" + payment.id
        let key = try vault.id("transactions", id)
        let preferences = try vault.id("preferences", "settings")
        guard let account = try await select("vault_accounts?select=revision&active=eq.true").first,
              let revision = account["revision"] as? Int,
              let registered = try await select("vault_devices?select=ciphertext&id=eq." + device).first else { return false }
        _ = try vault.open(registered, "device", device)
        let rows = try await select("vault_records?select=id,ciphertext&id=in.(\(preferences),\(key))")
        if rows.contains(where: { $0["id"] as? String == key }) { return true }
        var settings: Object = [:]
        if let item = rows.first, item["ciphertext"] is String {
            let record = try vault.open(item, "record", preferences)
            guard let value = record["value"] as? Object else { return false }
            settings = value
        }
        let record: Object = ["kind": "transactions", "id": id, "value": try row(payment, settings: settings)]
        let change = ["id": key, "ciphertext": try vault.seal(record, key)]
        let result = try await request("rpc/write_vault", body: [
            "p_user": uid, "p_revision": revision, "p_active": true, "p_changes": [change]
        ])
        return try JSONDecoder().decode(Bool.self, from: result)
    }
}
