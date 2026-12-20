import UIKit
import Capacitor
import WebKit

/// Registers local native plugins bundled with the iOS app and keeps the
/// WebView background adaptive to light/dark system appearance.
class MainViewController: CAPBridgeViewController {
    private var pageBackgroundObservation: NSKeyValueObservation?
    private var webViewLoadingObservation: NSKeyValueObservation?
    private var initialWebViewBottomConstraint: NSLayoutConstraint?
    /// The web view ends at the keyboard through the keyboard layout guide.
    private var keyboardBottomConstraint: NSLayoutConstraint?
    /// Used instead while the guide reports no usable frame.
    private var fallbackBottomConstraint: NSLayoutConstraint?
    private var keyboardGuideObserver: NSObjectProtocol?
    private var lastReportedContainerSize: CGSize?

    deinit {
        if let keyboardGuideObserver {
            NotificationCenter.default.removeObserver(keyboardGuideObserver)
        }
    }

    override open func instanceDescriptor() -> InstanceDescriptor {
        let descriptor = super.instanceDescriptor()
        // On Mac there is no software keyboard, so the plugin must never touch
        // the WebView frame; on iPhone/iPad iOS 17+ the keyboard layout guide
        // does the resizing instead (see constrainWebViewToKeyboard).
        let macHost = ProcessInfo.processInfo.isiOSAppOnMac
        var needsNoResize = macHost
        if #available(iOS 17.0, *), !macHost { needsNoResize = true }
        if needsNoResize {
            var plugins = descriptor.pluginConfigurations
            var keyboard = plugins["Keyboard"] as? [String: Any] ?? [:]
            keyboard["resize"] = "none"
            plugins["Keyboard"] = keyboard
            descriptor.pluginConfigurations = plugins
        }
        return descriptor
    }

    override open func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView {
        guard ProcessInfo.processInfo.isiOSAppOnMac else {
            return super.webView(with: frame, configuration: configuration)
        }
        return MacHostWebView(frame: frame, configuration: configuration)
    }

