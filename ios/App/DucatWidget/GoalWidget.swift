import AppIntents
import SwiftUI
import WidgetKit

// A savings goal: how much is put aside, what is missing and by when. The
// goal is chosen when editing the widget; by default it is the first one not
// reached yet. Goals do not follow the month, so the widget changes only when
// the app writes a new summary.

struct GoalEntity: AppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Obiettivo"
    static var defaultQuery = GoalEntityQuery()

    let id: String
    let name: String
    let emoji: String?

    var displayRepresentation: DisplayRepresentation {
        let label = [emoji, name].compactMap { $0 }.joined(separator: " ")
        return DisplayRepresentation(title: "\(label)")
    }
}

struct GoalEntityQuery: EntityQuery {
    func entities(for identifiers: [GoalEntity.ID]) async throws -> [GoalEntity] {
        all().filter { identifiers.contains($0.id) }
    }

    func suggestedEntities() async throws -> [GoalEntity] { all() }

    private func all() -> [GoalEntity] {
        (WidgetSnapshot.read()?.goals ?? []).map { GoalEntity(id: $0.id, name: $0.name, emoji: $0.emoji) }
    }
}

struct GoalWidgetIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Obiettivo"
    static var description = IntentDescription("Scegli l’obiettivo di risparmio da mostrare.")

    @Parameter(title: "Obiettivo") var goal: GoalEntity?

    init() {}
}

struct GoalEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot?
    let selectedID: String?

    /// The chosen goal, or the first one not reached yet.
    var goal: WidgetSnapshot.Goal? {
        guard let goals = snapshot?.goals else { return nil }
        return goals.first { $0.id == selectedID } ?? goals.first { !$0.reached } ?? goals.first
    }

    static let preview = GoalEntry(date: Date(), snapshot: Copy.previewSnapshot, selectedID: nil)
}

struct GoalProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> GoalEntry { .preview }

    func snapshot(for configuration: GoalWidgetIntent, in context: Context) async -> GoalEntry {
        let snapshot = WidgetSnapshot.read()
        if context.isPreview && snapshot?.goals?.isEmpty != false { return .preview }
        return GoalEntry(date: Date(), snapshot: snapshot, selectedID: configuration.goal?.id)
    }

    func timeline(for configuration: GoalWidgetIntent, in context: Context) async -> Timeline<GoalEntry> {
        let entry = GoalEntry(date: Date(), snapshot: WidgetSnapshot.read(), selectedID: configuration.goal?.id)
        return Timeline(entries: [entry], policy: .never)
    }
}

private extension WidgetSnapshot.Goal {
    var percent: String { "\(Int((min(1, ratio) * 100).rounded()))%" }
    var label: String { [emoji, name].compactMap { $0 }.joined(separator: " ") }
    var tint: Color { reached ? Brand.income : Brand.accent }
}

