import Foundation

/// The App Group shared by the app and the widget extension.
enum DucatAppGroup {
    static let identifier = "group.com.ducatapp.ducat"

    static var containerURL: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: identifier)
    }
}

/// A summary of the current month, written by the app (see src/platform/widget.js)
/// and read by the widgets and the "how much can I spend today" shortcut.
///
/// It holds figures already formatted in the account currency and labels in
/// the app language: the month's totals, the daily expense totals, the
/// recurring movements due in the coming weeks, the budgets and the savings
/// goals. Never single movements. With amounts hidden in the app it holds no
/// amounts, names or ratios at all.
///
/// Every field added after the first version is optional, so the format stays
/// at version 1: an older widget ignores them and a newer one reads an older
/// summary without them.
struct WidgetSnapshot: Codable, Equatable {
    struct Labels: Codable, Equatable {
        let remaining: String
        let perDay: String
        let spent: String
        let expense: String
        let income: String
        let hidden: String
        let stale: String
        let overspent: String
        var incomeTotal: String?
        var daily: String?
        var upcoming: String?
        var noUpcoming: String?
        var today: String?
        var tomorrow: String?
        var toConfirm: String?
        var budgets: String?
        var noBudgets: String?
        var goals: String?
        var noGoals: String?
    }

    struct Day: Codable, Equatable {
        let date: String
        /// What can be spent each day until the end of the month; nil with no margin left.
        let perDay: String?
        let caption: String
        /// `perDay` without cents, for the smallest widgets.
        var perDayShort: String?
    }

    /// A recurring movement due soon. `day` is its date written out ("Fri 19 Dec").
    struct Upcoming: Codable, Equatable {
        let date: String
        let day: String
        let title: String
        let amount: String
        let income: Bool
        /// The rule asks before registering: once its date has passed it waits.
        let confirm: Bool
    }

    struct Budget: Codable, Equatable {
        let id: String
        let name: String
        let spent: String
        let limit: String
        let ratio: Double
        /// "ok", "near" or "over".
        let status: String
        let caption: String
    }

    struct Goal: Codable, Equatable {
        let id: String
        let name: String
        let emoji: String?
        let saved: String
        let target: String
        let ratio: Double
        let reached: Bool
        let caption: String
        let due: String?
    }

    static let version = 1
    private static let fileName = "WidgetSnapshot.json"
    private static let maxBytes = 64 * 1024

    let v: Int
    let updatedAt: String
    let endDate: String
    let monthLabel: String
    let hidden: Bool
    let labels: Labels
    let balance: String?
    let negative: Bool?
    let spent: String?
    let days: [Day]?
    var startDate: String?
    var income: String?
    /// Expenses over income so far, nil without income.
    var spentShare: Double?
    /// Expenses of each day of the month so far, from `startDate`.
    var daily: [Double]?
    var comparison: String?
    /// Last day the `upcoming` list covers.
    var upcomingUntil: String?
    var upcoming: [Upcoming]?
    var budgets: [Budget]?
    var goals: [Goal]?

    private static var fileURL: URL? {
        DucatAppGroup.containerURL?.appending(path: fileName)
    }

    static func read() -> WidgetSnapshot? {
        guard let url = fileURL, let data = try? Data(contentsOf: url) else { return nil }
        guard let snapshot = try? JSONDecoder().decode(Self.self, from: data), snapshot.v == version else { return nil }
        return snapshot
    }

    /// Validates the JSON sent by the web app before writing it.
    static func write(_ data: Data) throws {
        guard data.count <= maxBytes, let url = fileURL else { throw CocoaError(.fileWriteUnknown) }
        let snapshot = try JSONDecoder().decode(Self.self, from: data)
        guard snapshot.v == version else { throw CocoaError(.fileWriteUnknown) }
        // Readable by the widget once the device has been unlocked after a restart.
        try JSONEncoder().encode(snapshot).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    static func remove() {
        guard let url = fileURL else { return }
        try? FileManager.default.removeItem(at: url)
    }

    /// The entry of a given day, or nil once the month is over (or never written).
    func day(for date: Date, calendar: Calendar = .current) -> Day? {
        let key = Self.dateKey(date, calendar: calendar)
        return days?.first { $0.date == key }
    }

    /// The recurring movements still to come on a given day, overdue ones that
    /// wait for confirmation included; nil once the list no longer covers it.
    func upcomingItems(on date: Date, calendar: Calendar = .current) -> [Upcoming]? {
        guard let upcoming, let until = upcomingUntil else { return nil }
        let key = Self.dateKey(date, calendar: calendar)
        guard key <= until else { return nil }
        return upcoming.filter { $0.date >= key || $0.confirm }
    }

    /// How much of the month has gone by on a given day, today included (0...1).
    func monthProgress(on date: Date, calendar: Calendar = .current) -> Double? {
        guard let startKey = startDate, let start = Self.date(fromKey: startKey, calendar: calendar),
              let end = Self.date(fromKey: endDate, calendar: calendar) else { return nil }
        let total = (calendar.dateComponents([.day], from: start, to: end).day ?? 0) + 1
        let elapsed = (calendar.dateComponents([.day], from: start, to: calendar.startOfDay(for: date)).day ?? 0) + 1
        guard total > 0 else { return nil }
        return min(1, max(0, Double(elapsed) / Double(total)))
    }

    /// The month's days, from `startDate` to `endDate` (the days so far without a start date).
    func monthLength(calendar: Calendar = .current) -> Int {
        guard let startKey = startDate, let start = Self.date(fromKey: startKey, calendar: calendar),
              let end = Self.date(fromKey: endDate, calendar: calendar),
              let span = calendar.dateComponents([.day], from: start, to: end).day else { return daily?.count ?? 0 }
        return max(span + 1, daily?.count ?? 0)
    }

    static func dateKey(_ date: Date, calendar: Calendar = .current) -> String {
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    static func date(fromKey key: String, calendar: Calendar = .current) -> Date? {
        let parts = key.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    }
}
