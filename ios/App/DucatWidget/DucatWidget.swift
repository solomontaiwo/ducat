import SwiftUI
import UIKit
import WidgetKit

// The month at a glance: what is left, what can be spent today to reach the
// end of the month, and (medium and large sizes) buttons to add a movement.
// The large size adds the income, the expenses and a bar per day of the month;
// the round Lock Screen size draws the share of the income already spent
// against the share of the month gone by. It reads the summary the app writes
// into the shared App Group (WidgetSnapshot); the timeline moves on at
// midnight with one entry per remaining day, and the app asks for a reload
// whenever the figures change.

struct DucatEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot?

    var day: WidgetSnapshot.Day? { snapshot?.day(for: date) }

    static let preview = DucatEntry(date: Date(), snapshot: Copy.previewSnapshot)
}

struct DucatProvider: TimelineProvider {
    func placeholder(in context: Context) -> DucatEntry { .preview }

    func getSnapshot(in context: Context, completion: @escaping (DucatEntry) -> Void) {
        let snapshot = WidgetSnapshot.read()
        completion(context.isPreview && snapshot == nil ? .preview : DucatEntry(date: Date(), snapshot: snapshot))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<DucatEntry>) -> Void) {
        let now = Date()
        let calendar = Calendar.current
        let snapshot = WidgetSnapshot.read()
        var entries = [DucatEntry(date: now, snapshot: snapshot)]
        // One entry at the start of every following day of the month, then one
        // the day after it ends, which asks to open the app.
        for day in snapshot?.days ?? [] {
            guard let start = WidgetSnapshot.date(fromKey: day.date, calendar: calendar), start > now else { continue }
            entries.append(DucatEntry(date: start, snapshot: snapshot))
        }
        if let after = WidgetDates.dayAfterMonth(snapshot, calendar: calendar), after > now {
            entries.append(DucatEntry(date: after, snapshot: snapshot))
        }
        completion(Timeline(entries: entries, policy: .never))
    }
}

// MARK: - Shared style

enum Brand {
    static let hero = Color(UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.097, green: 0.163, blue: 0.343, alpha: 1)
            : UIColor(red: 0.115, green: 0.31, blue: 0.845, alpha: 1)
    })
    static let muted = Color(UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.712, green: 0.784, blue: 0.928, alpha: 1)
            : UIColor(red: 0.8, green: 0.863, blue: 1, alpha: 1)
    })
    /// The brand blue on the system background.
    static let accent = Color(UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.42, green: 0.6, blue: 1, alpha: 1)
            : UIColor(red: 0.115, green: 0.31, blue: 0.845, alpha: 1)
    })
    static let income = Color(UIColor.systemGreen)
    static let near = Color(UIColor.systemOrange)
    static let over = Color(UIColor.systemRed)
}

enum Links {
    static let overview = URL(string: "ducat://dashboard")!
    static let expense = URL(string: "ducat://quick-add?type=expense")!
    static let income = URL(string: "ducat://quick-add?type=income")!
    static let recurring = URL(string: "ducat://recurring")!
    static let budgets = URL(string: "ducat://budgets")!
    static let goals = URL(string: "ducat://goals")!
}

enum WidgetDates {
    /// The day after the month of the summary ends: from then on the widgets ask to open the app.
    static func dayAfterMonth(_ snapshot: WidgetSnapshot?, calendar: Calendar = .current) -> Date? {
        guard let key = snapshot?.endDate, let end = WidgetSnapshot.date(fromKey: key, calendar: calendar) else { return nil }
        return calendar.date(byAdding: .day, value: 1, to: end)
    }

    /// Midnight of every day from tomorrow up to and including `last`.
    static func midnights(after now: Date, through last: Date, calendar: Calendar = .current, limit: Int = 40) -> [Date] {
        var dates: [Date] = []
        var next = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now))
        while let day = next, day <= last, dates.count < limit {
            dates.append(day)
            next = calendar.date(byAdding: .day, value: 1, to: day)
        }
        return dates
    }
}

/// "Open Ducat" with an icon, for a summary that is missing or out of date.
struct StaleNotice: View {
    let text: String
    var tint: Color = .primary

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Image(systemName: "arrow.clockwise").font(.headline).foregroundStyle(tint)
            Text(text).font(.footnote.weight(.semibold)).foregroundStyle(tint).lineLimit(3)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

/// A title in the brand colour, with the app's look on every widget.
struct WidgetHeader: View {
    let title: String
    let systemImage: String

