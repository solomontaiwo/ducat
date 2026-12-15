import AppIntents
import Foundation

// Opening the "new movement" form, from Siri, Spotlight, the Shortcuts app and
// the Control Center / Lock Screen buttons. Compiled into both the app and the
// widget extension, as the system asks of an intent a control runs that opens
// the app; the extension is built with WIDGET_EXTENSION.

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

    /// Hands the route to the web app. The intents open the app, so the system
    /// performs them in the app process, also when a Control Center button of
    /// the widget extension starts them: the extension's copy never runs it.
    @MainActor
    static func open(_ route: String) {
        #if !WIDGET_EXTENSION
        NativeFeaturesPlugin.enqueueRoute(route)
        #endif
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
        QuickAddRoute.open(QuickAddRoute.path(type: "expense", amount: amount, description: note))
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
        QuickAddRoute.open(QuickAddRoute.path(type: "income", amount: amount, description: note))
        return .result()
    }
}
