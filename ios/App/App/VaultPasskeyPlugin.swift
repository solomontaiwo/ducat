import AuthenticationServices
import Capacitor
import CryptoKit
import Foundation
import UIKit

/// Recovery passkeys for the encrypted archive, through AuthenticationServices.
///
/// The WebView loads the app from a custom scheme, so WebAuthn is not
/// available there. The app is associated with ducatapp.com
/// (`webcredentials:` in App.entitlements and the AASA file), so it can create
/// and use passkeys for that relying party, the same ones the web app uses.
///
/// Only the PRF extension output matters: the server never verifies an
/// assertion, so the challenge is random and the signature is discarded. The
/// PRF inputs are the raw WebAuthn values: the system applies the same
/// transform as the browsers, so a passkey gives the same output on the web
/// and in the app.
@objc(VaultPasskeyPlugin)
public class VaultPasskeyPlugin: CAPPlugin, CAPBridgedPlugin, ASAuthorizationControllerDelegate,
    ASAuthorizationControllerPresentationContextProviding {
    public let identifier = "VaultPasskeyPlugin"
    public let jsName = "VaultPasskey"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "create", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "forget", returnType: CAPPluginReturnPromise),
    ]

    /// The request in progress. AuthenticationServices runs one at a time.
    private var pendingCall: CAPPluginCall?
    private var pendingController: ASAuthorizationController?

    /// The PRF extension needs iOS 18. Security keys support it from iOS 26.4.
    @objc func isAvailable(_ call: CAPPluginCall) {
        var securityKeys = false
        if #available(iOS 26.4, *) { securityKeys = true }
        if #available(iOS 18.0, *) {
            call.resolve(["available": true, "securityKeys": securityKeys])
        } else {
            call.resolve(["available": false, "securityKeys": false])
        }
    }

    @objc func create(_ call: CAPPluginCall) {
        guard #available(iOS 18.0, *) else {
            call.reject("Passkeys with PRF need iOS 18", "unsupported")
            return
        }
        guard let rpId = Self.relyingParty(call),
              let challenge = Self.bytes(call, "challenge"),
              let userId = Self.bytes(call, "userId"),
              let salt = Self.bytes(call, "salt"),
              let name = call.getString("name"), !name.isEmpty else {
            call.reject("Invalid passkey request", "failed")
            return
        }
        let displayName = call.getString("displayName") ?? name
        let inputs = ASAuthorizationPublicKeyCredentialPRFRegistrationInput.inputValues(.init(saltInput1: salt))

        let platform = ASAuthorizationPlatformPublicKeyCredentialProvider(relyingPartyIdentifier: rpId)
            .createCredentialRegistrationRequest(challenge: challenge, name: name, userID: userId)
        platform.displayName = displayName
        platform.userVerificationPreference = .required
        platform.prf = inputs
        var requests: [ASAuthorizationRequest] = [platform]

        if #available(iOS 26.4, *) {
            let securityKey = ASAuthorizationSecurityKeyPublicKeyCredentialProvider(relyingPartyIdentifier: rpId)
                .createCredentialRegistrationRequest(challenge: challenge, displayName: displayName, name: name, userID: userId)
            securityKey.credentialParameters = [ASAuthorizationPublicKeyCredentialParameters(algorithm: .ES256)]
            securityKey.residentKeyPreference = .preferred
            securityKey.userVerificationPreference = .required
            securityKey.prf = inputs
            requests.append(securityKey)
        }
        perform(requests, for: call)
    }

    @objc func get(_ call: CAPPluginCall) {
        guard #available(iOS 18.0, *) else {
            call.reject("Passkeys with PRF need iOS 18", "unsupported")
            return
        }
        guard let rpId = Self.relyingParty(call),
              let challenge = Self.bytes(call, "challenge"),
              let entries = call.getArray("credentials", JSObject.self), !entries.isEmpty else {
            call.reject("Invalid passkey request", "failed")
            return
        }
        var salts: [Data: ASAuthorizationPublicKeyCredentialPRFAssertionInput.InputValues] = [:]
        var ids: [Data] = []
        for entry in entries {
            guard let id = (entry["id"] as? String).flatMap({ Data(base64Encoded: $0) }), !id.isEmpty,
                  let salt = (entry["salt"] as? String).flatMap({ Data(base64Encoded: $0) }), !salt.isEmpty else {
                call.reject("Invalid passkey request", "failed")
                return
            }
            ids.append(id)
            salts[id] = .init(saltInput1: salt)
        }
        let inputs = ASAuthorizationPublicKeyCredentialPRFAssertionInput.perCredentialInputValues(salts)

        let platform = ASAuthorizationPlatformPublicKeyCredentialProvider(relyingPartyIdentifier: rpId)
            .createCredentialAssertionRequest(challenge: challenge)
        platform.allowedCredentials = ids.map { ASAuthorizationPlatformPublicKeyCredentialDescriptor(credentialID: $0) }
        platform.userVerificationPreference = .required
        platform.prf = inputs
        var requests: [ASAuthorizationRequest] = [platform]

        if #available(iOS 26.4, *) {
            let securityKey = ASAuthorizationSecurityKeyPublicKeyCredentialProvider(relyingPartyIdentifier: rpId)
                .createCredentialAssertionRequest(challenge: challenge)
            securityKey.allowedCredentials = ids.map {
                ASAuthorizationSecurityKeyPublicKeyCredentialDescriptor(
                    credentialID: $0,
                    transports: ASAuthorizationSecurityKeyPublicKeyCredentialDescriptor.Transport.allSupported
                )
            }
            securityKey.userVerificationPreference = .required
            securityKey.prf = inputs
            requests.append(securityKey)
        }
        perform(requests, for: call)
    }

    /// Asks the credential manager to drop a passkey Ducat no longer uses.
    /// Only a hint: it always resolves.
    @objc func forget(_ call: CAPPluginCall) {
        guard let rpId = Self.relyingParty(call), let id = Self.bytes(call, "id") else {
            call.resolve()
            return
        }
        Task {
            if #available(iOS 26.2, *) {
                try? await ASCredentialDataManager().reportUnknownPublicKeyCredential(relyingPartyIdentifier: rpId, credentialID: id)
            } else if #available(iOS 26.0, *) {
                try? await ASCredentialUpdater().reportUnknownPublicKeyCredential(relyingPartyIdentifier: rpId, credentialID: id)
            }
            call.resolve()
        }
    }

    private func perform(_ requests: [ASAuthorizationRequest], for call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.pendingCall == nil else {
                call.reject("Another passkey request is in progress", "failed")
                return
            }
            let controller = ASAuthorizationController(authorizationRequests: requests)
            controller.delegate = self
            controller.presentationContextProvider = self
            self.pendingCall = call
            self.pendingController = controller
            controller.performRequests()
        }
    }

    private func finish() -> CAPPluginCall? {
        let call = pendingCall
        pendingCall = nil
        pendingController = nil
        return call
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        bridge?.webView?.window ?? bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let call = finish() else { return }
        guard #available(iOS 18.0, *) else {
            call.reject("Passkeys with PRF need iOS 18", "unsupported")
            return
        }
        let credential = authorization.credential
        if let registration = credential as? ASAuthorizationPlatformPublicKeyCredentialRegistration {
            call.resolve(Self.registered(registration.credentialID, registration.prf))
            return
        }
        if let assertion = credential as? ASAuthorizationPlatformPublicKeyCredentialAssertion {
            call.resolve(Self.asserted(assertion.credentialID, assertion.prf?.first))
            return
        }
        if #available(iOS 26.4, *) {
            if let registration = credential as? ASAuthorizationSecurityKeyPublicKeyCredentialRegistration {
                call.resolve(Self.registered(registration.credentialID, registration.prf))
                return
            }
            if let assertion = credential as? ASAuthorizationSecurityKeyPublicKeyCredentialAssertion {
                call.resolve(Self.asserted(assertion.credentialID, assertion.prf?.first))
                return
            }
        }
        call.reject("Unexpected credential", "failed")
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard let call = finish() else { return }
        let code: String
        switch (error as? ASAuthorizationError)?.code {
        case .canceled:
            code = "cancelled"
        case .matchedExcludedCredential:
            code = "duplicate"
        default:
            code = "failed"
        }
        call.reject(error.localizedDescription, code, error)
    }

    @available(iOS 18.0, *)
    private static func registered(_ id: Data, _ prf: ASAuthorizationPublicKeyCredentialPRFRegistrationOutput?) -> JSObject {
        var result: JSObject = ["id": id.base64EncodedString(), "prf": prf?.isSupported == true]
        if let first = prf?.first { result["first"] = export(first) }
        return result
    }

    private static func asserted(_ id: Data, _ first: SymmetricKey?) -> JSObject {
        var result: JSObject = ["id": id.base64EncodedString()]
        if let first { result["first"] = export(first) }
        return result
    }

    private static func export(_ key: SymmetricKey) -> String {
        key.withUnsafeBytes { Data($0) }.base64EncodedString()
    }

    private static func bytes(_ call: CAPPluginCall, _ key: String) -> Data? {
        guard let value = call.getString(key), let data = Data(base64Encoded: value), !data.isEmpty else { return nil }
        return data
    }

    private static func relyingParty(_ call: CAPPluginCall) -> String? {
        guard let rpId = call.getString("rpId"), !rpId.isEmpty else { return nil }
        return rpId
    }
}