    var body: some View {
        Label(title, systemImage: systemImage)
            .font(.caption.weight(.semibold))
            .foregroundStyle(Brand.accent)
            .lineLimit(1)
            .widgetAccentable()
    }
}

/// A ring filled to `value` (0...1), with an optional tick at `marker`.
struct ProgressRing: View {
    let value: Double
    var marker: Double? = nil
    var lineWidth: CGFloat = 6
    var tint: Color = Brand.accent
    var track: Color = Color.primary.opacity(0.12)

    var body: some View {
        ZStack {
            Circle().stroke(track, lineWidth: lineWidth)
            Circle()
                .trim(from: 0, to: min(1, max(0, value)))
                .stroke(tint, style: StrokeStyle(lineWidth: lineWidth, lineCap: .round))
                .rotationEffect(.degrees(-90))
                .widgetAccentable()
            if let marker {
                Circle()
                    .trim(from: max(0, marker - 0.008), to: min(1, marker + 0.008))
                    .stroke(Color.primary, style: StrokeStyle(lineWidth: lineWidth + 4, lineCap: .butt))
                    .rotationEffect(.degrees(-90))
            }
        }
        .padding(lineWidth / 2)
    }
}

/// A horizontal bar filled to `value` (0...1).
struct ProgressBar: View {
    let value: Double
    var tint: Color = Brand.accent
    var height: CGFloat = 6

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Capsule().fill(Color.primary.opacity(0.12))
                Capsule()
                    .fill(tint)
                    .frame(width: max(height, proxy.size.width * min(1, max(0, value))))
                    .widgetAccentable()
            }
        }
        .frame(height: height)
    }
}

// MARK: - Month views

