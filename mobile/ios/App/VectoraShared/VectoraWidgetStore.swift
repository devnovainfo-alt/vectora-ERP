import Foundation
import Security
import WidgetKit

struct VectoraWidgetSession: Codable, Equatable {
    var token: String
    var server: String
    var revision: String
}

struct VectoraWidgetUser: Codable {
    var id: String
    var name: String
}

struct VectoraWidgetItem: Codable, Identifiable {
    var id: String
    var kind: String?
    var title: String
    var date: String
    var time: String?
    var status: String?
    var done: Bool
    var subtitle: String?
    var noDueDate: Bool?
    var priorityLabel: String?
    var project: String?
    var canChange: Bool?
}

struct VectoraWidgetCalendar: Codable {
    var month: String
    var items: [VectoraWidgetItem]
}

struct VectoraWidgetTasks: Codable {
    var today: String
    var allowed: Bool
    var items: [VectoraWidgetItem]
}

struct VectoraWidgetData: Codable {
    var user: VectoraWidgetUser
    var syncedAt: String
    var calendar: VectoraWidgetCalendar
    var tasks: VectoraWidgetTasks
}

struct VectoraWidgetState: Codable {
    var revision: String = ""
    var tab: String = "calendar"
    var month: String = ""
    var selected: String = ""
    var taskFilter: String = "today"
    var scope: String = "mine"
    var taskScope: String = "mine"
    var data: VectoraWidgetData?
    var offline: Bool = false
    var message: String = ""
}

enum VectoraWidgetStore {
    static let group = "group.digital.vectora.erp"
    static let kind = "VectoraAgendaWidget"

