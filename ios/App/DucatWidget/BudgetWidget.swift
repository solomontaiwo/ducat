import AppIntents
import SwiftUI
import WidgetKit

// The month's budgets: what each category has spent against its limit. The
// medium and large sizes list the ones closest to the limit first; the small
// and Lock Screen sizes show one, chosen when editing the widget or, by
// default, the one closest to its limit. The figures change only when the app
// writes a new summary; the day after the month ends it asks to open the app.

struct BudgetEntity: AppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Budget"
    static var defaultQuery = BudgetEntityQuery()

    let id: String
    let name: String

    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

struct BudgetEntityQuery: EntityQuery {
    func entities(for identifiers: [BudgetEntity.ID]) async throws -> [BudgetEntity] {
        all().filter { identifiers.contains($0.id) }
    }

    func suggestedEntities() async throws -> [BudgetEntity] { all() }

    private func all() -> [BudgetEntity] {
        (WidgetSnapshot.read()?.budgets ?? []).map { BudgetEntity(id: $0.id, name: $0.name) }
    }
}

struct BudgetWidgetIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Budget"
    static var description = IntentDescription("Scegli il budget da mostrare nei formati piccoli e nella schermata di blocco.")

    @Parameter(title: "Budget") var budget: BudgetEntity?

    init() {}
}

struct BudgetEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot?
    let selectedID: String?

    /// The month is over: the figures belong to the previous one.
    var isStale: Bool {
        guard let end = snapshot?.endDate else { return true }
        return WidgetSnapshot.dateKey(date) > end
    }

    var budgets: [WidgetSnapshot.Budget]? { isStale ? nil : snapshot?.budgets }

    /// The chosen budget, or the one closest to its limit.
    var selected: WidgetSnapshot.Budget? {
        guard let budgets else { return nil }
        return budgets.first { $0.id == selectedID } ?? budgets.first
    }

    static let preview = BudgetEntry(date: Date(), snapshot: Copy.previewSnapshot, selectedID: nil)
}

struct BudgetProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> BudgetEntry { .preview }

    func snapshot(for configuration: BudgetWidgetIntent, in context: Context) async -> BudgetEntry {
        let snapshot = WidgetSnapshot.read()
        if context.isPreview && snapshot?.budgets?.isEmpty != false { return .preview }
        return BudgetEntry(date: Date(), snapshot: snapshot, selectedID: configuration.budget?.id)
    }

    func timeline(for configuration: BudgetWidgetIntent, in context: Context) async -> Timeline<BudgetEntry> {
        let now = Date()
        let snapshot = WidgetSnapshot.read()
        var entries = [BudgetEntry(date: now, snapshot: snapshot, selectedID: configuration.budget?.id)]
        if let after = WidgetDates.dayAfterMonth(snapshot), after > now {
            entries.append(BudgetEntry(date: after, snapshot: snapshot, selectedID: configuration.budget?.id))
        }
        return Timeline(entries: entries, policy: .never)
    }
}

private extension WidgetSnapshot.Budget {
    var tint: Color {
        switch status {
        case "over": return Brand.over
        case "near": return Brand.near
        default: return Brand.accent
        }
    }

    var percent: String { "\(Int((ratio * 100).rounded()))%" }
}

