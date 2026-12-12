import SwiftUI
import UIKit
import WidgetKit

// The month at a glance: what is left, what can be spent today to reach the
// end of the month, and (medium size) buttons to add a movement. It reads the
// summary the app writes into the shared App Group (WidgetSnapshot); the
// timeline moves on at midnight with one entry per remaining day, and the app
// asks for a reload whenever the figures change.

struct DucatEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot?

    var day: WidgetSnapshot.Day? { snapshot?.day(for: date) }

    static let preview = DucatEntry(date: Date(), snapshot: WidgetSnapshot(
        v: WidgetSnapshot.version,
        updatedAt: "",
        endDate: WidgetSnapshot.dateKey(Date()),
        monthLabel: Copy.previewMonth,
        hidden: false,
        labels: Copy.previewLabels,
        balance: Copy.previewBalance,
        negative: false,
        spent: Copy.previewSpent,
        days: [WidgetSnapshot.Day(date: WidgetSnapshot.dateKey(Date()), perDay: Copy.previewPerDay, caption: Copy.previewCaption)]
    ))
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
        if let endKey = snapshot?.endDate, let end = WidgetSnapshot.date(fromKey: endKey, calendar: calendar),
           let after = calendar.date(byAdding: .day, value: 1, to: end), after > now {
            entries.append(DucatEntry(date: after, snapshot: snapshot))
        }
        completion(Timeline(entries: entries, policy: .never))
    }
}

// MARK: - Views

private enum Brand {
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
}

private enum Links {
    static let overview = URL(string: "ducat://dashboard")!
    static let expense = URL(string: "ducat://quick-add?type=expense")!
    static let income = URL(string: "ducat://quick-add?type=income")!
}

struct DucatWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: DucatEntry

    var body: some View {
        Group {
            switch family {
            case .accessoryInline: inline
            case .accessoryRectangular: rectangular
            case .systemMedium: medium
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
                addButton(entry.snapshot?.labels.expense ?? Copy.expense, systemImage: "arrow.up.right", url: Links.expense)
                addButton(entry.snapshot?.labels.income ?? Copy.income, systemImage: "arrow.down.left", url: Links.income)
            }
            .frame(width: 112)
        }
        .containerBackground(Brand.hero, for: .widget)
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

    @ViewBuilder
    private var inline: some View {
        if let snapshot = entry.snapshot, !snapshot.hidden, let perDay = entry.day?.perDay {
            Label(perDay, systemImage: "creditcard").privacySensitive()
        } else {
            Label("Ducat", systemImage: "creditcard")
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
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline])
    }
}

@main
struct DucatWidgetBundle: WidgetBundle {
    var body: some Widget {
        DucatWidget()
    }
}

// MARK: - Copy before the app has written anything

/// The widget gallery and the first run happen before the app has passed its
/// labels: these follow the system language, Italian when unknown.
enum Copy {
    private static let language: String = {
        let code = Locale.preferredLanguages.first.map { String($0.prefix(2)) } ?? "it"
        return ["it", "en", "es", "fr", "de", "pt", "nl", "pl", "sv", "ro"].contains(code) ? code : "en"
    }()

    private static func pick(_ values: [String: String]) -> String { values[language] ?? values["en"] ?? "" }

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

    // Sample figures for the widget gallery.
    static let previewMonth = language == "it" ? "Dicembre" : "December"
    static let previewBalance = language == "it" ? "1.015,15 €" : "€1,015.15"
    static let previewSpent = language == "it" ? "1.084,85 €" : "€1,084.85"
    static let previewPerDay = language == "it" ? "50,76 €" : "€50.76"
    static let previewCaption = language == "it" ? "al giorno per 20 giorni" : "a day for 20 days"
    static var previewLabels: WidgetSnapshot.Labels {
        language == "it"
            ? .init(remaining: "Ti restano", perDay: "Oggi puoi spendere", spent: "Uscite", expense: expense, income: income,
                    hidden: "Importi nascosti", stale: "Apri Ducat per aggiornare", overspent: "Nessun margine")
            : .init(remaining: "Left this month", perDay: "You can spend today", spent: "Spent", expense: expense, income: income,
                    hidden: "Amounts hidden", stale: "Open Ducat to update", overspent: "No room left")
    }
}