    static var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 3600)!
        calendar.firstWeekday = 2
        calendar.locale = Locale(identifier: "fr_FR")
        return calendar
    }

    static func format(_ date: Date, _ pattern: String) -> String {
        let formatter = DateFormatter()
        formatter.calendar = calendar
        formatter.locale = Locale(identifier: "fr_FR")
        formatter.timeZone = calendar.timeZone
        formatter.dateFormat = pattern
        return formatter.string(from: date)
    }

    static func today(_ date: Date = Date()) -> String {
        format(date, "yyyy-MM-dd")
    }

    static func date(_ day: String) -> Date {
        let parts = day.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return Date() }
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12)) ?? Date()
    }

    static func capital(_ value: String) -> String {
        value.prefix(1).uppercased() + value.dropFirst()
    }

    private static var directory: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    }

    private static func coordinated<T>(_ action: (URL) -> T) -> T? {
        guard let directory = directory else { return nil }
        let url = directory.appendingPathComponent("vectora-agenda-widget.json")
        var result: T?
        var error: NSError?
        NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: url, options: .forMerging, error: &error) { coordinatedURL in
            result = action(coordinatedURL)
        }
        return result
    }

    private static func readState(_ url: URL) -> VectoraWidgetState {
        guard let data = try? Data(contentsOf: url),
              let state = try? JSONDecoder().decode(VectoraWidgetState.self, from: data) else {
            return VectoraWidgetState()
        }
        return state
    }

    private static func writeState(_ state: VectoraWidgetState, _ url: URL) {
        guard let data = try? JSONEncoder().encode(state) else { return }
        try? data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        var protectedURL = url
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? protectedURL.setResourceValues(values)
    }

    private static var keychainQuery: [String: Any] {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "digital.vectora.erp.widget",
            kSecAttrAccount as String: "session"
        ]
        if let group = Bundle.main.object(forInfoDictionaryKey: "VectoraKeychainGroup") as? String {
            query[kSecAttrAccessGroup as String] = group
        }
        return query
    }

    private static func readSession() -> VectoraWidgetSession? {
        var query = keychainQuery
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data else { return nil }
        return try? JSONDecoder().decode(VectoraWidgetSession.self, from: data)
    }

    static func expired(_ token: String) -> Bool {
        let parts = token.split(separator: ".")
        guard parts.count == 3 else { return true }
        var encoded = String(parts[1]).replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while encoded.count % 4 != 0 { encoded += "=" }
        guard let data = Data(base64Encoded: encoded),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let exp = json["exp"] as? Double else { return true }
        return exp <= Date().timeIntervalSince1970
    }

    private static func erase(_ url: URL) {
        SecItemDelete(keychainQuery as CFDictionary)
        try? FileManager.default.removeItem(at: url)
    }

    static func reload() {
        WidgetCenter.shared.reloadTimelines(ofKind: kind)
    }

    static func clear() {
        _ = coordinated { url in erase(url) }
        reload()
    }

    static func setSession(token: String?, server: String) {
        _ = coordinated { url in
            guard let token = token, !token.isEmpty, !expired(token) else {
                erase(url)
                return
            }
            if let current = readSession(), current.token == token, current.server == server {
                return
            }
            erase(url)
            let session = VectoraWidgetSession(token: token, server: server, revision: UUID().uuidString)
            guard let data = try? JSONEncoder().encode(session) else { return }
            var query = keychainQuery
            query[kSecValueData as String] = data
            query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            if SecItemAdd(query as CFDictionary, nil) == errSecSuccess {
                var state = VectoraWidgetState()
                state.revision = session.revision
                writeState(state, url)
            }
        }
    }

    static func snapshot() -> (VectoraWidgetSession?, VectoraWidgetState) {
        let result = coordinated { url -> (VectoraWidgetSession?, VectoraWidgetState) in
            guard let session = readSession(), !expired(session.token) else {
                erase(url)
                return (nil, VectoraWidgetState())
            }
            let state = readState(url)
            if state.revision != session.revision {
                var fresh = VectoraWidgetState()
                fresh.revision = session.revision
                return (session, fresh)
            }
            return (session, state)
        }
        return result ?? (nil, VectoraWidgetState())
    }

    static func update(revision: String? = nil, _ change: (inout VectoraWidgetState) -> Void) {
        _ = coordinated { url in
            guard let session = readSession(), !expired(session.token) else {
                erase(url)
                return
            }
            if let revision = revision, revision != session.revision { return }
            var state = readState(url)
            if state.revision != session.revision {
                state = VectoraWidgetState()
                state.revision = session.revision
            }
            change(&state)
            writeState(state, url)
        }
    }

    static func month(_ state: VectoraWidgetState) -> String {
        state.month.isEmpty ? String(today().prefix(7)) : state.month
    }

    static func selected(_ state: VectoraWidgetState) -> String {
        state.selected.isEmpty ? today() : state.selected
    }

    private final class NoRedirect: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask,
                        willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest,
                        completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }

    private static func request(_ session: VectoraWidgetSession, path: String, body: Data? = nil) async throws -> (Data, Int) {
        guard let url = URL(string: session.server + path) else { throw URLError(.badURL) }
        var request = URLRequest(url: url)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.timeoutInterval = 15
        request.httpShouldHandleCookies = false
        request.setValue("boostera_session=" + session.token, forHTTPHeaderField: "Cookie")
        if let body = body {
            request.httpMethod = "POST"
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        let client = URLSession(configuration: configuration)
        defer { client.finishTasksAndInvalidate() }
        let (data, response) = try await client.data(for: request, delegate: NoRedirect())
        guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        return (data, http.statusCode)
    }

    private static func invalidate(_ session: VectoraWidgetSession) {
        _ = coordinated { url in
            if readSession()?.revision == session.revision { erase(url) }
        }
    }

    static func sync(reloadWidget: Bool = true) async {
        defer { if reloadWidget { reload() } }
        let (session, state) = snapshot()
        guard let session = session else {
            return
        }
        let requestedMonth = month(state)
        do {
            let path = "/api/mobile/widget?month=\(requestedMonth)&scope=\(state.scope)&taskScope=\(state.taskScope)"
            let (body, status) = try await request(session, path: path)
            if status == 401 || status == 403 || (300..<400).contains(status) {
                invalidate(session)
            } else if status == 200 {
                let data = try JSONDecoder().decode(VectoraWidgetData.self, from: body)
                update(revision: session.revision) { current in
                    guard month(current) == requestedMonth,
                          current.scope == state.scope,
                          current.taskScope == state.taskScope else { return }
                    current.data = data
                    current.offline = false
                    current.message = ""
                }
            } else {
                throw URLError(.badServerResponse)
            }
        } catch {
            update(revision: session.revision) { current in
                current.offline = true
            }
        }
    }

    static func toggle(id: String, done: Bool, userId: String) async {
        let (session, state) = snapshot()
        guard let session = session, !state.offline, state.data?.user.id == userId else { return }
        var failure = ""
        do {
            let body = try JSONSerialization.data(withJSONObject: [
                "id": id, "done": done, "scope": state.taskScope, "userId": userId
            ])
            let (_, status) = try await request(session, path: "/api/desktop/tasks", body: body)
            if status == 401 || (300..<400).contains(status) {
                invalidate(session)
                reload()
                return
            }
            if status != 200 {
                failure = status == 403 ? "Vous ne pouvez pas modifier cette tâche." : "Impossible de modifier la tâche."
            }
        } catch {
            failure = "Modification non confirmée. Vérifiez votre connexion."
        }
        await sync()
        if !failure.isEmpty {
            update(revision: session.revision) { $0.message = failure }
            reload()
        }
    }
}