struct GoalWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: GoalEntry

    private var title: String { entry.snapshot?.labels.goals ?? Copy.goals }

    var body: some View {
        Group {
            switch family {
            case .accessoryCircular: circular
            case .accessoryRectangular: rectangular
            case .systemMedium: medium
            default: small
            }
        }
        .widgetURL(Links.goals)
    }

    @ViewBuilder
    private var unavailable: some View {
        if let snapshot = entry.snapshot, snapshot.hidden {
            Label(snapshot.labels.hidden, systemImage: "eye.slash")
                .font(.footnote.weight(.semibold)).foregroundStyle(.secondary).lineLimit(2)
        } else if entry.snapshot?.goals == nil {
            StaleNotice(text: entry.snapshot?.labels.stale ?? Copy.open)
        } else {
            Text(entry.snapshot?.labels.noGoals ?? Copy.noGoals)
                .font(.footnote.weight(.semibold)).foregroundStyle(.secondary).lineLimit(3)
        }
    }

    /// The ring with the emoji (or the percentage) in the middle.
    private func ring(_ goal: WidgetSnapshot.Goal, size: CGFloat) -> some View {
        ZStack {
            ProgressRing(value: goal.ratio, lineWidth: size > 70 ? 8 : 6, tint: goal.tint)
            if let emoji = goal.emoji {
                Text(emoji).font(.system(size: size * 0.32))
            } else {
                Text(goal.percent).font(.system(size: size * 0.22, weight: .bold, design: .rounded)).privacySensitive()
            }
        }
        .frame(width: size, height: size)
    }

    // MARK: Home Screen

    private var small: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let goal = entry.goal {
                HStack(alignment: .top) {
                    ring(goal, size: 58)
                    Spacer(minLength: 4)
                    Text(goal.percent)
                        .font(.system(.title3, design: .rounded).weight(.bold))
                        .foregroundStyle(goal.tint)
                        .privacySensitive()
                }
                Spacer(minLength: 0)
                Text(goal.name).font(.subheadline.weight(.semibold)).lineLimit(1).privacySensitive()
                Text(goal.caption).font(.caption).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8)
                    .privacySensitive()
            } else {
                WidgetHeader(title: title, systemImage: "flag")
                unavailable
                Spacer(minLength: 0)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .containerBackground(.background, for: .widget)
    }

    private var medium: some View {
        HStack(spacing: 16) {
            if let goal = entry.goal {
                ring(goal, size: 112)
                VStack(alignment: .leading, spacing: 4) {
                    WidgetHeader(title: title, systemImage: "flag")
                    Text(goal.name).font(.headline).lineLimit(2).privacySensitive()
                    Text("\(goal.saved) / \(goal.target)")
                        .font(.subheadline.weight(.semibold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.7)
                        .privacySensitive()
                    ProgressBar(value: goal.ratio, tint: goal.tint)
                    Text(goal.caption).font(.caption).foregroundStyle(goal.reached ? goal.tint : .secondary).lineLimit(1)
                        .privacySensitive()
                    if let due = goal.due {
                        Text(due).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                VStack(alignment: .leading, spacing: 6) {
                    WidgetHeader(title: title, systemImage: "flag")
                    unavailable
                    Spacer(minLength: 0)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        }
        .containerBackground(.background, for: .widget)
    }

    // MARK: Lock Screen

    @ViewBuilder
    private var circular: some View {
        if let goal = entry.goal {
            Gauge(value: min(1, max(0, goal.ratio))) {
                Text(goal.name)
            } currentValueLabel: {
                if let emoji = goal.emoji {
                    Text(emoji)
                } else {
                    Text(goal.percent).privacySensitive()
                }
            }
            .gaugeStyle(.accessoryCircularCapacity)
            .containerBackground(.clear, for: .widget)
        } else {
            ZStack {
                AccessoryWidgetBackground()
                Image(systemName: entry.snapshot?.hidden == true ? "eye.slash" : "flag").font(.title3)
            }
            .containerBackground(.clear, for: .widget)
        }
    }

    @ViewBuilder
    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 2) {
            if let goal = entry.goal {
                HStack {
                    Text(goal.label).font(.headline).lineLimit(1).widgetAccentable().privacySensitive()
                    Spacer(minLength: 4)
                    Text(goal.percent).font(.headline).privacySensitive()
                }
                Gauge(value: min(1, max(0, goal.ratio))) { EmptyView() }
                    .gaugeStyle(.accessoryLinearCapacity)
                Text(goal.caption).font(.caption2).lineLimit(1).privacySensitive()
            } else {
                Text(title).font(.headline).widgetAccentable()
                Text(entry.snapshot?.hidden == true
                     ? entry.snapshot!.labels.hidden
                     : (entry.snapshot?.goals == nil ? (entry.snapshot?.labels.stale ?? Copy.open) : (entry.snapshot?.labels.noGoals ?? Copy.noGoals)))
                    .font(.caption).lineLimit(2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .containerBackground(.clear, for: .widget)
    }
}

struct GoalWidget: Widget {
    let kind = "DucatGoalWidget"

    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: kind, intent: GoalWidgetIntent.self, provider: GoalProvider()) { entry in
            GoalWidgetView(entry: entry)
        }
        .configurationDisplayName(Copy.goals)
        .description(Copy.goalDescription)
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular])
    }
}
