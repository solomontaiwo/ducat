import UIKit
import Capacitor

/// Native tab bar that replaces the web app's own navigation on iPhone.
///
/// UIKit decides where the bar goes:
/// - Standard iPhone (iOS 27+): the Liquid Glass tab bar at the bottom with
///   4 sections (Overview, Transactions, Insights, Plan) + prominent "+".
///   Profile stays in the page header.
/// - iPhone Duo outer screen (466×678, iOS 27.1+): the vertical bar next to
///   the vertical status bar with the 3 core tabs + Profile + prominent "+".
/// - iPhone Duo inner screen (669×951 portrait / 951×669 landscape): 4 app
///   sections (Overview, Transactions, Insights, Plan) + prominent "+" (= 5
///   total slots, fitting cleanly alongside 2 Live Activities with no More tab)
///   in the vertical bar (landscape) or bottom bar (portrait). Profile is not
///   a tab: with the vertical bar it is a floating avatar above the tabs, when
///   the column has room for it (Live Activities take some); otherwise, and
///   with the bottom bar, it stays in the page header.
/// Everywhere else (older iOS, iPad, Mac, the web and desktop builds) the web
/// app keeps its own navigation.
@available(iOS 27.0, *)
final class NativeTabBarController: UITabBarController, UITabBarControllerDelegate, UIGestureRecognizerDelegate {
    private struct Destination {
        let identifier: String
        let path: String
        let title: String
        let symbol: String
    }

    private static let coreDestinations = [
        Destination(identifier: "dashboard", path: "/dashboard", title: "Overview", symbol: "house"),
        Destination(identifier: "transactions", path: "/transactions", title: "Transactions", symbol: "list.bullet"),
        Destination(identifier: "analytics", path: "/analytics", title: "Insights", symbol: "chart.bar"),
    ]
    private static let planningDestinations = [
        Destination(identifier: "plan", path: "/plan", title: "Plan", symbol: "target"),
    ]
    private static let allDestinations = coreDestinations + planningDestinations
    /// The sections of the Plan page: the Plan tab stays selected on each.
    private static let planPaths: Set<String> = ["/recurring", "/budgets", "/goals", "/subscriptions"]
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
    private var destinationTabs: [UITab]
    private var profileTab: UITab
    private var addTab: UITab
    private var addEnabled = true
    private var webWantsBar = false
    /// The web app shows its own sidebar (wide layout on iPad/Mac/older builds):
    /// the native tab bar stays hidden so there is a single navigation.
    private var webUsesSidebar = false
    /// Last route path reported by the web app (or selected via the tab bar).
    private var currentPath: String?
    /// True when the profile tab opens the in-app `/profile` page rather than
    /// jumping to a public auth route (`/register` or `/verify-email`).
    private var profileIsDestination = true
    /// True while a dialog or sheet is open in the web app.
    private var modalOpen = false
    /// The receipt scan offered by the topmost dialog (the new-transaction
    /// form), or nil when that dialog has none.
    private var receipt: ReceiptAction?
    /// Localized titles sent by the web app, keyed by tab identifier.
    private var tabTitles: [String: String] = [:]
    /// Last profile SF Symbol name applied, to avoid redundant icon rebuilds.
    private var currentProfileSymbol = "gearshape"
    /// Last vertical-bar presentation mode applied to tab titles/icons.
    private var appliedVerticalBarStyling: Bool?
    /// Last inner-screen (all 5 sections) mode applied to the tab list.
    private var appliedAllSections: Bool?
    /// True while `refreshTabs` swaps `UITab` instances so UIKit's intermediate
    /// selection callback never navigates the web app back to the first tab.
    private var isRebuildingTabs = false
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

    /// Scans a receipt from the vertical bar (iPhone Duo), above the close
    /// button, so the transaction form does not give up a row for it.
    private lazy var receiptButton: UIButton = {
        let button = UIButton(configuration: Self.receiptConfiguration(), primaryAction: nil)
        button.showsLargeContentViewer = true
        button.isHidden = true
        button.alpha = 0
        return button
    }()

