import Capacitor
import Foundation
import LocalAuthentication
import Security

/// Accesso rapido: due modi per non digitare la password a ogni accesso.
///
/// 1. **Accesso rapido con Face ID** (`status`, `save`, `unlock`, `remove`):
///    email e password stanno nel Portachiavi di questo dispositivo, protette
///    da `.userPresence` (Face ID/Touch ID, con il codice come alternativa).
///    L'elemento non viene sincronizzato con iCloud ed è leggibile solo con il
///    dispositivo sbloccato e un codice impostato.
/// 2. **Password di sistema** (`saveToPasswords`): chiede a iOS di salvare le
///    credenziali tra le Password (iCloud) per `ducatapp.com`, così sono
///    disponibili anche sugli altri dispositivi e nel tasto «Password» sopra la
///    tastiera. Richiede `webcredentials:ducatapp.com` negli entitlement e
///    l'ID dell'app nel file `apple-app-site-association`.
///
/// La WebView non può usare queste funzioni da sola: carica l'app da uno schema
/// proprio e iOS non mostra lì la proposta «Salva password» di Safari.
@objc(SavedLoginPlugin)
public class SavedLoginPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SavedLoginPlugin"
    public let jsName = "SavedLogin"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "unlock", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveToPasswords", returnType: CAPPluginReturnPromise),
    ]

    private static let service = "com.ducatapp.ducat.quicklogin"

    private static var baseQuery: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrSynchronizable as String: false,
        ]
    }

    // MARK: Accesso rapido con Face ID

    /// `available`: il dispositivo ha un codice (serve per proteggere l'elemento).
    /// `configured`: c'è un accesso salvato; `email` è l'indirizzo, letto senza chiedere Face ID.
    @objc func status(_ call: CAPPluginCall) {
        var policyError: NSError?
        let available = LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: &policyError)
        DispatchQueue.global(qos: .userInitiated).async {
            let context = LAContext()
            context.interactionNotAllowed = true
            var query = Self.baseQuery
            query[kSecUseAuthenticationContext as String] = context
            query[kSecReturnAttributes as String] = true
            var result: CFTypeRef?
            let status = SecItemCopyMatching(query as CFDictionary, &result)
            var configured = false
            var email: Any = NSNull()
            switch status {
            case errSecSuccess:
                configured = true
                if let attributes = result as? [String: Any], let account = attributes[kSecAttrAccount as String] as? String {
                    email = account
                }
            case errSecInteractionNotAllowed:
                configured = true
            default:
                break
            }
            call.resolve(["available": available, "configured": configured, "email": email])
        }
    }

    @objc func save(_ call: CAPPluginCall) {
        guard let email = call.getString("email"), !email.isEmpty,
              let password = call.getString("password"), !password.isEmpty,
              let data = password.data(using: .utf8) else {
            call.reject("Invalid credentials", "invalidArgument")
            return
        }
        DispatchQueue.global(qos: .userInitiated).async {
            var accessError: Unmanaged<CFError>?
            guard let access = SecAccessControlCreateWithFlags(
                nil,
                kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly,
                .userPresence,
                &accessError
            ) else {
                call.reject("Quick login is not available", "notAvailable")
                return
            }
            // Un solo accesso rapido per dispositivo: sostituisce quello precedente.
            SecItemDelete(Self.baseQuery as CFDictionary)
            var item = Self.baseQuery
            item[kSecAttrAccount as String] = email
            item[kSecAttrAccessControl as String] = access
            item[kSecValueData as String] = data
            let status = SecItemAdd(item as CFDictionary, nil)
            if status == errSecSuccess {
                call.resolve()
            } else if status == errSecNotAvailable || status == errSecAuthFailed {
                call.reject("Quick login is not available", "notAvailable")
            } else {
                call.reject("Quick login save failed (\(status))", "keychainError")
            }
        }
    }

    @objc func unlock(_ call: CAPPluginCall) {
        let reason = call.getString("reason") ?? "Sign in to Ducat"
        DispatchQueue.global(qos: .userInitiated).async {
            let context = LAContext()
            context.localizedReason = reason
            var query = Self.baseQuery
            query[kSecUseAuthenticationContext as String] = context
            query[kSecReturnData as String] = true
            query[kSecReturnAttributes as String] = true
            var result: CFTypeRef?
            let status = SecItemCopyMatching(query as CFDictionary, &result)
            switch status {
            case errSecSuccess:
                guard let attributes = result as? [String: Any],
                      let email = attributes[kSecAttrAccount as String] as? String,
                      let data = attributes[kSecValueData as String] as? Data,
                      let password = String(data: data, encoding: .utf8) else {
                    call.reject("Invalid saved login", "keychainError")
                    return
                }
                call.resolve(["email": email, "password": password])
            case errSecItemNotFound:
                call.reject("No saved login", "notFound")
            case errSecUserCanceled:
                call.reject("Authentication cancelled", "userCancel")
            default:
                call.reject("Quick login failed (\(status))", "failed")
            }
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        let status = SecItemDelete(Self.baseQuery as CFDictionary)
        if status == errSecSuccess || status == errSecItemNotFound {
            call.resolve()
        } else {
            call.reject("Quick login removal failed (\(status))", "keychainError")
        }
    }

    // MARK: Password di sistema

    /// Propone di salvare la password tra le Password di iOS. Il sistema mostra il suo
    /// avviso e non ne ripropone uno se la stessa password è già salvata. Non fallisce
    /// mai: `saved` dice solo se la richiesta è andata a buon fine.
    @objc func saveToPasswords(_ call: CAPPluginCall) {
        guard let domain = call.getString("domain"), !domain.isEmpty,
              let email = call.getString("email"), !email.isEmpty,
              let password = call.getString("password"), !password.isEmpty else {
            call.reject("Invalid credentials", "invalidArgument")
            return
        }
        SecAddSharedWebCredential(domain as CFString, email as CFString, password as CFString) { error in
            call.resolve(["saved": error == nil])
        }
    }
}