struct BudgetWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: BudgetEntry

    private var title: String { entry.snapshot?.labels.budgets ?? Copy.budgets }

    var body: some View {
        Group {
            switch family {
            case .accessoryCircular: circular
            case .accessoryRectangular: rectangular
            case .systemSmall: small
            default: list
            }
        }
        .widgetURL(Links.budgets)
    }

    /// Hidden amounts, no summary, a month that is over or no budget at all.
    @ViewBuilder
    private var unavailable: some View {
        if let snapshot = entry.snapshot, snapshot.hidden {
            Label(snapshot.labels.hidden, systemImage: "eye.slash")
                .font(.footnote.weight(.semibold)).foregroundStyle(.secondary).lineLimit(2)
        } else if entry.budgets == nil {
            StaleNotice(text: entry.snapshot?.labels.stale ?? Copy.open)
        } else {
            Text(entry.snapshot?.labels.noBudgets ?? Copy.noBudgets)
                .font(.footnote.weight(.semibold)).foregroundStyle(.secondary).lineLimit(3)
        }
    }

    // MARK: Home Screen

    private var small: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let budget = entry.selected, entry.snapshot?.hidden == false {
                WidgetHeader(title: budget.name, systemImage: "chart.pie")
                Spacer(minLength: 0)
                Text(budget.percent)
                    .font(.system(.largeTitle, design: .rounded).weight(.bold))
                    .foregroundStyle(budget.tint)
                    .minimumScaleFactor(0.6)
                    .lineLimit(1)
                    .privacySensitive()
                ProgressBar(value: budget.ratio, tint: budget.tint)
                Text("\(budget.spent) / \(budget.limit)")
                    .font(.caption.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
                    .privacySensitive()
                Text(budget.caption)
                    .font(.caption2).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8)
                    .privacySensitive()
            } else {
                WidgetHeader(title: title, systemImage: "chart.pie")
                unavailable
                Spacer(minLength: 0)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .containerBackground(.background, for: .widget)
    }

    private var list: some View {
        let limit = family == .systemLarge ? 7 : 3
        return VStack(alignment: .leading, spacing: family == .systemLarge ? 12 : 8) {
            WidgetHeader(title: title, systemImage: "chart.pie")
            if let budgets = entry.budgets, !budgets.isEmpty, entry.snapshot?.hidden == false {
                ForEach(Array(budgets.prefix(limit).enumerated()), id: \.offset) { _, budget in
                    row(budget)
                }
            } else {
                unavailable
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .containerBackground(.background, for: .widget)
    }

    private func row(_ budget: WidgetSnapshot.Budget) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(budget.name).font(.subheadline.weight(.semibold)).lineLimit(1)
                Spacer(minLength: 4)
                Text("\(budget.spent) / \(budget.limit)")
                    .font(.caption.weight(.semibold)).monospacedDigit().foregroundStyle(.secondary).lineLimit(1)
                    .privacySensitive()
            }
            ProgressBar(value: budget.ratio, tint: budget.tint)
            if family == .systemLarge {
                Text(budget.caption).font(.caption2).foregroundStyle(budget.status == "ok" ? .secondary : budget.tint).lineLimit(1)
                    .privacySensitive()
            }
        }
    }

    // MARK: Lock Screen

    @ViewBuilder
    private var circular: some View {
        if let budget = entry.selected, entry.snapshot?.hidden == false {
            Gauge(value: min(1, max(0, budget.ratio))) {
                Text(budget.name)
            } currentValueLabel: {
                Text(budget.percent).privacySensitive()
            }
            .gaugeStyle(.accessoryCircularCapacity)
            .containerBackground(.clear, for: .widget)
        } else {
            ZStack {
                AccessoryWidgetBackground()
                Image(systemName: entry.snapshot?.hidden == true ? "eye.slash" : "chart.pie").font(.title3)
            }
            .containerBackground(.clear, for: .widget)
        }
    }

    @ViewBuilder
    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 2) {
            if let budget = entry.selected, entry.snapshot?.hidden == false {
                HStack {
                    Text(budget.name).font(.headline).lineLimit(1).widgetAccentable()
                    Spacer(minLength: 4)
                    Text(budget.percent).font(.headline).privacySensitive()
                }
                Gauge(value: min(1, max(0, budget.ratio))) { EmptyView() }
                    .gaugeStyle(.accessoryLinearCapacity)
                Text(budget.caption).font(.caption2).lineLimit(1).privacySensitive()
            } else {
                Text(title).font(.headline).widgetAccentable()
                Text(entry.snapshot?.hidden == true
                     ? entry.snapshot!.labels.hidden
                     : (entry.budgets == nil ? (entry.snapshot?.labels.stale ?? Copy.open) : (entry.snapshot?.labels.noBudgets ?? Copy.noBudgets)))
                    .font(.caption).lineLimit(2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .containerBackground(.clear, for: .widget)
    }
}

struct BudgetWidget: Widget {
    let kind = "DucatBudgetWidget"

    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: kind, intent: BudgetWidgetIntent.self, provider: BudgetProvider()) { entry in
            BudgetWidgetView(entry: entry)
        }
        .configurationDisplayName(Copy.budgets)
        .description(Copy.budgetDescription)
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular])
    }
}
