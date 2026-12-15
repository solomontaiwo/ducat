import SwiftUI
import WidgetKit

// The recurring movements due in the coming weeks: "Tomorrow · Netflix
// −12,99 €". The summary lists every occurrence up to five weeks ahead, so
// the timeline moves on at midnight without the app; once that window is
// over, it asks to open the app.

struct UpcomingEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot?

    /// The items still to come on this entry's day, nil when the summary no longer covers it.
    var items: [WidgetSnapshot.Upcoming]? { snapshot?.upcomingItems(on: date) }

    static let preview = UpcomingEntry(date: Date(), snapshot: Copy.previewSnapshot)
}

struct UpcomingProvider: TimelineProvider {
    func placeholder(in context: Context) -> UpcomingEntry { .preview }

    func getSnapshot(in context: Context, completion: @escaping (UpcomingEntry) -> Void) {
        let snapshot = WidgetSnapshot.read()
        completion(context.isPreview && snapshot?.upcoming == nil ? .preview : UpcomingEntry(date: Date(), snapshot: snapshot))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<UpcomingEntry>) -> Void) {
        let now = Date()
        let calendar = Calendar.current
        let snapshot = WidgetSnapshot.read()
        var entries = [UpcomingEntry(date: now, snapshot: snapshot)]
        // A new day changes "today" and "tomorrow" and drops what has passed,
        // up to the day after the list ends, which asks to open the app.
        if let key = snapshot?.upcomingUntil, let until = WidgetSnapshot.date(fromKey: key, calendar: calendar),
           let after = calendar.date(byAdding: .day, value: 1, to: until) {
            for day in WidgetDates.midnights(after: now, through: after, calendar: calendar) {
                entries.append(UpcomingEntry(date: day, snapshot: snapshot))
            }
        }
        completion(Timeline(entries: entries, policy: .never))
    }
}

struct UpcomingWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: UpcomingEntry

    private var labels: WidgetSnapshot.Labels? { entry.snapshot?.labels }
    private var title: String { labels?.upcoming ?? Copy.upcoming }

    var body: some View {
        Group {
            switch family {
            case .accessoryRectangular: rectangular
            case .accessoryInline: inline
            default: home
            }
        }
        .widgetURL(Links.recurring)
    }

    /// "Today", "Tomorrow", the date, or "To confirm" for an overdue one.
    private func when(_ item: WidgetSnapshot.Upcoming) -> String {
        let calendar = Calendar.current
        let today = WidgetSnapshot.dateKey(entry.date, calendar: calendar)
        let tomorrow = WidgetSnapshot.dateKey(calendar.date(byAdding: .day, value: 1, to: entry.date) ?? entry.date, calendar: calendar)
        if item.date < today { return labels?.toConfirm ?? Copy.toConfirm }
        if item.date == today { return labels?.today ?? Copy.today }
        if item.date == tomorrow { return labels?.tomorrow ?? Copy.tomorrow }
        return item.day
    }

    private var limit: Int {
        switch family {
        case .systemSmall: return 2
        case .systemMedium: return 3
        default: return 7
        }
    }

    // MARK: Home Screen

    private var home: some View {
        VStack(alignment: .leading, spacing: family == .systemSmall ? 6 : 8) {
            WidgetHeader(title: title, systemImage: "calendar")
            content
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .containerBackground(.background, for: .widget)
    }

    @ViewBuilder
    private var content: some View {
        if let snapshot = entry.snapshot, snapshot.hidden {
            Label(snapshot.labels.hidden, systemImage: "eye.slash")
                .font(.footnote.weight(.semibold)).foregroundStyle(.secondary).lineLimit(2)
        } else if let items = entry.items {
            if items.isEmpty {
                Text(labels?.noUpcoming ?? Copy.noUpcoming)
                    .font(.footnote.weight(.semibold)).foregroundStyle(.secondary).lineLimit(3)
            } else {
                ForEach(Array(items.prefix(limit).enumerated()), id: \.offset) { _, item in
                    if family == .systemSmall {
                        compactRow(item)
                    } else {
                        row(item)
                    }
                }
            }
        } else {
            StaleNotice(text: entry.snapshot?.labels.stale ?? Copy.open)
        }
    }

    /// Two lines: the description, then when and how much.
    private func compactRow(_ item: WidgetSnapshot.Upcoming) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(item.title).font(.subheadline.weight(.semibold)).lineLimit(1).privacySensitive()
            HStack(spacing: 4) {
                Text(when(item)).foregroundStyle(item.date < WidgetSnapshot.dateKey(entry.date) ? Brand.near : .secondary)
                Text(item.amount).foregroundStyle(item.income ? Brand.income : .secondary).privacySensitive()
            }
            .font(.caption)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
        }
    }

    /// One line: when, the description and the amount.
    private func row(_ item: WidgetSnapshot.Upcoming) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(when(item))
                .font(.caption.weight(.semibold))
                .foregroundStyle(item.date < WidgetSnapshot.dateKey(entry.date) ? Brand.near : .secondary)
                .lineLimit(1)
                .frame(width: family == .systemLarge ? 96 : 84, alignment: .leading)
            Text(item.title)
                .font(.subheadline.weight(.semibold))
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
                .privacySensitive()
            Text(item.amount)
                .font(.subheadline.weight(.semibold))
                .monospacedDigit()
                .foregroundStyle(item.income ? Brand.income : .primary)
                .lineLimit(1)
                .privacySensitive()
        }
    }

    // MARK: Lock Screen

    @ViewBuilder
    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 1) {
            if let snapshot = entry.snapshot, !snapshot.hidden, let items = entry.items {
                if let item = items.first {
                    Text("\(when(item)) · \(item.amount)").font(.caption2).lineLimit(1).widgetAccentable().privacySensitive()
                    Text(item.title).font(.headline).lineLimit(1).privacySensitive()
                    if items.count > 1 {
                        Text("\(when(items[1])) · \(items[1].title)").font(.caption2).lineLimit(1).privacySensitive()
                    }
                } else {
                    Text(title).font(.headline).widgetAccentable()
                    Text(snapshot.labels.noUpcoming ?? Copy.noUpcoming).font(.caption).lineLimit(2)
                }
            } else {
                Text(title).font(.headline).widgetAccentable()
                Text(entry.snapshot?.hidden == true ? entry.snapshot!.labels.hidden : (entry.snapshot?.labels.stale ?? Copy.open))
                    .font(.caption).lineLimit(2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .containerBackground(.clear, for: .widget)
    }

    @ViewBuilder
    private var inline: some View {
        if let snapshot = entry.snapshot, !snapshot.hidden, let item = entry.items?.first {
            Label("\(when(item)) · \(item.title)", systemImage: "calendar").privacySensitive()
        } else {
            Label(title, systemImage: "calendar")
        }
    }
}

struct UpcomingWidget: Widget {
    let kind = "DucatUpcomingWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: UpcomingProvider()) { entry in
            UpcomingWidgetView(entry: entry)
        }
        .configurationDisplayName(Copy.upcoming)
        .description(Copy.upcomingDescription)
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryInline])
    }
}
