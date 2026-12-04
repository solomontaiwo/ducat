import UIKit
import Capacitor

/// Native tab bar that replaces the web app's own navigation on iPhone.
///
/// UIKit decides where the bar goes:
/// - iPhone, iOS 27 and later: the Liquid Glass tab bar at the bottom, with the
///   "new movement" action as the prominent tab (its own round button beside
///   the bar). Profile stays in the page header, as in the web bar.
/// - iPhone Duo outer screen (iOS 27.1 and later): the "vertical bar" next to
///   the vertical status bar, where a web tab bar cannot go. Profile is a
///   fourth tab there, because the page header has no room for it.
/// Everywhere else (older iOS, iPad, Mac, the web and desktop builds) the web
/// app keeps its own navigation.
@available(iOS 27.0, *)
final class NativeTabBarController: UITabBarController, UITabBarControllerDelegate {
    private struct Destination {
        let identifier: String
        let path: String
        let title: String
        let symbol: String
    }

    private static let destinations = [
        Destination(identifier: "dashboard", path: "/dashboard", title: "Overview", symbol: "house"),
        Destination(identifier: "transactions", path: "/transactions", title: "Transactions", symbol: "list.bullet"),
        Destination(identifier: "analytics", path: "/analytics", title: "Insights", symbol: "chart.bar"),
    ]
    private static let profileIdentifier = "profile"
    private static let profilePath = "/profile"
    private static let addIdentifier = "add"

