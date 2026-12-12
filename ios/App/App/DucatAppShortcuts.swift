import AppIntents
import Foundation

// Actions offered to Siri, Spotlight and the Shortcuts app. Adding a movement
// opens the app with the form filled in, so the user checks it and saves it
// there: nothing is recorded behind their back. "How much can I spend today"
// answers from the widget's summary without opening the app.

/// The in-app route that opens the "new movement" form, prefilled.
enum QuickAddRoute {
    static func path(type: String, amount: Double?, description: String?) -> String {
        var items = [URLQueryItem(name: "quickAdd", value: "1"), URLQueryItem(name: "type", value: type)]
        if let amount, amount.isFinite, amount > 0, amount < 1_000_000_000_000 {
            let cents = (amount * 100).rounded()
            let value = cents.truncatingRemainder(dividingBy: 100) == 0
                ? String(format: "%.0f", cents / 100)
                : String(format: "%.2f", cents / 100)
            items.append(URLQueryItem(name: "amount", value: value))
        }
        if let text = description?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty {
            items.append(URLQueryItem(name: "description", value: String(text.prefix(200))))
        }
        var components = URLComponents()
        components.path = "/dashboard"
        components.queryItems = items
        return components.string ?? "/dashboard?quickAdd=1&type=\(type)"
    }
}

struct AddExpenseIntent: AppIntent {
    static var title: LocalizedStringResource = "Aggiungi una spesa"
    static var description = IntentDescription("Apre Ducat con il modulo di una nuova uscita, già compilato con l’importo e la descrizione se li indichi.")
    static var openAppWhenRun = true

    @Parameter(title: "Importo") var amount: Double?
    @Parameter(title: "Descrizione") var note: String?

    static var parameterSummary: some ParameterSummary {
        Summary("Aggiungi una spesa di \(\.$amount)") {
            \.$note
        }
    }

    @MainActor
    func perform() async throws -> some IntentResult {
        NativeFeaturesPlugin.enqueueRoute(QuickAddRoute.path(type: "expense", amount: amount, description: note))
        return .result()
    }
}

struct AddIncomeIntent: AppIntent {
    static var title: LocalizedStringResource = "Aggiungi un’entrata"
    static var description = IntentDescription("Apre Ducat con il modulo di una nuova entrata, già compilato con l’importo e la descrizione se li indichi.")
    static var openAppWhenRun = true

    @Parameter(title: "Importo") var amount: Double?
    @Parameter(title: "Descrizione") var note: String?

    static var parameterSummary: some ParameterSummary {
        Summary("Aggiungi un’entrata di \(\.$amount)") {
            \.$note
        }
    }

    @MainActor
    func perform() async throws -> some IntentResult {
        NativeFeaturesPlugin.enqueueRoute(QuickAddRoute.path(type: "income", amount: amount, description: note))
        return .result()
    }
}

enum DucatSection: String, AppEnum {
    case overview, transactions, analytics, plan, budgets, goals, subscriptions

    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Sezione"
    static var caseDisplayRepresentations: [DucatSection: DisplayRepresentation] = [
        .overview: DisplayRepresentation(title: "Panoramica", image: .init(systemName: "house")),
        .transactions: DisplayRepresentation(title: "Movimenti", image: .init(systemName: "list.bullet")),
        .analytics: DisplayRepresentation(title: "Analisi", image: .init(systemName: "chart.bar")),
        .plan: DisplayRepresentation(title: "Pianifica", image: .init(systemName: "target")),
        .budgets: DisplayRepresentation(title: "Budget", image: .init(systemName: "chart.pie")),
        .goals: DisplayRepresentation(title: "Obiettivi", image: .init(systemName: "flag")),
        .subscriptions: DisplayRepresentation(title: "Abbonamenti", image: .init(systemName: "creditcard")),
    ]

    /// Must stay in the routes the web app accepts (src/platform/reminders.js).
    var route: String {
        switch self {
        case .overview: return "/dashboard"
        case .transactions: return "/transactions"
        case .analytics: return "/analytics"
        case .plan: return "/plan"
        case .budgets: return "/budgets"
        case .goals: return "/goals"
        case .subscriptions: return "/subscriptions"
        }
    }
}

struct OpenSectionIntent: AppIntent {
    static var title: LocalizedStringResource = "Apri una sezione"
    static var description = IntentDescription("Apre Ducat sulla sezione scelta.")
    static var openAppWhenRun = true

    @Parameter(title: "Sezione", default: .overview) var section: DucatSection

    static var parameterSummary: some ParameterSummary {
        Summary("Apri \(\.$section)")
    }

    @MainActor
    func perform() async throws -> some IntentResult {
        NativeFeaturesPlugin.enqueueRoute(section.route)
        return .result()
    }
}

struct SpendTodayIntent: AppIntent {
    static var title: LocalizedStringResource = "Quanto posso spendere oggi"
    static var description = IntentDescription("Dice quanto puoi spendere oggi per arrivare a fine mese, con i dati dell’ultima apertura di Ducat. Non apre l’app.")
    static var openAppWhenRun = false

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let text = Self.answer(WidgetSnapshot.read(), now: Date())
        return .result(value: text, dialog: IntentDialog(stringLiteral: text))
    }

    static func answer(_ snapshot: WidgetSnapshot?, now: Date) -> String {
        guard let snapshot else { return String(localized: "Apri Ducat per aggiornare i dati del mese.") }
        if snapshot.hidden { return snapshot.labels.hidden }
        guard let day = snapshot.day(for: now) else { return snapshot.labels.stale }
        guard let perDay = day.perDay else { return snapshot.labels.overspent }
        return "\(snapshot.labels.perDay): \(perDay) \(day.caption)."
    }
}

@available(iOS 17.0, *)
struct DucatAppShortcuts: AppShortcutsProvider {
    static var shortcutTileColor: ShortcutTileColor = .blue

    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: AddExpenseIntent(),
            phrases: [
                "Aggiungi una spesa in \(.applicationName)",
                "Nuova spesa in \(.applicationName)",
                "Add an expense in \(.applicationName)",
            ],
            shortTitle: "Nuova spesa",
            systemImageName: "arrow.up.right"
        )
        AppShortcut(
            intent: AddIncomeIntent(),
            phrases: [
                "Aggiungi un’entrata in \(.applicationName)",
                "Nuova entrata in \(.applicationName)",
                "Add income in \(.applicationName)",
            ],
            shortTitle: "Nuova entrata",
            systemImageName: "arrow.down.left"
        )
        AppShortcut(
            intent: SpendTodayIntent(),
            phrases: [
                "Quanto posso spendere oggi con \(.applicationName)",
                "Quanto mi resta in \(.applicationName)",
                "How much can I spend today in \(.applicationName)",
            ],
            shortTitle: "Spesa di oggi",
            systemImageName: "calendar.badge.clock"
        )
        AppShortcut(
            intent: OpenSectionIntent(),
            phrases: [
                "Apri \(\.$section) in \(.applicationName)",
                "Mostra \(\.$section) in \(.applicationName)",
                "Open \(\.$section) in \(.applicationName)",
            ],
            shortTitle: "Apri sezione",
            systemImageName: "square.grid.2x2"
        )
    }
}