    override open func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        webView?.isOpaque = false
        webView?.backgroundColor = .clear
        webView?.scrollView.backgroundColor = .systemBackground
        // Once the page has a background, the area revealed by a pull (pull to
        // refresh, rubber band) uses the same colour and follows the in-app theme.
        pageBackgroundObservation = webView?.observe(\.underPageBackgroundColor, options: [.new]) { [weak self] webView, _ in
            DispatchQueue.main.async {
                let color = webView.underPageBackgroundColor
                webView.scrollView.backgroundColor = color
                if let color {
                    self?.view.backgroundColor = color
                }
            }
        }
        if ProcessInfo.processInfo.isiOSAppOnMac {
            disableKeyboardResizeOnMac()
        } else if #available(iOS 17.0, *) {
            webViewLoadingObservation = webView?.observe(\.isLoading, options: [.new]) { [weak self] _, change in
                guard change.newValue == false else { return }
                DispatchQueue.main.async {
                    self?.syncContainerSize(force: true)
                }
            }
        }
    }

    override open func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if #available(iOS 17.0, *), let webView, let container = webView.superview,
           let initialWebViewBottomConstraint {
            // The keyboard guide needs a window before it can report its position.
            initialWebViewBottomConstraint.isActive = false
            self.initialWebViewBottomConstraint = nil
            let guide = container.keyboardLayoutGuide
            guide.usesBottomSafeArea = false
            // The iPhone Duo's inner screen shows the keyboard as an undocked
            // panel; without this the guide ignores it and sheets end up under it.
            guide.followsUndockedKeyboard = true
            keyboardBottomConstraint = webView.bottomAnchor.constraint(equalTo: guide.topAnchor)
            fallbackBottomConstraint = webView.bottomAnchor.constraint(equalTo: container.bottomAnchor)
            keyboardBottomConstraint?.isActive = true
            followKeyboardGuideIfUsable()
            syncContainerSize()
            if keyboardGuideObserver == nil {
                keyboardGuideObserver = NotificationCenter.default.addObserver(
                    forName: UIResponder.keyboardWillChangeFrameNotification,
                    object: nil,
                    queue: .main
                ) { [weak self] _ in
                    MainActor.assumeIsolated {
                        self?.followKeyboardGuideIfUsable()
                        self?.syncContainerSize()
                    }
                }
            }
        }
        if ProcessInfo.processInfo.isiOSAppOnMac {
            disableKeyboardResizeOnMac()
        }
    }

    override open func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        followKeyboardGuideIfUsable()
        syncContainerSize()
    }

    /// Reports the unshrunk container bounds to the web app so `--keyboard-inset`
    /// never double-counts a keyboard the WebView already shrank for (e.g. when a
    /// notification-opened sheet auto-focuses an input and shrinks the WebView
    /// before Capacitor's async `keyboardWillShow` reaches JS).
    private func syncContainerSize(force: Bool = false) {
        guard #available(iOS 17.0, *), !ProcessInfo.processInfo.isiOSAppOnMac,
              let webView, let container = webView.superview else { return }
        let width = Int(container.bounds.width.rounded())
        let height = Int(container.bounds.height.rounded())
        guard width > 0, height > 0 else { return }
        let size = CGSize(width: width, height: height)
        if !force, lastReportedContainerSize == size { return }
        lastReportedContainerSize = size
        webView.evaluateJavaScript(
            "document.documentElement.dataset.containerWidth='\(width)';document.documentElement.dataset.containerHeight='\(height)';",
            completionHandler: nil
        )
    }

    /// When the iPhone Duo moves the app between its screens (or rotates it),
    /// the keyboard layout guide can be left with an empty frame at the top of
    /// the window until a keyboard shows again. Followed then, it collapses the
    /// web view to no height and the app stays black until relaunched; the web
    /// view keeps the full height instead, and the web app lifts its sheets
    /// above a keyboard the view did not shrink for (`--keyboard-inset`).
    private func followKeyboardGuideIfUsable() {
        guard let keyboard = keyboardBottomConstraint, let fallback = fallbackBottomConstraint,
              let container = webView?.superview else { return }
        let frame = container.keyboardLayoutGuide.layoutFrame
        let maxY = container.bounds.height
        let usable = frame.width > 0 && frame.minY >= 120 && (maxY <= 0 || frame.minY <= maxY + 1)
        guard keyboard.isActive != usable else { return }
        NSLayoutConstraint.deactivate([usable ? fallback : keyboard])
        NSLayoutConstraint.activate([usable ? keyboard : fallback])
    }

    override open func capacitorDidLoad() {
        if UIDevice.current.userInterfaceIdiom == .phone {
            let script = WKUserScript(
                source: "document.documentElement.dataset.iosPhone = 'true';",
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            )
            webView?.configuration.userContentController.addUserScript(script)
        }
        // The same iPad binary runs on Apple silicon with a resizable Mac window.
        if ProcessInfo.processInfo.isiOSAppOnMac {
            // Typing predictions are the other reason UIKit docks the shortcuts
            // bar (see MacHostWebView); turning autocorrection off on every
            // field before it can take focus removes them.
            let script = WKUserScript(
                source: """
                document.documentElement.dataset.host = 'macos';
                (function () {
                  var selector = 'input, textarea, [contenteditable]';
                  var disable = function (field) {
                    if (field.getAttribute('autocorrect') !== 'off') field.setAttribute('autocorrect', 'off');
                  };
                  var sweep = function (node) {
                    if (node.nodeType !== 1) return;
                    if (node.matches(selector)) disable(node);
                    node.querySelectorAll(selector).forEach(disable);
                  };
                  new MutationObserver(function (records) {
                    records.forEach(function (record) { record.addedNodes.forEach(sweep); });
                  }).observe(document, { childList: true, subtree: true });
                })();
                """,
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            )
            webView?.configuration.userContentController.addUserScript(script)
        } else if #available(iOS 17.0, *) {
            constrainWebViewToKeyboard()
        }
        bridge?.registerPluginInstance(BiometricAuthPlugin())
        bridge?.registerPluginInstance(NativeFeaturesPlugin())
        bridge?.registerPluginInstance(NativeNavigationPlugin())
        bridge?.registerPluginInstance(NativeRefreshPlugin())
        bridge?.registerPluginInstance(VaultPasskeyPlugin())
        bridge?.registerPluginInstance(SocialAuthPlugin())
        bridge?.registerPluginInstance(SavedLoginPlugin())
        bridge?.registerPluginInstance(ReceiptScannerPlugin())
        bridge?.registerPluginInstance(VoiceInputPlugin())
    }

    @available(iOS 17.0, *)
    private func constrainWebViewToKeyboard() {
        guard let webView else { return }
        // The content can occupy just one pane of the window on iPhone Duo.
        // UIKit tracks keyboard changes in the container's own coordinates.
        let container = UIView(frame: webView.frame)
        view = container
        webView.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(webView)
        let bottom = webView.bottomAnchor.constraint(equalTo: container.bottomAnchor)
        initialWebViewBottomConstraint = bottom
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: container.topAnchor),
            webView.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            bottom,
        ])
    }

    /// On Apple silicon Mac there is no software keyboard, yet UIKit still
    /// posts keyboard frame notifications; `@capacitor/keyboard` (`resize: native`)
    /// computes a bogus height against the full Mac screen and shrinks the
    /// WebView, exposing an empty bar at the bottom of the window.
    private func disableKeyboardResizeOnMac() {
        guard let keyboardPlugin = bridge?.plugin(withName: "Keyboard") else { return }
        let nc = NotificationCenter.default
        nc.removeObserver(keyboardPlugin, name: UIResponder.keyboardWillShowNotification, object: nil)
        nc.removeObserver(keyboardPlugin, name: UIResponder.keyboardDidShowNotification, object: nil)
        nc.removeObserver(keyboardPlugin, name: UIResponder.keyboardWillHideNotification, object: nil)
        nc.removeObserver(keyboardPlugin, name: UIResponder.keyboardDidHideNotification, object: nil)
    }
}

/// On Mac the iPad binary has no software keyboard, yet UIKit still docks the
/// iPad shortcuts bar (the input assistant, 55 pt tall) along the bottom of
/// the window as soon as the user types in a web field, as it does on an iPad
/// with a hardware keyboard, covering the page with an empty grey strip.
/// UIKit shows it only when it holds shortcut buttons or typing predictions.
/// WKContentView takes its assistant item from the web view, so an item that
/// never holds any button removes the first reason.
private final class MacHostWebView: WKWebView {
    private let emptyAssistantItem = EmptyInputAssistantItem()

    override var inputAssistantItem: UITextInputAssistantItem {
        emptyAssistantItem
    }
}

/// Ignores the buttons WebKit adds for form navigation and autofill.
private final class EmptyInputAssistantItem: UITextInputAssistantItem {
    override var leadingBarButtonGroups: [UIBarButtonItemGroup] {
        get { [] }
        set {}
    }

    override var trailingBarButtonGroups: [UIBarButtonItemGroup] {
        get { [] }
        set {}
    }
}