struct DucatWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: DucatEntry

    var body: some View {
        Group {
            switch family {
            case .accessoryInline: inline
            case .accessoryRectangular: rectangular
            case .accessoryCircular: circular
            case .systemMedium: medium
            case .systemLarge: large
            default: small
            }
        }
        .widgetURL(Links.overview)
    }

    // MARK: Home Screen

    private var small: some View {
        summary
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .containerBackground(Brand.hero, for: .widget)
    }

    private var medium: some View {
        HStack(alignment: .top, spacing: 14) {
            summary
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            VStack(spacing: 8) {
                addButtons
            }
            .frame(width: 112)
        }
        .containerBackground(Brand.hero, for: .widget)
    }

    @ViewBuilder
    private var addButtons: some View {
        addButton(entry.snapshot?.labels.expense ?? Copy.expense, systemImage: "arrow.up.right", url: Links.expense)
        addButton(entry.snapshot?.labels.income ?? Copy.income, systemImage: "arrow.down.left", url: Links.income)
    }

    private var large: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let snapshot = entry.snapshot, !snapshot.hidden, let day = entry.day {
                Text(snapshot.monthLabel)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Brand.muted)
                    .lineLimit(1)
                HStack(alignment: .top, spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(snapshot.labels.remaining).font(.caption).foregroundStyle(Brand.muted).lineLimit(1)
                        Text(snapshot.balance ?? "")
                            .font(.title.weight(.bold)).foregroundStyle(.white)
                            .minimumScaleFactor(0.5).lineLimit(1)
                            .privacySensitive()
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    allowance(snapshot: snapshot, day: day)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                HStack(alignment: .top, spacing: 12) {
                    figure(snapshot.labels.incomeTotal ?? Copy.incomeTotal, snapshot.income)
                    figure(snapshot.labels.spent, snapshot.spent)
                }
                if let comparison = snapshot.comparison {
                    Text(comparison).font(.caption).foregroundStyle(Brand.muted).lineLimit(1).minimumScaleFactor(0.8)
                }
                Spacer(minLength: 0)
                if snapshot.daily != nil {
                    DailyBars(snapshot: snapshot, date: entry.date)
                }
            } else {
                summary
            }
            Spacer(minLength: 0)
            HStack(spacing: 8) {
                addButtons
            }
            .frame(height: 40)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .containerBackground(Brand.hero, for: .widget)
    }

    private func figure(_ label: String, _ value: String?) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label).font(.caption2).foregroundStyle(Brand.muted).lineLimit(1)
            Text(value ?? "—").font(.headline).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.6).privacySensitive()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private var summary: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(entry.snapshot?.monthLabel ?? "Ducat")
                .font(.caption2.weight(.semibold))
                .foregroundStyle(Brand.muted)
                .lineLimit(1)
            Spacer(minLength: 4)
            if let snapshot = entry.snapshot {
                if snapshot.hidden {
                    Text(snapshot.labels.remaining).font(.caption).foregroundStyle(Brand.muted)
                    Text("••••").font(.title2.weight(.bold)).foregroundStyle(.white)
                    Spacer(minLength: 4)
                    Label(snapshot.labels.hidden, systemImage: "eye.slash")
                        .font(.caption2).foregroundStyle(Brand.muted).lineLimit(2)
                } else if let day = entry.day {
                    Text(snapshot.labels.remaining).font(.caption).foregroundStyle(Brand.muted)
                    Text(snapshot.balance ?? "")
                        .font(.title2.weight(.bold)).foregroundStyle(.white)
                        .minimumScaleFactor(0.5).lineLimit(1)
                        .privacySensitive()
                    Spacer(minLength: 4)
                    allowance(snapshot: snapshot, day: day)
                } else {
                    stale(snapshot.labels.stale)
                }
            } else {
                stale(Copy.open)
            }
        }
    }

    @ViewBuilder
    private func allowance(snapshot: WidgetSnapshot, day: WidgetSnapshot.Day) -> some View {
        if let perDay = day.perDay {
            VStack(alignment: .leading, spacing: 1) {
                Text(snapshot.labels.perDay).font(.caption2).foregroundStyle(Brand.muted).lineLimit(1)
                Text(perDay).font(.headline).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.6).privacySensitive()
                Text(day.caption).font(.caption2).foregroundStyle(Brand.muted).lineLimit(1).minimumScaleFactor(0.8)
            }
        } else {
            Text(snapshot.labels.overspent).font(.caption.weight(.semibold)).foregroundStyle(.white).lineLimit(2)
        }
    }

    private func stale(_ text: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Image(systemName: "arrow.clockwise").font(.headline).foregroundStyle(.white)
            Text(text).font(.footnote.weight(.semibold)).foregroundStyle(.white).lineLimit(3)
        }
    }

    private func addButton(_ title: String, systemImage: String, url: URL) -> some View {
        Link(destination: url) {
            Label(title, systemImage: systemImage)
                .font(.footnote.weight(.semibold))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .foregroundStyle(Brand.hero)
                .background(.white, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        }
    }

    // MARK: Lock Screen

    @ViewBuilder
    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 1) {
            if let snapshot = entry.snapshot, !snapshot.hidden, let day = entry.day {
                Text(snapshot.labels.perDay).font(.caption2).widgetAccentable()
                Text(day.perDay ?? snapshot.labels.overspent).font(.headline).lineLimit(1).privacySensitive()
                Text(day.perDay == nil ? (snapshot.balance ?? "") : day.caption).font(.caption2).lineLimit(1).privacySensitive()
            } else {
                Text("Ducat").font(.headline).widgetAccentable()
                Text(entry.snapshot?.hidden == true ? entry.snapshot!.labels.hidden : (entry.snapshot?.labels.stale ?? Copy.open))
                    .font(.caption).lineLimit(2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .containerBackground(.clear, for: .widget)
    }

    /// The ring fills with the share of the income spent; the tick marks how
    /// much of the month has gone by. In the middle, what can be spent today.
    @ViewBuilder
    private var circular: some View {
        ZStack {
            AccessoryWidgetBackground()
            if let snapshot = entry.snapshot, !snapshot.hidden, let day = entry.day {
                ProgressRing(
                    value: snapshot.spentShare ?? 0,
                    marker: snapshot.monthProgress(on: entry.date),
                    lineWidth: 4,
                    tint: .primary,
                    track: Color.primary.opacity(0.25)
                )
                VStack(spacing: 0) {
                    Text(day.perDayShort ?? day.perDay ?? "—")
                        .font(.system(size: 14, weight: .semibold, design: .rounded))
                        .lineLimit(1)
                        .minimumScaleFactor(0.5)
                        .privacySensitive()
                    Text(snapshot.labels.today ?? Copy.today)
                        .font(.system(size: 9, weight: .medium))
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
                .padding(.horizontal, 9)
            } else {
                Image(systemName: entry.snapshot?.hidden == true ? "eye.slash" : "creditcard")
                    .font(.title3)
            }
        }
        .containerBackground(.clear, for: .widget)
    }

    @ViewBuilder
    private var inline: some View {
        if let snapshot = entry.snapshot, !snapshot.hidden, let perDay = entry.day?.perDay {
            Label(perDay, systemImage: "creditcard").privacySensitive()
        } else {
            Label("Ducat", systemImage: "creditcard")
        }
    }
}

/// One bar per day of the month: the days so far scaled to the largest, today
/// in white, the days still to come as a thin line.
struct DailyBars: View {
    private static let height: CGFloat = 52
    let snapshot: WidgetSnapshot
    let date: Date

    private var values: [Double] { snapshot.daily ?? [] }

    private var todayIndex: Int {
        guard let key = snapshot.startDate, let start = WidgetSnapshot.date(fromKey: key) else { return values.count - 1 }
        return Calendar.current.dateComponents([.day], from: start, to: Calendar.current.startOfDay(for: date)).day ?? values.count - 1
    }

    var body: some View {
        let count = max(snapshot.monthLength(), values.count, 1)
        let top = max(values.max() ?? 0, 0.01)
        let today = todayIndex
        VStack(alignment: .leading, spacing: 4) {
            Text(snapshot.labels.daily ?? Copy.daily).font(.caption2).foregroundStyle(Brand.muted).lineLimit(1)
            HStack(alignment: .bottom, spacing: count > 20 ? 2 : 3) {
                ForEach(0..<count, id: \.self) { index in
                    let value = index < values.count && index <= today ? values[index] : 0
                    RoundedRectangle(cornerRadius: 1.5, style: .continuous)
                        .fill(index == today ? Color.white : Brand.muted.opacity(index < today ? 0.75 : 0.3))
                        .frame(maxWidth: .infinity)
                        .frame(height: max(2, Self.height * value / top))
                }
            }
            .frame(height: Self.height, alignment: .bottom)
            .privacySensitive()
        }
    }
}

struct DucatWidget: Widget {
    let kind = "DucatMonthWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: DucatProvider()) { entry in
            DucatWidgetView(entry: entry)
        }
        .configurationDisplayName("Ducat")
        .description(Copy.description)
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

@main
struct DucatWidgetBundle: WidgetBundle {
    var body: some Widget {
        DucatWidget()
        UpcomingWidget()
        BudgetWidget()
        GoalWidget()
        if #available(iOS 18.0, *) {
            AddExpenseControl()
            AddIncomeControl()
        }
    }
}

// MARK: - Copy before the app has written anything

/// The widget gallery and the first run happen before the app has passed its
/// labels: these follow the system language, English when unknown.
enum Copy {
    static let language: String = {
        let code = Locale.preferredLanguages.first.map { String($0.prefix(2)) } ?? "it"
        return ["it", "en", "es", "fr", "de", "pt", "nl", "pl", "sv", "ro"].contains(code) ? code : "en"
    }()

    static func pick(_ values: [String: String]) -> String { values[language] ?? values["en"] ?? "" }

    static var description: String {
        pick([
            "it": "Quanto ti resta questo mese e quanto puoi spendere oggi.",
            "en": "What is left this month and what you can spend today.",
            "es": "Lo que te queda este mes y lo que puedes gastar hoy.",
            "fr": "Ce qu'il vous reste ce mois-ci et ce que vous pouvez dépenser aujourd'hui.",
            "de": "Was diesen Monat übrig ist und was du heute ausgeben kannst.",
            "pt": "O que te resta este mês e o que podes gastar hoje.",
            "nl": "Wat er deze maand over is en wat je vandaag kunt uitgeven.",
            "pl": "Ile zostało w tym miesiącu i ile możesz dziś wydać.",
            "sv": "Vad som är kvar den här månaden och vad du kan spendera idag.",
            "ro": "Cât îți rămâne luna aceasta și cât poți cheltui azi.",
        ])
    }

    static var open: String {
        pick([
            "it": "Apri Ducat per vedere il mese",
            "en": "Open Ducat to see your month",
            "es": "Abre Ducat para ver tu mes",
            "fr": "Ouvrez Ducat pour voir votre mois",
            "de": "Öffne Ducat, um deinen Monat zu sehen",
            "pt": "Abre o Ducat para ver o teu mês",
            "nl": "Open Ducat om je maand te zien",
            "pl": "Otwórz Ducat, aby zobaczyć miesiąc",
            "sv": "Öppna Ducat för att se din månad",
            "ro": "Deschide Ducat pentru a vedea luna",
        ])
    }

    static var expense: String {
        pick(["it": "Spesa", "en": "Expense", "es": "Gasto", "fr": "Dépense", "de": "Ausgabe", "pt": "Despesa", "nl": "Uitgave", "pl": "Wydatek", "sv": "Utgift", "ro": "Cheltuială"])
    }

    static var income: String {
        pick(["it": "Entrata", "en": "Income", "es": "Ingreso", "fr": "Revenu", "de": "Einnahme", "pt": "Receita", "nl": "Inkomst", "pl": "Wpływ", "sv": "Inkomst", "ro": "Venit"])
    }

    static var incomeTotal: String {
        pick(["it": "Entrate", "en": "Income", "es": "Ingresos", "fr": "Revenus", "de": "Einnahmen", "pt": "Receitas", "nl": "Inkomsten", "pl": "Wpływy", "sv": "Inkomster", "ro": "Venituri"])
    }

    static var today: String {
        pick(["it": "Oggi", "en": "Today", "es": "Hoy", "fr": "Aujourd’hui", "de": "Heute", "pt": "Hoje", "nl": "Vandaag", "pl": "Dziś", "sv": "Idag", "ro": "Azi"])
    }

    static var tomorrow: String {
        pick(["it": "Domani", "en": "Tomorrow", "es": "Mañana", "fr": "Demain", "de": "Morgen", "pt": "Amanhã", "nl": "Morgen", "pl": "Jutro", "sv": "I morgon", "ro": "Mâine"])
    }

    static var toConfirm: String {
        pick(["it": "Da confermare", "en": "To confirm", "es": "Por confirmar", "fr": "À confirmer", "de": "Zu bestätigen", "pt": "Por confirmar", "nl": "Te bevestigen", "pl": "Do potwierdzenia", "sv": "Att bekräfta", "ro": "De confirmat"])
    }

    static var daily: String {
        pick(["it": "Uscite giorno per giorno", "en": "Spending day by day", "es": "Gastos día a día", "fr": "Dépenses jour par jour", "de": "Ausgaben pro Tag", "pt": "Despesas dia a dia", "nl": "Uitgaven per dag", "pl": "Wydatki dzień po dniu", "sv": "Utgifter dag för dag", "ro": "Cheltuieli zi de zi"])
    }

    static var upcoming: String {
        pick(["it": "In arrivo", "en": "Coming up", "es": "Próximos", "fr": "À venir", "de": "Demnächst", "pt": "A seguir", "nl": "Binnenkort", "pl": "Wkrótce", "sv": "Kommande", "ro": "Urmează"])
    }

    static var upcomingDescription: String {
        pick([
            "it": "Le spese e le entrate ricorrenti dei prossimi giorni.",
            "en": "The recurring expenses and income due in the coming days.",
            "es": "Los gastos e ingresos recurrentes de los próximos días.",
            "fr": "Les dépenses et revenus récurrents des prochains jours.",
            "de": "Die wiederkehrenden Ausgaben und Einnahmen der nächsten Tage.",
            "pt": "As despesas e receitas recorrentes dos próximos dias.",
            "nl": "De terugkerende uitgaven en inkomsten van de komende dagen.",
            "pl": "Cykliczne wydatki i wpływy z najbliższych dni.",
            "sv": "De återkommande utgifterna och inkomsterna de närmaste dagarna.",
            "ro": "Cheltuielile și veniturile recurente din zilele următoare.",
        ])
    }

    static var noUpcoming: String {
        pick([
            "it": "Nessuna scadenza nelle prossime settimane",
            "en": "Nothing due in the coming weeks",
            "es": "Nada pendiente en las próximas semanas",
            "fr": "Rien de prévu dans les prochaines semaines",
            "de": "In den nächsten Wochen ist nichts fällig",
            "pt": "Nada previsto nas próximas semanas",
            "nl": "De komende weken staat er niets gepland",
            "pl": "Nic nie przypada w najbliższych tygodniach",
            "sv": "Inget förfaller de närmaste veckorna",
            "ro": "Nimic scadent în săptămânile următoare",
        ])
    }

    static var budgets: String {
        pick(["it": "Budget", "en": "Budgets", "es": "Presupuestos", "fr": "Budgets", "de": "Budgets", "pt": "Orçamentos", "nl": "Budgetten", "pl": "Budżety", "sv": "Budgetar", "ro": "Bugete"])
    }

    static var budgetDescription: String {
        pick([
            "it": "Quanto hai speso rispetto ai limiti del mese.",
            "en": "What you have spent against this month’s limits.",
            "es": "Lo que has gastado frente a los límites del mes.",
            "fr": "Vos dépenses par rapport aux limites du mois.",
            "de": "Deine Ausgaben im Vergleich zu den Limits des Monats.",
            "pt": "O que gastaste face aos limites do mês.",
            "nl": "Wat je hebt uitgegeven tegenover de limieten van deze maand.",
            "pl": "Ile wydałeś w porównaniu z limitami miesiąca.",
            "sv": "Vad du har spenderat mot månadens gränser.",
            "ro": "Cât ai cheltuit față de limitele lunii.",
        ])
    }

    static var noBudgets: String {
        pick(["it": "Nessun budget impostato", "en": "No budgets set", "es": "Ningún presupuesto definido", "fr": "Aucun budget défini", "de": "Keine Budgets festgelegt", "pt": "Nenhum orçamento definido", "nl": "Geen budgetten ingesteld", "pl": "Brak ustawionych budżetów", "sv": "Inga budgetar angivna", "ro": "Niciun buget setat"])
    }

    static var goals: String {
        pick(["it": "Obiettivo", "en": "Savings goal", "es": "Objetivo", "fr": "Objectif", "de": "Sparziel", "pt": "Objetivo", "nl": "Spaardoel", "pl": "Cel", "sv": "Sparmål", "ro": "Obiectiv"])
    }

    static var goalDescription: String {
        pick([
            "it": "A che punto sei con un obiettivo di risparmio.",
            "en": "How far along a savings goal is.",
            "es": "Cómo va un objetivo de ahorro.",
            "fr": "Où en est un objectif d’épargne.",
            "de": "Wie weit du bei einem Sparziel bist.",
            "pt": "Em que ponto está um objetivo de poupança.",
            "nl": "Hoe ver je bent met een spaardoel.",
            "pl": "Jak daleko jesteś z celem oszczędnościowym.",
            "sv": "Hur långt du har kommit med ett sparmål.",
            "ro": "Cât de aproape ești de un obiectiv de economisire.",
        ])
    }

    static var noGoals: String {
        pick(["it": "Nessun obiettivo di risparmio", "en": "No savings goals", "es": "Ningún objetivo de ahorro", "fr": "Aucun objectif d’épargne", "de": "Keine Sparziele", "pt": "Nenhum objetivo de poupança", "nl": "Geen spaardoelen", "pl": "Brak celów oszczędnościowych", "sv": "Inga sparmål", "ro": "Niciun obiectiv de economisire"])
    }

    static var newExpense: String {
        pick(["it": "Nuova spesa", "en": "New expense", "es": "Nuevo gasto", "fr": "Nouvelle dépense", "de": "Neue Ausgabe", "pt": "Nova despesa", "nl": "Nieuwe uitgave", "pl": "Nowy wydatek", "sv": "Ny utgift", "ro": "Cheltuială nouă"])
    }

    static var newIncome: String {
        pick(["it": "Nuova entrata", "en": "New income", "es": "Nuevo ingreso", "fr": "Nouveau revenu", "de": "Neue Einnahme", "pt": "Nova receita", "nl": "Nieuwe inkomst", "pl": "Nowy przychód", "sv": "Ny inkomst", "ro": "Venit nou"])
    }

    // MARK: Sample figures for the widget gallery

    private static let italian = language == "it"
    private static func money(_ it: String, _ en: String) -> String { italian ? it : en }

    static var previewLabels: WidgetSnapshot.Labels {
        var labels: WidgetSnapshot.Labels = italian
            ? .init(remaining: "Ti restano", perDay: "Oggi puoi spendere", spent: "Uscite", expense: expense, income: income,
                    hidden: "Importi nascosti", stale: "Apri Ducat per aggiornare", overspent: "Nessun margine")
            : .init(remaining: "Left this month", perDay: "You can spend today", spent: "Spent", expense: expense, income: income,
                    hidden: "Amounts hidden", stale: "Open Ducat to update", overspent: "No room left")
        labels.incomeTotal = incomeTotal
        labels.daily = daily
        labels.upcoming = upcoming
        labels.noUpcoming = noUpcoming
        labels.today = today
        labels.tomorrow = tomorrow
        labels.toConfirm = toConfirm
        labels.budgets = budgets
        labels.noBudgets = noBudgets
        labels.goals = goals
        labels.noGoals = noGoals
        return labels
    }

    static var previewSnapshot: WidgetSnapshot {
        let calendar = Calendar.current
        let now = Date()
        let key = { (offset: Int) in WidgetSnapshot.dateKey(calendar.date(byAdding: .day, value: offset, to: now) ?? now) }
        var snapshot = WidgetSnapshot(
            v: WidgetSnapshot.version,
            updatedAt: "",
            endDate: key(19),
            monthLabel: italian ? "Dicembre" : "December",
            hidden: false,
            labels: previewLabels,
            balance: money("1.015,15 €", "€1,015.15"),
            negative: false,
            spent: money("1.084,85 €", "€1,084.85"),
            days: [WidgetSnapshot.Day(
                date: key(0),
                perDay: money("50,76 €", "€50.76"),
                caption: italian ? "al giorno per 20 giorni" : "a day for 20 days",
                perDayShort: money("50 €", "€50")
            )]
        )
        snapshot.startDate = key(-11)
        snapshot.income = money("2.100,00 €", "€2,100.00")
        snapshot.spentShare = 0.52
        snapshot.daily = [42, 18, 0, 96, 31, 12, 64, 0, 27, 140, 55, 23]
        snapshot.comparison = italian ? "Uscite −12% rispetto a novembre" : "Expenses −12% vs November"
        snapshot.upcomingUntil = key(35)
        snapshot.upcoming = [
            WidgetSnapshot.Upcoming(date: key(0), day: "", title: italian ? "Palestra" : "Gym", amount: money("−39,00 €", "−€39.00"), income: false, confirm: false),
            WidgetSnapshot.Upcoming(date: key(1), day: "", title: "Netflix", amount: money("−12,99 €", "−€12.99"), income: false, confirm: false),
            WidgetSnapshot.Upcoming(date: key(4), day: italian ? "ven 19 dic" : "Fri, Dec 19", title: italian ? "Affitto" : "Rent", amount: money("−650,00 €", "−€650.00"), income: false, confirm: true),
            WidgetSnapshot.Upcoming(date: key(9), day: italian ? "mer 24 dic" : "Wed, Dec 24", title: italian ? "Stipendio" : "Salary", amount: money("+2.100,00 €", "+€2,100.00"), income: true, confirm: false),
        ]
        snapshot.budgets = [
            WidgetSnapshot.Budget(id: "alimentazione", name: italian ? "Ristoranti" : "Eating out", spent: money("188 €", "€188"), limit: money("200 €", "€200"),
                  ratio: 0.94, status: "near", caption: italian ? "Restano 12 €" : "€12 left"),
            WidgetSnapshot.Budget(id: "supermercato", name: italian ? "Supermercato" : "Groceries", spent: money("240 €", "€240"), limit: money("400 €", "€400"),
                  ratio: 0.6, status: "ok", caption: italian ? "Restano 160 €" : "€160 left"),
            WidgetSnapshot.Budget(id: "trasporti", name: italian ? "Trasporti" : "Transport", spent: money("35 €", "€35"), limit: money("120 €", "€120"),
                  ratio: 0.29, status: "ok", caption: italian ? "Restano 85 €" : "€85 left"),
        ]
        snapshot.goals = [
            WidgetSnapshot.Goal(id: "preview", name: italian ? "Viaggio in Giappone" : "Trip to Japan", emoji: "✈️", saved: money("1.200 €", "€1,200"),
                  target: money("3.000 €", "€3,000"), ratio: 0.4, reached: false,
                  caption: italian ? "Mancano 1.800 €" : "€1,800 to go", due: italian ? "entro giu 2027" : "by Jun 2027"),
        ]
        return snapshot
    }
}