    /// The app's primary blue (`--primary` in main.css), for the selected tab
    /// and the tint of the prominent "+" tab.
    private static let tint = UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.312, green: 0.564, blue: 0.968, alpha: 1)
            : UIColor(red: 0.140, green: 0.387, blue: 0.920, alpha: 1)
    }

    /// The bottom tab bar is for iPhone only; on iPad the web sidebar stays.
    static var supportsBottomBar: Bool {
        UIDevice.current.userInterfaceIdiom == .phone && !ProcessInfo.processInfo.isiOSAppOnMac
    }

    /// Debug builds only: launch with `-DucatForceVerticalBar YES` to get the
    /// vertical bar layout (Profile as a tab) on any simulator.
    static var debugForcedVerticalBar: Bool {
        #if DEBUG
        return UserDefaults.standard.bool(forKey: "DucatForceVerticalBar")
            || ProcessInfo.processInfo.arguments.contains("-DucatForceVerticalBar")
        #else
        return false
        #endif
    }

    /// The Capacitor bridge: one WebView, moved into the host of the selected tab.
    private let content: UIViewController
    private var hosts: [String: UIViewController] = [:]
    private let destinationTabs: [UITab]
    private let profileTab: UITab
    private let addTab: UITab
    private var webWantsBar = false
    /// The web app shows its own sidebar (wide layout, e.g. the Duo inner
    /// screen in landscape): the native tab bar stays hidden so there is a
    /// single navigation.
    private var webUsesSidebar = false
    /// Last route path reported by the web app (or selected via the tab bar).
    private var currentPath: String?
    /// True when the profile tab opens the in-app `/profile` page rather than
    /// jumping to a public auth route (`/register` or `/verify-email`).
    private var profileIsDestination = true
    /// True while a dialog or sheet is open in the web app.
    private var modalOpen = false
    /// Localized titles sent by the web app, keyed by tab identifier.
    private var tabTitles: [String: String] = [:]
    /// Last profile SF Symbol name applied, to avoid redundant icon rebuilds.
    private var currentProfileSymbol = "gearshape"
    /// Last vertical-bar presentation mode applied to tab titles/icons.
    private var appliedVerticalBarStyling: Bool?
    /// Monotonic token so interrupted show/hide animations never hide the bar late.
    private var barTransitionToken = 0
    /// Target visibility of the native tab bar (distinct from `isTabBarHidden` while animating out).
    private var barTargetVisible = false
    /// Last observed frame of the prominent "+" button in `view` coordinates so
    /// `modalCloseButton` can morph into the exact same spot.
    private var prominentButtonFrame: CGRect?
    /// The software keyboard's frame, in screen coordinates, while it is up.
    private var keyboardScreenFrame: CGRect?
    private var keyboardObservers: [NSObjectProtocol] = []

    /// Puts the keyboard away from the vertical bar's column (iPhone Duo outer
    /// screen), where the keyboard has no key of its own to do it and covers
    /// the bar's tabs. Shown only while the keyboard is up, in the free part of
    /// the column: below the status bar, above the keyboard and the tabs.
    private lazy var keyboardDismissButton: UIButton = {
        var configuration = UIButton.Configuration.glass()
        configuration.image = UIImage(systemName: "keyboard.chevron.compact.down")
        configuration.cornerStyle = .capsule
        let button = UIButton(configuration: configuration, primaryAction: UIAction { [weak self] _ in
            self?.view.window?.endEditing(true)
        })
        button.accessibilityLabel = Self.fallbackHideKeyboardLabel
        button.showsLargeContentViewer = true
        button.largeContentTitle = button.accessibilityLabel
        button.isHidden = true
        button.alpha = 0
        return button
    }()

    /// Closes the topmost modal or sheet from the vertical bar's column (iPhone
    /// Duo outer screen), in the thumb zone where the "+" button sits while no
    /// modal is open (or directly above `keyboardDismissButton` while typing).
    private lazy var modalCloseButton: UIButton = {
        var configuration = UIButton.Configuration.glass()
        configuration.image = UIImage(
            systemName: "xmark",
            withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .semibold)
        )
        configuration.cornerStyle = .capsule
        let button = UIButton(configuration: configuration, primaryAction: UIAction { _ in
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            NativeNavigationPlugin.emit("modalCloseRequested", [:])
        })
        button.accessibilityLabel = Self.fallbackCloseLabel
        button.showsLargeContentViewer = true
        button.largeContentTitle = button.accessibilityLabel
        button.isHidden = true
        button.alpha = 0
        return button
    }()

    private static let verticalBarButtonSize: CGFloat = 44
    private static let modalCloseButtonSize: CGFloat = 50
    private static let verticalBarButtonSpacing: CGFloat = 12
    private static let verticalBarIconCanvas = CGSize(width: 26, height: 26)

    /// Used until the web app sends its own translation (it does once its
    /// navigation is on screen; the onboarding comes before that).
    private static var fallbackHideKeyboardLabel: String {
        let labels = [
            "it": "Nascondi tastiera", "de": "Tastatur ausblenden", "es": "Ocultar teclado",
            "fr": "Masquer le clavier", "nl": "Toetsenbord verbergen", "pl": "Ukryj klawiaturę",
            "pt": "Ocultar teclado", "ro": "Ascunde tastatura", "sv": "Dölj tangentbordet",
        ]
        let language = Locale.preferredLanguages.first.map { String($0.prefix(2)) } ?? "en"
        return labels[language] ?? "Hide keyboard"
    }

    private static var fallbackCloseLabel: String {
        let labels = [
            "it": "Chiudi", "de": "Schließen", "es": "Cerrar",
            "fr": "Fermer", "nl": "Sluiten", "pl": "Zamknij",
            "pt": "Fechar", "ro": "Închide", "sv": "Stäng",
        ]
        let language = Locale.preferredLanguages.first.map { String($0.prefix(2)) } ?? "en"
        return labels[language] ?? "Close"
    }

    init(content: UIViewController) {
        self.content = content
        var hosts: [String: UIViewController] = [:]
        destinationTabs = Self.destinations.map { destination -> UITab in
            let host = UIViewController()
            host.view.backgroundColor = .systemBackground
            hosts[destination.identifier] = host
            return UITab(
                title: destination.title,
                image: UIImage(systemName: destination.symbol),
                identifier: destination.identifier
            ) { _ in host }
        }
        // Profile is selectable in the vertical bar when signed in; Add is never
        // selected (tapping it asks the web app to open the form).
        let profileHost = UIViewController()
        profileHost.view.backgroundColor = .systemBackground
        hosts[Self.profileIdentifier] = profileHost
        profileTab = UITab(title: "Profile and settings", image: UIImage(systemName: "gearshape"), identifier: Self.profileIdentifier) { _ in profileHost }
        let addHost = UIViewController()
        addTab = UITab(title: "Add", image: UIImage(systemName: "plus"), identifier: Self.addIdentifier) { _ in addHost }
        self.hosts = hosts
        super.init(nibName: nil, bundle: nil)
        self.tabs = destinationTabs + [addTab]
        self.selectedTab = destinationTabs.first
        self.prominentTabIdentifier = Self.addIdentifier
        self.tabBarMinimizeBehavior = .never
        self.delegate = self
        self.isTabBarHidden = true
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        view.tintColor = Self.tint
        attachContentToSelectedTab()
        view.addSubview(keyboardDismissButton)
        view.addSubview(modalCloseButton)
        observeKeyboard()
        if #available(iOS 27.1, *) {
            registerForTraitChanges(UITraitCollection.systemTraitsAffectingVerticalBarEdge) { (controller: NativeTabBarController, _) in
                controller.refreshVisibility()
            }
        }
        refreshVisibility()
    }

    deinit {
        keyboardObservers.forEach(NotificationCenter.default.removeObserver)
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        attachContentToSelectedTab()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        // Defensive: the web app must always be on screen inside a tab host.
        if content.viewIfLoaded?.window == nil { attachContentToSelectedTab() }
        layoutVerticalBarButtons(animated: false)
    }

    private func attachContentToSelectedTab() {
        let identifier = selectedTab?.identifier ?? Self.destinations[0].identifier
        if let host = hosts[identifier] ?? hosts[Self.destinations[0].identifier] {
            attachContent(to: host)
        }
    }

    // MARK: - Web app state

    var hasVerticalBar: Bool {
        if #available(iOS 27.1, *), traitCollection.verticalBarEdge != .unspecified { return true }
        return Self.debugForcedVerticalBar
    }

    /// Whether this bar replaces the web one: always on iPhone, elsewhere only
    /// while the system offers a vertical bar.
    private var replacesWebNavigation: Bool { Self.supportsBottomBar || hasVerticalBar }

    /// Applies the state sent by the web app: whether its navigation is showing
    /// (signed in or demo, no modal open), whether a modal is open, the current
    /// page, whether a movement can be added, and the translated labels.
    func apply(visible: Bool, modalOpen: Bool, path: String?, addEnabled: Bool, sidebar: Bool, profileMode: String, labels: [String: String]) {
        for tab in destinationTabs + [profileTab, addTab] {
            if let label = labels[tab.identifier], !label.isEmpty {
                tabTitles[tab.identifier] = label
            }
        }
        addTab.isEnabled = addEnabled
        if let label = labels["hideKeyboard"], !label.isEmpty {
            keyboardDismissButton.accessibilityLabel = label
            keyboardDismissButton.largeContentTitle = label
        }
        if let label = labels["close"], !label.isEmpty {
            modalCloseButton.accessibilityLabel = label
            modalCloseButton.largeContentTitle = label
        }
        let profileSymbol: String
        switch profileMode {
        case "register": profileSymbol = "person.badge.plus"
        case "verifyEmail": profileSymbol = "envelope"
        default: profileSymbol = "gearshape"
        }
        let symbolChanged = profileSymbol != currentProfileSymbol
        currentProfileSymbol = profileSymbol
        if let path { currentPath = path }
        profileIsDestination = profileMode == "account"
        self.modalOpen = modalOpen
        webWantsBar = visible
        webUsesSidebar = sidebar
        refreshVisibility(forceTabStyling: symbolChanged)
    }

    private func refreshVisibility(forceTabStyling: Bool = false) {
        refreshTabs()
        applyTabStyling(force: forceTabStyling)
        syncSelection()
        let show = replacesWebNavigation && webWantsBar && !webUsesSidebar
        setBarVisible(show, animated: viewIfLoaded?.window != nil)
        layoutVerticalBarButtons(animated: viewIfLoaded?.window != nil)
        NativeNavigationPlugin.updateAvailability(replacesWebNavigation, profileNavigation: hasVerticalBar)
    }

    /// Keeps vertical-bar tab slots and selection platters uniform: UIKit's
    /// vertical bar hides titles visually yet still skews platter height by
    /// title length and icon bounding box. On the vertical bar, use identical
    /// square icon canvases and empty visible titles (preserving VoiceOver
    /// accessibility labels); on the bottom bar, keep full titles and native
    /// SF Symbols.
    private func applyTabStyling(force: Bool) {
        let vertical = hasVerticalBar
        let modeChanged = appliedVerticalBarStyling != vertical
        appliedVerticalBarStyling = vertical

        let allTabs: [(tab: UITab, defaultTitle: String, symbol: String, isSelectable: Bool)] =
            zip(Self.destinations, destinationTabs).map { ($1, $0.title, $0.symbol, true) }
            + [(profileTab, "Profile and settings", currentProfileSymbol, true)]
            + [(addTab, "Add", "plus", false)]

        for item in allTabs {
            let resolvedTitle = tabTitles[item.tab.identifier] ?? item.defaultTitle
            let desiredTitle = (vertical && item.isSelectable) ? "" : resolvedTitle
            if item.tab.title != desiredTitle {
                item.tab.title = desiredTitle
            }
            if item.tab.accessibilityLabel != resolvedTitle {
                item.tab.accessibilityLabel = resolvedTitle
            }
            if modeChanged || force || item.tab.image == nil {
                if vertical && item.isSelectable {
                    item.tab.image = Self.verticalBarIcon(named: item.symbol)
                } else {
                    item.tab.image = UIImage(systemName: item.symbol)
                }
            }
        }
    }

    /// Renders an SF Symbol centred on a fixed square template canvas so every
    /// vertical-bar tab shares the exact same intrinsic image size and visual weight.
    private static func verticalBarIcon(named symbol: String) -> UIImage? {
        let filledSymbol: String
        let weight: UIImage.SymbolWeight
        switch symbol {
        case "house":
            filledSymbol = "house.fill"
            weight = .medium
        case "chart.bar":
            filledSymbol = "chart.bar.fill"
            weight = .medium
        case "gearshape":
            filledSymbol = "gearshape.fill"
            weight = .medium
        case "list.bullet":
            filledSymbol = "list.bullet"
            weight = .semibold
        default:
            filledSymbol = symbol
            weight = .medium
        }
        let config = UIImage.SymbolConfiguration(pointSize: 19, weight: weight, scale: .medium)
        guard let glyph = (UIImage(systemName: filledSymbol, withConfiguration: config)
            ?? UIImage(systemName: symbol, withConfiguration: config))?.withTintColor(.black, renderingMode: .alwaysOriginal) else {
            return UIImage(systemName: symbol)
        }
        let canvas = verticalBarIconCanvas
        let format = UIGraphicsImageRendererFormat()
        format.opaque = false
        let image = UIGraphicsImageRenderer(size: canvas, format: format).image { _ in
            let maxSide = max(glyph.size.width, glyph.size.height)
            let scale = maxSide > canvas.width - 2 ? (canvas.width - 2) / maxSide : 1
            let drawSize = CGSize(width: glyph.size.width * scale, height: glyph.size.height * scale)
            let origin = CGPoint(x: (canvas.width - drawSize.width) / 2, y: (canvas.height - drawSize.height) / 2)
            glyph.draw(in: CGRect(origin: origin, size: drawSize))
        }
        return image.withRenderingMode(.alwaysTemplate)
    }

    /// Direct subviews that belong to the tab bar chrome (never the content
    /// host hierarchy or our floating vertical-bar buttons).
    private func barChromeViews() -> [UIView] {
        let contentView = content.viewIfLoaded
        return view.subviews.filter { subview in
            guard subview !== keyboardDismissButton, subview !== modalCloseButton else { return false }
            if let contentView, contentView === subview || contentView.isDescendant(of: subview) { return false }
            return true
        }
    }

    /// Animates the vertical bar in and out smoothly with spring physics rather
    /// than snapping in a single frame when modals open or close.
    private func setBarVisible(_ show: Bool, animated: Bool) {
        guard show != barTargetVisible || isTabBarHidden == show else { return }
        barTargetVisible = show
        barTransitionToken += 1
        let token = barTransitionToken

        guard hasVerticalBar, animated, !UIAccessibility.isReduceMotionEnabled else {
            barChromeViews().forEach {
                $0.alpha = 1
                $0.transform = .identity
            }
            if isTabBarHidden == show {
                setTabBarHidden(!show, animated: animated && !hasVerticalBar)
            }
            return
        }

        let slideX: CGFloat = isVerticalBarOnRight() ? 14 : -14
        let hiddenTransform = CGAffineTransform(translationX: slideX, y: 0)

        if show {
            let wasHidden = isTabBarHidden
            if wasHidden {
                setTabBarHidden(false, animated: false)
                view.layoutIfNeeded()
            }
            let chrome = barChromeViews()
            if wasHidden {
                chrome.forEach {
                    $0.alpha = 0
                    $0.transform = hiddenTransform
                }
            }
            UIView.animate(
                withDuration: 0.34,
                delay: 0.04,
                usingSpringWithDamping: 0.86,
                initialSpringVelocity: 0.2,
                options: [.beginFromCurrentState, .allowUserInteraction]
            ) {
                chrome.forEach {
                    $0.alpha = 1
                    $0.transform = .identity
                }
            }
        } else {
            guard !isTabBarHidden else { return }
            captureProminentButtonFrame()
            let chrome = barChromeViews()
            UIView.animate(
                withDuration: 0.2,
                delay: 0,
                options: [.beginFromCurrentState, .curveEaseIn, .allowUserInteraction],
                animations: {
                    chrome.forEach {
                        $0.alpha = 0
                        $0.transform = hiddenTransform
                    }
                },
                completion: { [weak self] _ in
                    guard let self, self.barTransitionToken == token, !self.barTargetVisible else { return }
                    self.setTabBarHidden(true, animated: false)
                    chrome.forEach {
                        $0.alpha = 1
                        $0.transform = .identity
                    }
                }
            )
        }
    }

    /// Captures the frame of the bottom-most prominent control ("+") in the
    /// vertical bar column while the bar is at rest on screen, so
    /// `modalCloseButton` appears at the exact same pixel coordinates.
    private func captureProminentButtonFrame() {
        guard let column = verticalBarColumn() else { return }
        let chrome = barChromeViews()
        guard chrome.allSatisfy({ $0.transform.isIdentity && $0.alpha > 0.99 }) else { return }
        var best: CGRect?
        func visit(_ subview: UIView) {
            guard subview !== content.view, subview !== keyboardDismissButton, subview !== modalCloseButton,
                  !subview.isHidden, subview.alpha > 0.01 else { return }
            let frame = view.convert(subview.bounds, from: subview)
            let isButtonSized = frame.width >= 44 && frame.width <= 60 && frame.height >= 44 && frame.height <= 60
                && abs(frame.width - frame.height) <= 4
            let insideColumn = frame.minX >= column.minX && frame.maxX <= column.maxX - 6
            if isButtonSized, insideColumn, frame.minY > view.bounds.midY,
               subview.isUserInteractionEnabled {
                if best == nil || frame.maxY > best!.maxY {
                    best = frame
                }
            }
            subview.subviews.forEach(visit)
        }
        chrome.forEach(visit)
        if let best { prominentButtonFrame = best }
    }

    private func syncSelection() {
        let target: UITab?
        if let path = currentPath, let destination = Self.destinations.first(where: { $0.path == path }) {
            target = destinationTabs.first { $0.identifier == destination.identifier }
        } else if currentPath == Self.profilePath, hasVerticalBar, profileIsDestination {
            target = profileTab
        } else {
            target = nil
        }
        guard let target, selectedTab?.identifier != target.identifier,
              let host = hosts[target.identifier] else { return }
        // Programmatic selection does not call the delegate, so the web app
        // is not asked to navigate again.
        selectedTab = target
        attachContent(to: host)
    }

    /// Profile is a tab only in the vertical bar; at the bottom it stays in the header.
    private func refreshTabs() {
        let selectable = destinationTabs + (hasVerticalBar ? [profileTab] : [])
        let wanted = selectable + [addTab]
        guard tabs.map(\.identifier) != wanted.map(\.identifier) else { return }
        let selected = selectedTab?.identifier
        setTabs(wanted, animated: false)
        if let selected, let tab = selectable.first(where: { $0.identifier == selected }) {
            selectedTab = tab
        } else if selectedTab == nil || selectedTab?.identifier == Self.addIdentifier {
            selectedTab = destinationTabs.first
        }
        attachContentToSelectedTab()
    }

    // MARK: - Keyboard

    private func observeKeyboard() {
        let center = NotificationCenter.default
        keyboardObservers = [
            center.addObserver(forName: UIResponder.keyboardWillChangeFrameNotification, object: nil, queue: .main) { [weak self] note in
                let frame = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue
                MainActor.assumeIsolated { self?.keyboardFrameChanged(frame) }
            },
            center.addObserver(forName: UIResponder.keyboardWillHideNotification, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.keyboardFrameChanged(nil) }
            },
        ]
    }

    private func keyboardFrameChanged(_ frame: CGRect?) {
        keyboardScreenFrame = frame
        layoutVerticalBarButtons(animated: true)
    }

    /// The part of the screen the keyboard covers, in this view's coordinates.
    private var keyboardFrameInView: CGRect? {
        guard let frame = keyboardScreenFrame, let screen = view.window?.screen else { return nil }
        let local = view.convert(frame, from: screen.coordinateSpace).intersection(view.bounds)
        return local.isNull || local.height < 1 ? nil : local
    }

    /// Lowest point of the status bar items drawn in the vertical bar's column.
    private func statusBarBottom(inColumn column: CGRect) -> CGFloat {
        var bottom = view.safeAreaInsets.top
        if let frame = view.window?.windowScene?.statusBarManager?.statusBarFrame {
            let local = view.convert(frame, from: nil)
            if local.intersects(column) { bottom = max(bottom, local.maxY) }
        }
        if #available(iOS 27.1, *) {
            for region in view.reservedRegions(kind: .occlusion)
            where region.isActive && region.frame.intersects(column) && region.frame.midY < view.bounds.midY {
                bottom = max(bottom, region.frame.maxY)
            }
        }
        return bottom
    }

    /// Top of the tabs drawn in the column. The bar's own view spans the whole
    /// column, so this looks at what is actually visible there instead: every
    /// view outside the web app that is shorter than the column.
    private func topOfBarControls(in column: CGRect) -> CGFloat? {
        var top: CGFloat?
        func visit(_ subview: UIView) {
            guard subview !== content.view, subview !== keyboardDismissButton, subview !== modalCloseButton,
                  !subview.isHidden, subview.alpha > 0.01 else { return }
            let frame = view.convert(subview.bounds, from: subview)
            if frame.width > 0, frame.height > 0, frame.height < column.height * 0.8, frame.intersects(column) {
                top = min(top ?? frame.minY, frame.minY)
            }
            subview.subviews.forEach(visit)
        }
        view.subviews.forEach(visit)
        return top
    }

    private func applyFloatingButton(_ button: UIButton, frame: CGRect?, animated: Bool, rotateMorph: Bool = false) {
        let show = frame != nil
        let shouldAnimate = animated && !UIAccessibility.isReduceMotionEnabled
        if show { view.bringSubviewToFront(button) }

        let targetBounds = frame.map { CGRect(origin: .zero, size: $0.size) }
        let targetCenter = frame.map { CGPoint(x: $0.midX, y: $0.midY) }
        let geometryChanged = (targetBounds != nil && button.bounds != targetBounds)
            || (targetCenter != nil && button.center != targetCenter)
        let visibilityChanged = show == button.isHidden || button.alpha != (show ? 1 : 0)
        guard geometryChanged || visibilityChanged else { return }

        let enterTransform = rotateMorph
            ? CGAffineTransform(rotationAngle: -.pi / 4).scaledBy(x: 0.55, y: 0.55)
            : CGAffineTransform(scaleX: 0.6, y: 0.6)
        let exitTransform = rotateMorph
            ? CGAffineTransform(rotationAngle: .pi / 5).scaledBy(x: 0.6, y: 0.6)
            : CGAffineTransform(scaleX: 0.65, y: 0.65)

        if show && button.isHidden, let targetBounds, let targetCenter {
            // Position before springing in so it never flies in from the origin.
            button.transform = .identity
            button.bounds = targetBounds
            button.center = targetCenter
            if shouldAnimate { button.transform = enterTransform }
            button.alpha = 0
            button.isHidden = false
        }

        let changes = {
            if let targetBounds, let targetCenter {
                button.bounds = targetBounds
                button.center = targetCenter
            }
            button.transform = show ? .identity : (shouldAnimate ? exitTransform : .identity)
            button.alpha = show ? 1 : 0
        }
        // A fade-out interrupted by a fade-in must not hide the button after all.
        let done: (Bool) -> Void = { _ in
            if button.alpha == 0 {
                button.isHidden = true
                button.transform = .identity
            }
        }
        if shouldAnimate {
            if show {
                UIView.animate(
                    withDuration: 0.36,
                    delay: rotateMorph ? 0.05 : 0,
                    usingSpringWithDamping: 0.8,
                    initialSpringVelocity: 0.3,
                    options: [.beginFromCurrentState, .allowUserInteraction],
                    animations: changes,
                    completion: done
                )
            } else {
                UIView.animate(
                    withDuration: 0.18,
                    delay: 0,
                    options: [.beginFromCurrentState, .curveEaseIn, .allowUserInteraction],
                    animations: changes,
                    completion: done
                )
            }
        } else {
            changes()
            done(true)
        }
    }

    private func layoutVerticalBarButtons(animated: Bool) {
        if barTargetVisible && !isTabBarHidden {
            captureProminentButtonFrame()
        }
        let column = verticalBarColumn()
        let keyboardFrame = column.flatMap { keyboardDismissButtonFrame(in: $0) }
        let closeFrame = column.flatMap { modalCloseButtonFrame(in: $0, keyboardButtonFrame: keyboardFrame) }
        applyFloatingButton(keyboardDismissButton, frame: keyboardFrame, animated: animated, rotateMorph: false)
        applyFloatingButton(modalCloseButton, frame: closeFrame, animated: animated, rotateMorph: true)
    }

    private func isVerticalBarOnRight() -> Bool {
        let insets = view.safeAreaInsets
        if #available(iOS 27.1, *), traitCollection.verticalBarEdge != .unspecified {
            let isRTL = traitCollection.layoutDirection == .rightToLeft
            return (traitCollection.verticalBarEdge == .trailing) != isRTL
        }
        return insets.right >= insets.left
    }

    private func verticalBarColumn() -> CGRect? {
        guard hasVerticalBar else { return nil }
        let insets = view.safeAreaInsets
        let onRight = isVerticalBarOnRight()
        let columnWidth = onRight ? insets.right : insets.left
        guard columnWidth >= Self.verticalBarButtonSize else { return nil }
        return CGRect(x: onRight ? view.bounds.maxX - columnWidth : 0, y: 0, width: columnWidth, height: view.bounds.height)
    }

    private func verticalBarCenterX(in column: CGRect) -> CGFloat {
        if let prominent = prominentButtonFrame, column.contains(CGPoint(x: prominent.midX, y: column.midY)) {
            return prominent.midX
        }
        return column.midX
    }

    /// Where the keyboard-dismiss button goes, or nil when there is no room for
    /// it that is free of every other control.
    private func keyboardDismissButtonFrame(in column: CGRect) -> CGRect? {
        guard let keyboard = keyboardFrameInView else { return nil }
        let size = Self.verticalBarButtonSize
        let spacing = Self.verticalBarButtonSpacing
        var bottom = keyboard.minY - spacing
        if barTargetVisible && !isTabBarHidden, let barTop = topOfBarControls(in: column) {
            bottom = min(bottom, barTop - spacing)
        }
        let top = bottom - size
        guard top >= statusBarBottom(inColumn: column) + spacing else { return nil }
        let centerX = verticalBarCenterX(in: column)
        return CGRect(x: centerX - size / 2, y: top, width: size, height: size)
    }

    /// Where the modal-close button goes while a modal or sheet is open: at the
    /// exact position of the prominent "+" button (in the thumb zone) or
    /// stacked directly above `keyboardDismissButton` while the keyboard is up.
    private func modalCloseButtonFrame(in column: CGRect, keyboardButtonFrame: CGRect?) -> CGRect? {
        guard modalOpen else { return nil }
        let spacing: CGFloat = keyboardButtonFrame != nil ? 8 : Self.verticalBarButtonSpacing
        let statusTop = statusBarBottom(inColumn: column) + spacing
        let centerX = verticalBarCenterX(in: column)

        if keyboardButtonFrame == nil && keyboardFrameInView == nil,
           let prominent = prominentButtonFrame,
           prominent.minY >= statusTop,
           !(barTargetVisible && !isTabBarHidden) {
            let size = prominent.width
            return CGRect(x: prominent.midX - size / 2, y: prominent.midY - size / 2, width: size, height: size)
        }

        let size: CGFloat = keyboardButtonFrame != nil ? Self.verticalBarButtonSize : Self.modalCloseButtonSize
        var bottom: CGFloat
        if let keyboardButtonFrame {
            bottom = keyboardButtonFrame.minY - spacing
        } else if let keyboard = keyboardFrameInView {
            bottom = keyboard.minY - spacing
        } else {
            bottom = view.bounds.height - max(view.safeAreaInsets.bottom, 14)
        }
        if barTargetVisible && !isTabBarHidden, let barTop = topOfBarControls(in: column) {
            bottom = min(bottom, barTop - spacing)
        }
        let top = bottom - size
        guard top >= statusTop else { return nil }
        return CGRect(x: centerX - size / 2, y: top, width: size, height: size)
    }

    // MARK: - Tab selection

    func tabBarController(_ tabBarController: UITabBarController, shouldSelectTab tab: UITab) -> Bool {
        if tab.identifier == Self.addIdentifier {
            NativeNavigationPlugin.emit("addRequested", [:])
            return false
        }
        if tab.identifier == Self.profileIdentifier {
            if !profileIsDestination {
                NativeNavigationPlugin.emit("profileRequested", [:])
                return false
            }
            if tab.identifier == selectedTab?.identifier {
                NativeNavigationPlugin.emit("profileRequested", [:])
            }
            return true
        }
        if tab.identifier == selectedTab?.identifier,
           let destination = Self.destinations.first(where: { $0.identifier == tab.identifier }) {
            NativeNavigationPlugin.emit("tabSelected", ["path": destination.path, "reselected": true])
        }
        return true
    }

    func tabBarController(_ tabBarController: UITabBarController, didSelectTab selectedTab: UITab, previousTab: UITab?) {
        if selectedTab.identifier == Self.profileIdentifier, let host = hosts[Self.profileIdentifier] {
            currentPath = Self.profilePath
            attachContent(to: host)
            NativeNavigationPlugin.emit("profileRequested", [:])
            return
        }
        guard let destination = Self.destinations.first(where: { $0.identifier == selectedTab.identifier }),
              let host = hosts[destination.identifier] else { return }
        currentPath = destination.path
        attachContent(to: host)
        NativeNavigationPlugin.emit("tabSelected", ["path": destination.path])
    }

    /// Moves the WebView's view controller into the given tab host, so every
    /// tab shows the same web app without reloading it.
    private func attachContent(to host: UIViewController) {
        if content.parent === host {
            if content.view.superview !== host.view {
                content.view.frame = host.view.bounds
                host.view.addSubview(content.view)
            }
            return
        }
        if content.parent != nil {
            content.willMove(toParent: nil)
            content.view.removeFromSuperview()
            content.removeFromParent()
        }
        host.addChild(content)
        content.view.frame = host.view.bounds
        content.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        host.view.addSubview(content.view)
        content.didMove(toParent: host)
    }
}

