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
        // Never selected: tapping these asks the web app to open the page or form.
        let profileHost = UIViewController()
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
        if #available(iOS 27.1, *) {
            registerForTraitChanges(UITraitCollection.systemTraitsAffectingVerticalBarEdge) { (controller: NativeTabBarController, _) in
                controller.refreshVisibility()
            }
        }
        refreshVisibility()
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        attachContentToSelectedTab()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        // Defensive: the web app must always be on screen inside a tab host.
        if content.viewIfLoaded?.window == nil { attachContentToSelectedTab() }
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
    /// (signed in or demo, no modal open), the current page,
    /// whether a movement can be added, and the translated labels.
    func apply(visible: Bool, path: String?, addEnabled: Bool, sidebar: Bool, profileMode: String, labels: [String: String]) {
        for tab in destinationTabs + [profileTab, addTab] {
            if let label = labels[tab.identifier], !label.isEmpty, tab.title != label { tab.title = label }
        }
        addTab.isEnabled = addEnabled
        let profileSymbol: String
        switch profileMode {
        case "register": profileSymbol = "person.badge.plus"
        case "verifyEmail": profileSymbol = "envelope"
        default: profileSymbol = "gearshape"
        }
        profileTab.image = UIImage(systemName: profileSymbol)
        if let path, let destination = Self.destinations.first(where: { $0.path == path }),
           selectedTab?.identifier != destination.identifier,
           let tab = destinationTabs.first(where: { $0.identifier == destination.identifier }),
           let host = hosts[destination.identifier] {
            // Programmatic selection does not call the delegate, so the web app
            // is not asked to navigate again.
            selectedTab = tab
            attachContent(to: host)
        }
        webWantsBar = visible
        webUsesSidebar = sidebar
        refreshVisibility()
    }

    private func refreshVisibility() {
        refreshTabs()
        let show = replacesWebNavigation && webWantsBar && !webUsesSidebar
        if isTabBarHidden == show { setTabBarHidden(!show, animated: viewIfLoaded?.window != nil) }
        NativeNavigationPlugin.updateAvailability(replacesWebNavigation, profileNavigation: hasVerticalBar)
    }

    /// Profile is a tab only in the vertical bar; at the bottom it stays in the header.
    private func refreshTabs() {
        let wanted = destinationTabs + (hasVerticalBar ? [profileTab] : []) + [addTab]
        guard tabs.map(\.identifier) != wanted.map(\.identifier) else { return }
        let selected = selectedTab?.identifier
        setTabs(wanted, animated: false)
        if let selected, let tab = destinationTabs.first(where: { $0.identifier == selected }) {
            selectedTab = tab
        }
        attachContentToSelectedTab()
    }

    // MARK: - Tab selection

    func tabBarController(_ tabBarController: UITabBarController, shouldSelectTab tab: UITab) -> Bool {
        if tab.identifier == Self.addIdentifier {
            NativeNavigationPlugin.emit("addRequested", [:])
            return false
        }
        if tab.identifier == Self.profileIdentifier {
            NativeNavigationPlugin.emit("profileRequested", [:])
            return false
        }
        if tab.identifier == selectedTab?.identifier,
           let destination = Self.destinations.first(where: { $0.identifier == tab.identifier }) {
            NativeNavigationPlugin.emit("tabSelected", ["path": destination.path, "reselected": true])
        }
        return true
    }

    func tabBarController(_ tabBarController: UITabBarController, didSelectTab selectedTab: UITab, previousTab: UITab?) {
        guard let destination = Self.destinations.first(where: { $0.identifier == selectedTab.identifier }),
              let host = hosts[destination.identifier] else { return }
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
/// `profileRequested` and `addRequested`.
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
        let path = call.getString("path")
        let addEnabled = call.getBool("addEnabled") ?? true
        let sidebar = call.getString("layout") == "sidebar"
        let profileMode = call.getString("profileMode") ?? "account"
        let labels = (call.getObject("labels") ?? [:]).compactMapValues { $0 as? String }
        DispatchQueue.main.async {
            if #available(iOS 27.0, *), let controller = Self.controller as? NativeTabBarController {
                controller.apply(visible: visible, path: path, addEnabled: addEnabled, sidebar: sidebar, profileMode: profileMode, labels: labels)
            }
            call.resolve()
        }
    }
}