    private static func receiptConfiguration() -> UIButton.Configuration {
        var configuration = UIButton.Configuration.glass()
        configuration.image = UIImage(
            systemName: "doc.viewfinder",
            withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .semibold)
        )
        configuration.cornerStyle = .capsule
        return configuration
    }

    /// Profile on the inner screen's vertical bar: a floating avatar above the
    /// tabs rather than a tab, so it takes none of the bar's slots.
    private lazy var profileButton: UIButton = {
        let button = UIButton(configuration: .glass(), primaryAction: UIAction { _ in
            NativeNavigationPlugin.emit("profileRequested", [:])
        })
        button.showsLargeContentViewer = true
        button.isHidden = true
        button.alpha = 0
        return button
    }()
    /// The account's initial, nil in the local mode.
    private var profileInitial: String?
    private var profileMode = "account"
    /// Whether the column has room for `profileButton`. It keeps its value while
    /// the bar steps aside for a sheet or the keyboard, so the web header does
    /// not bring its own avatar back in the meantime.
    private var profileButtonFits = false

    private func updateProfileButton() {
        let selected = profileMode == "account" && currentPath == Self.profilePath
        var configuration = UIButton.Configuration.glass()
        configuration.cornerStyle = .capsule
        configuration.contentInsets = .zero
        configuration.image = avatarImage(selected: selected)
        profileButton.configuration = configuration
        profileButton.accessibilityLabel = tabTitles[Self.profileIdentifier] ?? "Profile and settings"
        profileButton.largeContentTitle = profileButton.accessibilityLabel
        profileButton.accessibilityTraits = selected ? [.button, .selected] : .button
    }

    /// The same circle as the web header's: initial, gear (local mode) or
    /// envelope (email to confirm). Ringed while the profile page is open.
    private func avatarImage(selected: Bool) -> UIImage {
        let side: CGFloat = 36
        let dark = traitCollection.userInterfaceStyle == .dark
        // `--accent` and `--accent-foreground` in tokens.css.
        let fill = dark
            ? UIColor(red: 0.090, green: 0.147, blue: 0.270, alpha: 1)
            : UIColor(red: 0.924, green: 0.947, blue: 0.996, alpha: 1)
        let ink = dark
            ? UIColor(red: 0.580, green: 0.733, blue: 0.980, alpha: 1)
            : UIColor(red: 0.096, green: 0.258, blue: 0.704, alpha: 1)
        let tint = Self.tint.resolvedColor(with: traitCollection)
        return UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { _ in
            let circle = CGRect(x: 0, y: 0, width: side, height: side)
            fill.setFill()
            UIBezierPath(ovalIn: circle).fill()
            if selected {
                tint.setStroke()
                let ring = UIBezierPath(ovalIn: circle.insetBy(dx: 1, dy: 1))
                ring.lineWidth = 2
                ring.stroke()
            }
            if profileMode == "account", let initial = profileInitial {
                let attributes: [NSAttributedString.Key: Any] = [
                    .font: UIFont.systemFont(ofSize: 16, weight: .bold), .foregroundColor: ink,
                ]
                let size = initial.size(withAttributes: attributes)
                initial.draw(at: CGPoint(x: (side - size.width) / 2, y: (side - size.height) / 2), withAttributes: attributes)
            } else {
                let symbol = profileMode == "account" ? "gearshape" : "envelope"
                let glyph = UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .semibold))?
                    .withTintColor(ink, renderingMode: .alwaysOriginal)
                if let glyph {
                    glyph.draw(at: CGPoint(x: (side - glyph.size.width) / 2, y: (side - glyph.size.height) / 2))
                }
            }
        }.withRenderingMode(.alwaysOriginal)
    }

    /// Directly above the tabs, at the close button's size or a smaller one, or
    /// nil when the status bar and Live Activities leave no room for either.
    private func profileButtonFrame(in column: CGRect, barTop: CGFloat) -> CGRect? {
        let spacing = Self.verticalBarButtonSpacing
        let bottom = barTop - spacing
        let room = bottom - statusBarBottom(inColumn: column) - spacing
        guard let size = [Self.modalCloseButtonSize, Self.verticalBarButtonSize].first(where: { $0 <= room }) else { return nil }
        let centerX = verticalBarCenterX(in: column)
        return CGRect(x: centerX - size / 2, y: bottom - size, width: size, height: size)
    }

    private func layoutProfileButton(in column: CGRect?, animated: Bool) {
        var frame: CGRect?
        var fits = profileButtonFits
        if let column, supportsAllSections, !webUsesSidebar {
            // Measured only with the tabs at rest on screen.
            if barTargetVisible, !isTabBarHidden, !modalOpen, keyboardFrameInView == nil,
               let barTop = topOfBarControls(in: column) {
                frame = profileButtonFrame(in: column, barTop: barTop)
                fits = frame != nil
            }
        } else {
            fits = false
        }
        applyFloatingButton(profileButton, frame: frame, animated: animated)
        if fits != profileButtonFits {
            profileButtonFits = fits
            publishAvailability()
        }
    }

    /// The column's floating buttons, which are not part of the tab bar chrome.
    private func isFloatingButton(_ view: UIView) -> Bool {
        view === keyboardDismissButton || view === modalCloseButton || view === receiptButton || view === profileButton
    }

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
        destinationTabs = Self.coreDestinations.map { destination -> UITab in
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
        prominentTabIdentifier = Self.addIdentifier
        let addLongPress = UILongPressGestureRecognizer(target: self, action: #selector(handleAddLongPress(_:)))
        addLongPress.minimumPressDuration = 0.45
        addLongPress.delegate = self
        view.addGestureRecognizer(addLongPress)
        view.addSubview(keyboardDismissButton)
        view.addSubview(modalCloseButton)
        view.addSubview(receiptButton)
        view.addSubview(profileButton)
        registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (controller: NativeTabBarController, _) in
            controller.updateProfileButton()
        }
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
        // Unfolding from the outer screen (466×678) to the inner screen in
        // landscape (951×669) keeps `verticalBarEdge` unchanged while changing
        // bounds: re-evaluate the outer (Profile) vs inner (Plan) tab set when
        // screen size crosses the inner-screen threshold.
        if !isRebuildingTabs,
           (appliedAllSections != supportsAllSections || appliedVerticalBarStyling != hasVerticalBar) {
            refreshVisibility()
        }
        // Defensive: the web app must always be on screen inside a tab host.
        if content.viewIfLoaded?.window == nil { attachContentToSelectedTab() }
        layoutVerticalBarButtons(animated: false)
    }

    private func attachContentToSelectedTab() {
        let fallbackId = Self.coreDestinations[0].identifier
        let identifier = selectedTab?.identifier ?? fallbackId
        if let host = hosts[identifier] ?? hosts[fallbackId] {
            attachContent(to: host)
        }
    }

    // MARK: - Web app state

    var hasVerticalBar: Bool {
        if #available(iOS 27.1, *), traitCollection.verticalBarEdge != .unspecified { return true }
        return Self.debugForcedVerticalBar
    }

    /// True on screens wide enough in both dimensions for the inner-screen 4+1
    /// tab bar with unified Plan tab (iPhone Duo inner screen: 669×951 / 951×669 pt).
    private var supportsAllSections: Bool {
        let boundsSize = viewIfLoaded?.bounds.size ?? .zero
        let size = boundsSize.width > 0 && boundsSize.height > 0
            ? boundsSize
            : (viewIfLoaded?.window?.bounds.size ?? .zero)
        return min(size.width, size.height) >= 600
    }

    /// Profile lives as a 4th tab only on the compact outer-screen vertical bar.
    /// On the inner screen (both portrait and landscape) the 4th tab is Plan
    /// (Recurring + Monthly budgets) and Profile stays in the page header.
    private var showsProfileTab: Bool { hasVerticalBar && !supportsAllSections }

    /// Plan is a tab wherever there is room for 4 sections + "+": every bottom
    /// bar and the inner screen. Only the compact outer-screen vertical bar,
    /// which needs the slot for Profile, leaves it to the page.
    private var showsPlanTab: Bool { supportsAllSections || !hasVerticalBar }

    private var activeDestinations: [Destination] {
        showsPlanTab ? Self.allDestinations : Self.coreDestinations
    }

    /// Whether this bar replaces the web one: always on iPhone, elsewhere only
    /// while the system offers a vertical bar.
    private var replacesWebNavigation: Bool { Self.supportsBottomBar || hasVerticalBar }

    /// Applies the state sent by the web app: whether its navigation is showing
    /// (signed in or in local mode, no modal open), whether a modal is open, the current
    /// page, whether a movement can be added, and the translated labels.
    func apply(visible: Bool, modalOpen: Bool, path: String?, addEnabled: Bool, sidebar: Bool, profileMode: String, profileInitial: String?, receipt: ReceiptAction?, labels: [String: String]) {
        var titlesChanged = false
        for identifier in Self.allDestinations.map(\.identifier) + [Self.profileIdentifier, Self.addIdentifier] {
            if let label = labels[identifier], !label.isEmpty, tabTitles[identifier] != label {
                tabTitles[identifier] = label
                titlesChanged = true
            }
        }
        self.addEnabled = addEnabled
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
        self.receipt = receipt
        self.profileMode = profileMode
        self.profileInitial = profileInitial
        updateReceiptButton(labels: labels)
        updateProfileButton()
        webWantsBar = visible
        webUsesSidebar = sidebar
        refreshVisibility(forceTabRebuild: symbolChanged || titlesChanged)
        // A tab list just rebuilt lays out after this pass: measure it again.
        DispatchQueue.main.async { [weak self] in
            self?.layoutVerticalBarButtons(animated: true)
        }
    }

    /// Tapping the button opens a menu when the receipt can come from both the
    /// camera and the photo library, and acts right away when there is one.
    private func updateReceiptButton(labels: [String: String]) {
        guard let receipt else { return }
        var sources: [(source: String, title: String, symbol: String)] = []
        if receipt.camera { sources.append(("camera", labels["scanReceipt"] ?? "Scan receipt", "camera")) }
        if receipt.photos { sources.append(("photos", labels["chooseReceiptPhoto"] ?? "Choose photo", "photo")) }
        let actions = sources.map { item in
            UIAction(title: item.title, image: UIImage(systemName: item.symbol)) { _ in
                NativeNavigationPlugin.emit("receiptRequested", ["source": item.source])
            }
        }
        receiptButton.removeTarget(self, action: #selector(requestReceipt), for: .touchUpInside)
        if actions.count > 1 {
            receiptButton.menu = UIMenu(children: actions)
            receiptButton.showsMenuAsPrimaryAction = true
        } else {
            receiptButton.menu = nil
            receiptButton.showsMenuAsPrimaryAction = false
            receiptButton.addTarget(self, action: #selector(requestReceipt), for: .touchUpInside)
        }
        var configuration = Self.receiptConfiguration()
        configuration.showsActivityIndicator = receipt.busy
        receiptButton.configuration = configuration
        receiptButton.isEnabled = receipt.enabled
        receiptButton.accessibilityLabel = labels["receipt"] ?? "Receipt"
        receiptButton.largeContentTitle = receiptButton.accessibilityLabel
    }

    @objc private func requestReceipt() {
        guard let receipt else { return }
        NativeNavigationPlugin.emit("receiptRequested", ["source": receipt.camera ? "camera" : "photos"])
    }

    private func refreshVisibility(forceTabRebuild: Bool = false) {
        refreshTabs(forceRebuild: forceTabRebuild)
        syncSelection()
        let show = replacesWebNavigation && webWantsBar && !webUsesSidebar
        setBarVisible(show, animated: viewIfLoaded?.window != nil)
        layoutVerticalBarButtons(animated: viewIfLoaded?.window != nil)
        publishAvailability()
    }

    private func publishAvailability() {
        NativeNavigationPlugin.updateAvailability(
            replacesWebNavigation,
            profileNavigation: showsProfileTab,
            verticalBar: hasVerticalBar,
            planningNavigation: showsPlanTab,
            profileButton: profileButtonFits
        )
    }

    /// Builds a `UITab` configured for the current bar presentation before
    /// installing it via `setTabs(_:animated:)`.
    ///
    /// UIKit's iOS 27 Liquid Glass tab bar snapshots tab titles and images when
    /// `setTabs` runs and can ignore subsequent in-place mutations across a
    /// vertical-bar ↔ bottom-bar transition (leaving bottom tabs with missing
    /// labels or filled vertical-bar icons). Rebuilding fresh `UITab` instances
    /// backed by the same persistent host controllers avoids stale tab chrome
    /// without reloading the WebView.
    private func makeTab(identifier: String, defaultTitle: String, symbol: String, isSelectable: Bool, vertical: Bool) -> (tab: UITab, host: UIViewController) {
        let resolvedTitle = tabTitles[identifier] ?? defaultTitle
        let visibleTitle = (vertical && isSelectable) ? "" : resolvedTitle
        let image: UIImage? = (vertical && isSelectable)
            ? Self.verticalBarIcon(named: symbol)
            : UIImage(systemName: symbol)
        let host = UIViewController()
        host.view.backgroundColor = .systemBackground
        let tab = UITab(title: visibleTitle, image: image, identifier: identifier) { _ in host }
        tab.accessibilityLabel = resolvedTitle
        return (tab, host)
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
        case "list.bullet", "repeat", "target":
            filledSymbol = symbol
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
            guard !isFloatingButton(subview) else { return false }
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
            guard subview !== content.view, !isFloatingButton(subview),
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

    private func destination(forPath path: String) -> Destination? {
        if let direct = activeDestinations.first(where: { $0.path == path }) {
            return direct
        }
        if showsPlanTab, Self.planPaths.contains(path) {
            return activeDestinations.first(where: { $0.identifier == "plan" })
        }
        return nil
    }

    private func syncSelection() {
        let target: UITab?
        if let path = currentPath, let destination = destination(forPath: path) {
            target = destinationTabs.first { $0.identifier == destination.identifier }
        } else if currentPath == Self.profilePath, showsProfileTab, profileIsDestination {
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

    /// On the inner screen Plan is the 4th tab and Profile stays in the header;
    /// on the outer-screen vertical bar Profile is the 4th tab.
    private func refreshTabs(forceRebuild: Bool = false) {
        let vertical = hasVerticalBar
        let allSections = supportsAllSections
        let includeProfile = showsProfileTab
        let destinations = activeDestinations
        let modeChanged = appliedVerticalBarStyling != vertical || appliedAllSections != allSections
        let wantedIdentifiers = destinations.map(\.identifier)
            + (includeProfile ? [Self.profileIdentifier] : [])
            + [Self.addIdentifier]
        let listChanged = tabs.map(\.identifier) != wantedIdentifiers
        guard modeChanged || forceRebuild || listChanged else { return }

        appliedVerticalBarStyling = vertical
        appliedAllSections = allSections
        let selected = selectedTab?.identifier
        var newHosts: [String: UIViewController] = [:]
        destinationTabs = destinations.map { destination in
            let built = makeTab(identifier: destination.identifier, defaultTitle: destination.title, symbol: destination.symbol, isSelectable: true, vertical: vertical)
            newHosts[destination.identifier] = built.host
            return built.tab
        }
        let builtProfile = makeTab(
            identifier: Self.profileIdentifier,
            defaultTitle: "Profile and settings",
            symbol: currentProfileSymbol,
            isSelectable: true,
            vertical: vertical
        )
        newHosts[Self.profileIdentifier] = builtProfile.host
        profileTab = builtProfile.tab

        let builtAdd = makeTab(
            identifier: Self.addIdentifier,
            defaultTitle: "Add",
            symbol: "plus",
            isSelectable: false,
            vertical: vertical
        )
        newHosts[Self.addIdentifier] = builtAdd.host
        addTab = builtAdd.tab
        addTab.isEnabled = addEnabled
        hosts = newHosts

        let selectable = destinationTabs + (includeProfile ? [profileTab] : [])
        let wanted = selectable + [addTab]
        isRebuildingTabs = true
        setTabs(wanted, animated: false)
        // Re-apply VoiceOver labels after `setTabs`, as UIKit can reset them
        // when vertical-bar tabs use empty visible titles.
        for (destination, tab) in zip(destinations, destinationTabs) {
            tab.accessibilityLabel = tabTitles[destination.identifier] ?? destination.title
        }
        profileTab.accessibilityLabel = tabTitles[Self.profileIdentifier] ?? "Profile and settings"
        addTab.accessibilityLabel = tabTitles[Self.addIdentifier] ?? "Add"
        if let selected, let tab = selectable.first(where: { $0.identifier == selected }) {
            selectedTab = tab
        } else if let path = currentPath,
                  let dest = destination(forPath: path),
                  let tab = destinationTabs.first(where: { $0.identifier == dest.identifier }) {
            selectedTab = tab
        } else if selectedTab == nil || selectedTab?.identifier == Self.addIdentifier {
            selectedTab = destinationTabs.first
        }
        isRebuildingTabs = false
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
            guard subview !== content.view, !isFloatingButton(subview),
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
        let receiptFrame = column.flatMap { column in
            closeFrame.flatMap { receiptButtonFrame(in: column, above: $0, typing: keyboardFrame != nil) }
        }
        applyFloatingButton(receiptButton, frame: receiptFrame, animated: animated)
        layoutProfileButton(in: column, animated: animated)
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

    /// Directly above the close button, or nil when the dialog has no receipt
    /// scan or the column has no room left below the status bar.
    private func receiptButtonFrame(in column: CGRect, above close: CGRect, typing: Bool) -> CGRect? {
        guard modalOpen, receipt != nil else { return nil }
        let spacing: CGFloat = typing ? 8 : Self.verticalBarButtonSpacing
        let top = close.minY - spacing - close.height
        guard top >= statusBarBottom(inColumn: column) + spacing else { return nil }
        return CGRect(x: close.minX, y: top, width: close.width, height: close.height)
    }

    // MARK: - Quick actions (long press on "+")

    /// Holding "+" opens the quick actions (repeat the last movement,
    /// favorites) instead of the empty form. Tapping it still adds a movement.
    @objc private func handleAddLongPress(_ gesture: UILongPressGestureRecognizer) {
        guard gesture.state == .began, addEnabled else { return }
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        NativeNavigationPlugin.emit("quickActionsRequested", [:])
    }

    /// The on-screen frame of the "+" tab, found through its accessibility
    /// label: UIKit does not expose the views of a `UITab`.
    fileprivate func addButtonFrame() -> CGRect? {
        let label = addTab.accessibilityLabel ?? tabTitles[Self.addIdentifier] ?? "Add"
        var match: CGRect?
        func visit(_ subview: UIView) {
            guard match == nil, !subview.isHidden, subview.alpha > 0.01,
                  !isFloatingButton(subview) else { return }
            if subview.accessibilityLabel == label, subview.bounds.width >= 30, subview.bounds.width <= 120 {
                match = view.convert(subview.bounds, from: subview)
                return
            }
            subview.subviews.forEach(visit)
        }
        barChromeViews().forEach(visit)
        return match
    }

    // MARK: - Tab selection

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        guard gestureRecognizer is UILongPressGestureRecognizer, !isTabBarHidden, addEnabled,
              let frame = addButtonFrame() else { return false }
        return frame.insetBy(dx: -6, dy: -6).contains(touch.location(in: view))
    }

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
           let destination = Self.allDestinations.first(where: { $0.identifier == tab.identifier }) {
            NativeNavigationPlugin.emit("tabSelected", ["path": destination.path, "reselected": true])
        }
        return true
    }

    func tabBarController(_ tabBarController: UITabBarController, didSelectTab selectedTab: UITab, previousTab: UITab?) {
        guard !isRebuildingTabs else { return }
        if selectedTab.identifier == Self.profileIdentifier, let host = hosts[Self.profileIdentifier] {
            currentPath = Self.profilePath
            attachContent(to: host)
            NativeNavigationPlugin.emit("profileRequested", [:])
            return
        }
        guard let destination = Self.allDestinations.first(where: { $0.identifier == selectedTab.identifier }),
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

/// Where the receipt scan of the open form can read from, and its state.
struct ReceiptAction {
    let camera: Bool
    let photos: Bool
    let busy: Bool
    let enabled: Bool
}

/// Bridge between the native tab bar and the web app.
///
/// JavaScript calls `getState` and `update`; the plugin sends `stateChanged`
/// (`{ available, profileNavigation, profileButton, ... }`), `tabSelected` (`{ path }`),
/// `profileRequested`, `addRequested`, `quickActionsRequested` (long press on
/// "+"), `modalCloseRequested` and `receiptRequested` (`{ source }`).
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
    private static var verticalBar = false
    private static var planningNavigation = false
    private static var profileButton = false

    override public func load() {
        Self.sharedInstance = self
    }

    static func emit(_ event: String, _ data: [String: Any]) {
        DispatchQueue.main.async {
            sharedInstance?.notifyListeners(event, data: data)
        }
    }

    static func updateAvailability(_ value: Bool, profileNavigation profile: Bool, verticalBar vertical: Bool, planningNavigation planning: Bool, profileButton button: Bool) {
        guard available != value || profileNavigation != profile || verticalBar != vertical || planningNavigation != planning || profileButton != button else { return }
        profileButton = button
        available = value
        profileNavigation = profile
        verticalBar = vertical
        planningNavigation = planning
        emit("stateChanged", [
            "available": value,
            "profileNavigation": profile,
            "verticalBar": vertical,
            "planningNavigation": planning,
            "profileButton": button,
        ])
    }

    @objc func getState(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve([
                "available": Self.available,
                "profileNavigation": Self.profileNavigation,
                "verticalBar": Self.verticalBar,
                "planningNavigation": Self.planningNavigation,
                "profileButton": Self.profileButton,
            ])
        }
    }

    @objc func update(_ call: CAPPluginCall) {
        let visible = call.getBool("visible") ?? false
        let modalOpen = call.getBool("modalOpen") ?? false
        let path = call.getString("path")
        let addEnabled = call.getBool("addEnabled") ?? true
        let sidebar = call.getString("layout") == "sidebar"
        let profileMode = call.getString("profileMode") ?? "account"
        let profileInitial = call.getString("profileInitial")
        let labels = (call.getObject("labels") ?? [:]).compactMapValues { $0 as? String }
        let receipt = call.getObject("receipt").map {
            ReceiptAction(
                camera: $0["camera"] as? Bool ?? false,
                photos: $0["photos"] as? Bool ?? false,
                busy: $0["busy"] as? Bool ?? false,
                enabled: $0["enabled"] as? Bool ?? true
            )
        }
        DispatchQueue.main.async {
            if #available(iOS 27.0, *), let controller = Self.controller as? NativeTabBarController {
                controller.apply(visible: visible, modalOpen: modalOpen, path: path, addEnabled: addEnabled, sidebar: sidebar, profileMode: profileMode, profileInitial: profileInitial, receipt: receipt, labels: labels)
            }
            call.resolve()
        }
    }
}