/// Bridge between the native tab bar and the web app.
///
/// JavaScript calls `getState` and `update`; the plugin sends `stateChanged`
/// (`{ available, profileNavigation }`), `tabSelected` (`{ path }`),
/// `profileRequested`, `addRequested`, and `modalCloseRequested`.
@objc(NativeNavigationPlugin)
public class NativeNavigationPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeNavigationPlugin"
    public let jsName = "NativeNavigation"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getState", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
    ]

    private static weak var sharedInstance: NativeNavigationPlugin?
    /// The installed `NativeTabBarController`, typed loosely because the
    /// class only exists on iOS 27 and later.
    static weak var controller: UIViewController?
    private static var available = false
    private static var profileNavigation = false

    override public func load() {
        Self.sharedInstance = self
    }

    static func emit(_ event: String, _ data: [String: Any]) {
        DispatchQueue.main.async {
            sharedInstance?.notifyListeners(event, data: data)
        }
    }

    static func updateAvailability(_ value: Bool, profileNavigation profile: Bool) {
        guard available != value || profileNavigation != profile else { return }
        available = value
        profileNavigation = profile
        emit("stateChanged", ["available": value, "profileNavigation": profile])
    }

    @objc func getState(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["available": Self.available, "profileNavigation": Self.profileNavigation])
        }
    }

    @objc func update(_ call: CAPPluginCall) {
        let visible = call.getBool("visible") ?? false
        let modalOpen = call.getBool("modalOpen") ?? false
        let path = call.getString("path")
        let addEnabled = call.getBool("addEnabled") ?? true
        let sidebar = call.getString("layout") == "sidebar"
        let profileMode = call.getString("profileMode") ?? "account"
        let labels = (call.getObject("labels") ?? [:]).compactMapValues { $0 as? String }
        DispatchQueue.main.async {
            if #available(iOS 27.0, *), let controller = Self.controller as? NativeTabBarController {
                controller.apply(visible: visible, modalOpen: modalOpen, path: path, addEnabled: addEnabled, sidebar: sidebar, profileMode: profileMode, labels: labels)
            }
            call.resolve()
        }
    }
}
