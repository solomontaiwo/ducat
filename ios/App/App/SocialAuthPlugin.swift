import AuthenticationServices
import Capacitor
import UIKit

@objc(SocialAuthPlugin)
public class SocialAuthPlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    public let identifier = "SocialAuthPlugin"
    public let jsName = "SocialAuth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "authenticate", returnType: CAPPluginReturnPromise)
    ]

    private var session: ASWebAuthenticationSession?
    private var anchor: ASPresentationAnchor?

    @objc public func authenticate(_ call: CAPPluginCall) {
        guard let raw = call.getString("url"), let url = URL(string: raw),
              url.scheme == "https", url.host != nil, url.user == nil, url.password == nil,
              call.getString("scheme") == "ducat-ios-auth" else {
            call.reject("Invalid social authorization request")
            return
        }
        DispatchQueue.main.async {
            guard self.session == nil, let window = self.bridge?.viewController?.view.window else {
                call.reject("Social authorization is already active or the window is unavailable")
                return
            }
            self.anchor = window
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: "ducat-ios-auth") { callback, error in
                DispatchQueue.main.async {
                    self.session = nil
                    self.anchor = nil
                    if let callback {
                        call.resolve(["callbackUrl": callback.absoluteString])
                    } else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
                        call.resolve()
                    } else {
                        call.reject("Social authorization did not complete")
                    }
                }
            }
            self.session = session
            session.presentationContextProvider = self
            if !session.start() {
                self.session = nil
                self.anchor = nil
                call.reject("Unable to start social authorization")
            }
        }
    }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        anchor ?? ASPresentationAnchor()
    }
}
