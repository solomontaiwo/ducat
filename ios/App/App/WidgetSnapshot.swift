import Foundation

/// The App Group shared by the app and the widget extension.
enum DucatAppGroup {
    static let identifier = "group.com.ducatapp.ducat"

    static var containerURL: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: identifier)
    }
}

/// A summary of the current month, written by the app (see src/platform/widget.js)
/// and read by the widget and the "how much can I spend today" shortcut.
///
/// It holds only figures already formatted in the account currency and labels
/// in the app language: no movements, descriptions or categories. With amounts
/// hidden in the app it holds no amounts at all.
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
    }

    struct Day: Codable, Equatable {
        let date: String
        /// What can be spent each day until the end of the month; nil with no margin left.
        let perDay: String?
        let caption: String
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
