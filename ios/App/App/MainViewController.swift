import UIKit
import Capacitor
import WebKit

/// Registers local native plugins bundled with the iOS app, keeps the WebView
/// background adaptive to light/dark system appearance, and reports iPhone Duo
/// top-corner bar geometry (when the system status/battery cluster occupies
/// only the top-right corner) so page titles and actions can live in the top
/// strip beside it.
class MainViewController: CAPBridgeViewController {
    private struct TopCornerBarMetrics: Equatable {
        let active: Bool
        let top: Int
        let left: Int
        let right: Int
        let height: Int

        static let inactive = TopCornerBarMetrics(active: false, top: 0, left: 0, right: 0, height: 0)
    }

    private var pageBackgroundObservation: NSKeyValueObservation?
    private var webViewLoadingObservation: NSKeyValueObservation?
    private var initialWebViewBottomConstraint: NSLayoutConstraint?
    /// The web view ends at the keyboard through the keyboard layout guide.
    private var keyboardBottomConstraint: NSLayoutConstraint?
    /// Used instead while the guide reports no usable frame.
    private var fallbackBottomConstraint: NSLayoutConstraint?
    private var lastAppliedMetrics: TopCornerBarMetrics?
    private var topBarRegionObserver: UIView?
    private var keyboardGuideObserver: NSObjectProtocol?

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
        webViewLoadingObservation = webView?.observe(\.isLoading, options: [.new]) { [weak self] _, change in
            guard change.newValue == false else { return }
            DispatchQueue.main.async {
                self?.syncTopCornerBarMetrics(force: true)
            }
        }
        if ProcessInfo.processInfo.isiOSAppOnMac {
            disableKeyboardResizeOnMac()
        } else if #available(iOS 27.1, *) {
            // iOS apps running on Mac may lack the UIKit bar layout symbols.
            installTopBarRegionObserver()
            registerForTraitChanges(UITraitCollection.systemTraitsAffectingVerticalBarEdge) { (controller: MainViewController, _) in
                controller.syncTopCornerBarMetrics()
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
            if keyboardGuideObserver == nil {
                keyboardGuideObserver = NotificationCenter.default.addObserver(
                    forName: UIResponder.keyboardWillChangeFrameNotification,
                    object: nil,
                    queue: .main
                ) { [weak self] _ in
                    MainActor.assumeIsolated { self?.followKeyboardGuideIfUsable() }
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
        syncTopCornerBarMetrics()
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

    override open func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        syncTopCornerBarMetrics()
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
        bridge?.registerPluginInstance(SavedLoginPlugin())
        bridge?.registerPluginInstance(ReceiptScannerPlugin())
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

    /// Attaches a hidden, non-interactive probe view to the system top bar
    /// layout guide so Auto Layout re-runs `viewDidLayoutSubviews` whenever
    /// the top-right status/Dynamic Island cluster changes width (e.g. when a
    /// Live Activity appears or expands).
    @available(iOS 27.1, *)
    private func installTopBarRegionObserver() {
        guard topBarRegionObserver == nil else { return }
        let guide: UILayoutGuide
        if #available(iOS 27.2, *) {
            guide = view.layoutGuide(for: .bar(onEdge: UIRectEdge.top))
        } else {
            guide = view.layoutGuide(for: .bar(onEdge: UIRectEdge.top, extent: 52))
        }
        let probe = UIView()
        probe.translatesAutoresizingMaskIntoConstraints = false
        probe.isHidden = true
        probe.isUserInteractionEnabled = false
        view.addSubview(probe)
        NSLayoutConstraint.activate([
            probe.topAnchor.constraint(equalTo: guide.topAnchor),
            probe.leadingAnchor.constraint(equalTo: guide.leadingAnchor),
            probe.trailingAnchor.constraint(equalTo: guide.trailingAnchor),
            probe.bottomAnchor.constraint(equalTo: guide.bottomAnchor),
        ])
        topBarRegionObserver = probe
    }

    private func computeTopCornerBarMetrics() -> TopCornerBarMetrics {
        guard !ProcessInfo.processInfo.isiOSAppOnMac else { return .inactive }
        guard #available(iOS 27.1, *) else { return .inactive }
        guard traitCollection.verticalBarEdge == .unspecified else { return .inactive }
        let width = view.bounds.width
        guard width > 0, width < 768 else { return .inactive }

        let barInsets: UIEdgeInsets
        if #available(iOS 27.2, *) {
            barInsets = view.edgeInsets(for: .bar(onEdge: UIRectEdge.top))
        } else {
            barInsets = view.edgeInsets(for: .bar(onEdge: UIRectEdge.top, extent: 52))
        }

        let topRightOcclusions = view.reservedRegions(kind: .occlusion).filter { region in
            region.isActive
                && region.frame.minY <= 48
                && region.frame.maxY > 20
                && region.frame.maxY <= 120
                && region.frame.maxX >= width - 48
                && region.frame.minX >= 220
        }

        let occlusionRight = topRightOcclusions.map { max(0, width - $0.frame.minX) }.max() ?? 0
        let occlusionTop = topRightOcclusions.map { max(0, $0.frame.minY + $0.margins.top) }.min()
        let occlusionBottom = topRightOcclusions.map { $0.frame.maxY }.max()

        let rightInset = max(barInsets.right, occlusionRight)
        let leftInset = max(barInsets.left, 24)

        // Only activate when the top bar has a strongly asymmetric right-only
        // status cluster (iPhone Duo inner screen in portrait) with ample room
        // on the left for the page title and actions.
        let asymmetricRightCluster = (rightInset - barInsets.left) >= 80
        let availableWidth = width - leftInset - rightInset
        guard asymmetricRightCluster, availableWidth >= 260 else { return .inactive }

        let safeTop = view.safeAreaInsets.top
        let rawHeight = max(occlusionBottom ?? 0, safeTop, 64)
        let barHeight = max(64, min(88, Int(round(rawHeight))))
        let topPad = max(18, min(28, Int(round(occlusionTop ?? max(CGFloat(barHeight) - 46, 18)))))
        let rightPad = Int(ceil(rightInset)) + 8
        let leftPad = Int(ceil(leftInset))

        return TopCornerBarMetrics(
            active: true,
            top: topPad,
            left: leftPad,
            right: rightPad,
            height: barHeight
        )
    }

    private func syncTopCornerBarMetrics(force: Bool = false) {
        let metrics = computeTopCornerBarMetrics()
        guard force || metrics != lastAppliedMetrics else { return }
        lastAppliedMetrics = metrics
        let script: String
        if metrics.active {
            script = """
            (function(){
              var r = document.documentElement;
              r.dataset.topCornerBar = 'true';
              r.style.setProperty('--top-bar-top', '\(metrics.top)px');
              r.style.setProperty('--top-bar-left', '\(metrics.left)px');
              r.style.setProperty('--top-bar-right', '\(metrics.right)px');
              r.style.setProperty('--top-bar-height', '\(metrics.height)px');
            })();
            """
        } else {
            script = """
            (function(){
              var r = document.documentElement;
              delete r.dataset.topCornerBar;
              r.style.removeProperty('--top-bar-top');
              r.style.removeProperty('--top-bar-left');
              r.style.removeProperty('--top-bar-right');
              r.style.removeProperty('--top-bar-height');
            })();
            """
        }
        webView?.evaluateJavaScript(script, completionHandler: nil)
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
