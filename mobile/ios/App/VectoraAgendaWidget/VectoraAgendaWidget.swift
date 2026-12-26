import WidgetKit
import SwiftUI
import AppIntents

struct VectoraAgendaEntry: TimelineEntry {
    let date: Date
    let signedIn: Bool
    let state: VectoraWidgetState
}

struct VectoraAgendaProvider: TimelineProvider {
    func placeholder(in context: Context) -> VectoraAgendaEntry {
        VectoraAgendaEntry(date: Date(), signedIn: false, state: VectoraWidgetState())
    }

    func getSnapshot(in context: Context, completion: @escaping (VectoraAgendaEntry) -> Void) {
        let (session, state) = VectoraWidgetStore.snapshot()
        completion(VectoraAgendaEntry(date: Date(), signedIn: session != nil, state: state))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<VectoraAgendaEntry>) -> Void) {
        Task {
            await VectoraWidgetStore.sync(reloadWidget: false)
            let (session, state) = VectoraWidgetStore.snapshot()
            let now = Date()
            var entries = [VectoraAgendaEntry(date: now, signedIn: session != nil, state: state)]
            let calendar = VectoraWidgetStore.calendar
            if let midnight = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)),
               midnight < now.addingTimeInterval(30 * 60) {
                entries.append(VectoraAgendaEntry(date: midnight, signedIn: session != nil, state: state))
            }
            if let session = session {
                // Hide private data when the session expires, even before the next network refresh.
                let parts = session.token.split(separator: ".")
                if parts.count == 3 {
                    var encoded = String(parts[1]).replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
                    while encoded.count % 4 != 0 { encoded += "=" }
                    if let data = Data(base64Encoded: encoded),
                       let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                       let exp = json["exp"] as? Double {
                        let expiry = Date(timeIntervalSince1970: exp)
                        if expiry < now.addingTimeInterval(30 * 60) {
                            entries.removeAll { $0.date >= expiry }
                            entries.append(VectoraAgendaEntry(date: expiry, signedIn: false, state: VectoraWidgetState()))
                        }
                    }
                }
            }
            completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(30 * 60))))
        }
    }
}

@available(iOS 17.0, *)
struct VectoraWidgetActionIntent: AppIntent {
    static var title: LocalizedStringResource = "Afficher Vectora Agenda"
    static var isDiscoverable: Bool = false

    @Parameter(title: "Action") var action: String
    @Parameter(title: "Valeur") var value: String

    init() {}

    init(_ action: String, _ value: String = "") {
        self.action = action
        self.value = value
    }

    func perform() async throws -> some IntentResult {
        var refresh = false
        let today = VectoraWidgetStore.today()
        switch action {
        case "tab":
            VectoraWidgetStore.update { $0.tab = value == "tasks" ? "tasks" : "calendar" }
        case "filter":
            VectoraWidgetStore.update { $0.taskFilter = value }
        case "day":
            let year = Int(value.prefix(4)) ?? 0
            if value.count == 10 && year >= 2000 && year <= 2100 {
                VectoraWidgetStore.update { state in
                    let month = String(value.prefix(7))
                    if VectoraWidgetStore.month(state) != month {
                        state.data = nil
                        refresh = true
                    }
                    state.month = month == String(today.prefix(7)) ? "" : month
                    state.selected = value == today ? "" : value
                }
            }
        case "month":
            VectoraWidgetStore.update { state in
                let first = VectoraWidgetStore.date(VectoraWidgetStore.month(state) + "-01")
                guard let next = VectoraWidgetStore.calendar.date(byAdding: .month, value: Int(value) ?? 0, to: first) else { return }
                let year = VectoraWidgetStore.calendar.component(.year, from: next)
                guard year >= 2000 && year <= 2100 else { return }
                let month = VectoraWidgetStore.format(next, "yyyy-MM")
                state.month = month == String(today.prefix(7)) ? "" : month
                state.selected = month == String(today.prefix(7)) ? "" : month + "-01"
                state.data = nil
                refresh = true
            }
        case "today":
            VectoraWidgetStore.update { state in
                refresh = VectoraWidgetStore.month(state) != String(today.prefix(7))
                if refresh { state.data = nil }
                state.month = ""
                state.selected = ""
            }
        case "scope":
            VectoraWidgetStore.update { state in
                if state.tab == "tasks" {
                    state.taskScope = state.taskScope == "all" ? "mine" : "all"
                } else {
                    state.scope = state.scope == "all" ? "mine" : "all"
                }
                state.data = nil
            }
            refresh = true
        case "refresh":
            refresh = true
        case "complete", "reopen":
            let parts = value.split(separator: "|", maxSplits: 1).map(String.init)
            if parts.count == 2 {
                await VectoraWidgetStore.toggle(id: parts[1], done: action == "complete", userId: parts[0])
            }
        default:
            break
        }
        if refresh { await VectoraWidgetStore.sync() }
        VectoraWidgetStore.reload()
        return .result()
    }
}

private let indigo = Color(red: 79 / 255, green: 70 / 255, blue: 229 / 255)
private let ink = Color(red: 15 / 255, green: 23 / 255, blue: 42 / 255)
private let muted = Color(red: 100 / 255, green: 116 / 255, blue: 139 / 255)

struct VectoraAgendaView: View {
    @Environment(\.widgetFamily) var family
    let entry: VectoraAgendaEntry

    private var tasksTab: Bool { entry.state.tab == "tasks" }
    private var today: String { VectoraWidgetStore.today(entry.date) }

    private func url(_ tab: String) -> URL {
        URL(string: "vectora-erp://widget?vue=\(tab == "tasks" ? "taches" : "calendrier")")!
    }

    @ViewBuilder
    private func control<Content: View>(_ action: String, _ value: String = "", @ViewBuilder content: () -> Content) -> some View {
        if #available(iOS 17.0, *) {
            Button(intent: VectoraWidgetActionIntent(action, value)) {
                content()
            }
            .buttonStyle(.plain)
        } else {
            Link(destination: url(action == "tab" ? value : entry.state.tab)) {
                content()
            }
        }
    }

    private func overdue(_ item: VectoraWidgetItem) -> Bool {
        !item.done && item.noDueDate != true && item.date < today
    }

    private var items: [VectoraWidgetItem] {
        guard let data = entry.state.data else { return [] }
        if tasksTab {
            return data.tasks.items.filter { item in
                switch entry.state.taskFilter {
                case "overdue": return overdue(item)
                case "done": return item.date == today && item.done
                default: return item.date == today && !item.done
                }
            }
        }
        let selected = VectoraWidgetStore.selected(entry.state)
        return data.calendar.items.filter { $0.date == selected }
    }

    private func color(_ item: VectoraWidgetItem) -> Color {
        if item.kind == "appointment" { return .purple }
        if item.kind == "reminder" { return .orange }
        return .blue
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack {
                Link(destination: url(entry.state.tab)) {
                    Text("Vectora Agenda")
                        .font(.system(size: 14, weight: .bold))
                        .foregroundColor(indigo)
                }
                Spacer(minLength: 2)
                if entry.signedIn {
                    if family != .systemSmall {
                        let scope = tasksTab ? entry.state.taskScope : entry.state.scope
                        control("scope") {
                            Text(scope == "all" ? "Équipe" : "Moi")
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundColor(muted)
                        }
                    }
                    control("refresh") {
                        Image(systemName: "arrow.clockwise")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundColor(indigo)
                            .padding(.leading, 5)
                    }
                    .accessibilityLabel("Actualiser")
                }
            }

            if !entry.signedIn {
                Spacer()
                Text("Ouvrez Vectora ERP et connectez-vous pour afficher votre agenda.")
                    .font(.system(size: 12))
                    .foregroundColor(muted)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
                Spacer()
            } else {
                HStack(spacing: 3) {
                    tabButton("calendar", family == .systemSmall ? "Agenda" : "Calendrier")
                    tabButton("tasks", family == .systemSmall ? "Tâches" : "Tâches du jour")
                }

                if !tasksTab {
                    if family == .systemLarge {
                        monthView
                    } else if family == .systemMedium {
                        weekView
                    }
                } else if family != .systemSmall {
                    taskFilters
                }

                if !tasksTab && family != .systemSmall {
                    Text(VectoraWidgetStore.capital(VectoraWidgetStore.format(
                        VectoraWidgetStore.date(VectoraWidgetStore.selected(entry.state)), "EEEE d MMMM")))
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundColor(ink)
                }

                if entry.state.data == nil {
                    empty(entry.state.offline ? "Données indisponibles hors connexion." : "Synchronisation avec Vectora ERP…")
                } else if tasksTab && entry.state.data?.tasks.allowed == false {
                    empty("Votre compte n'a pas accès aux tâches.")
                } else if items.isEmpty {
                    empty(tasksTab ? emptyTasks : "Aucun élément pour cette journée")
                } else {
                    let limit = family == .systemLarge ? (tasksTab ? 8 : 3) : family == .systemMedium ? 2 : 3
                    ForEach(Array(items.prefix(limit))) { item in
                        itemRow(item)
                    }
                    if items.count > limit {
                        Link(destination: url(entry.state.tab)) {
                            Text("+\(items.count - limit) autre(s)")
                                .font(.system(size: 10, weight: .medium))
                                .foregroundColor(indigo)
                        }
                    }
                    Spacer(minLength: 0)
                }

                if !entry.state.message.isEmpty {
                    Text(entry.state.message)
                        .font(.system(size: 10))
                        .foregroundColor(.red)
                        .lineLimit(1)
                }
                if let data = entry.state.data {
                    Text(syncLabel(data.syncedAt))
                        .font(.system(size: 9))
                        .foregroundColor(entry.state.offline ? .orange : muted)
                        .lineLimit(1)
                }
            }
        }
        .foregroundColor(ink)
        .widgetURL(url(entry.state.tab))
    }

    private var emptyTasks: String {
        switch entry.state.taskFilter {
        case "overdue": return "Aucune tâche en retard"
        case "done": return "Aucune tâche terminée aujourd'hui"
        default: return "Aucune tâche à faire aujourd'hui"
        }
    }

    private func syncLabel(_ value: String) -> String {
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let date = parser.date(from: value) else {
            return entry.state.offline ? "Hors connexion" : ""
        }
        let time = VectoraWidgetStore.format(date, VectoraWidgetStore.today(date) == today ? "HH:mm" : "dd/MM HH:mm")
        return entry.state.offline ? "Hors connexion · \(time)" : "Synchronisé à \(time)"
    }

    private func empty(_ text: String) -> some View {
        Text(text)
            .font(.system(size: 12))
            .foregroundColor(muted)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func tabButton(_ value: String, _ label: String) -> some View {
        control("tab", value) {
            Text(label)
                .font(.system(size: 11, weight: .semibold))
                .frame(maxWidth: .infinity)
                .padding(.vertical, 4)
                .foregroundColor(entry.state.tab == value ? .white : ink)
                .background(entry.state.tab == value ? indigo : Color.black.opacity(0.05))
                .cornerRadius(6)
        }
    }

    private var taskFilters: some View {
        let tasks = entry.state.data?.tasks.items ?? []
        let remaining = tasks.filter { $0.date == today && !$0.done }.count
        let late = tasks.filter { overdue($0) }.count
        let done = tasks.filter { $0.date == today && $0.done }.count
        return HStack(spacing: 3) {
            filterButton("today", "À faire (\(remaining))")
            filterButton("overdue", "En retard (\(late))")
            filterButton("done", "Terminées (\(done))")
        }
    }

    private func filterButton(_ value: String, _ label: String) -> some View {
        control("filter", value) {
            Text(label)
                .font(.system(size: 10, weight: .medium))
                .frame(maxWidth: .infinity)
                .padding(.vertical, 3)
                .foregroundColor(entry.state.taskFilter == value ? indigo : muted)
        }
    }

    private var monthView: some View {
        let month = VectoraWidgetStore.month(entry.state)
        let first = VectoraWidgetStore.date(month + "-01")
        let calendar = VectoraWidgetStore.calendar
        let offset = (calendar.component(.weekday, from: first) + 5) % 7
        let count = calendar.range(of: .day, in: .month, for: first)?.count ?? 30
        let weeks = (offset + count + 6) / 7
        let start = calendar.date(byAdding: .day, value: -offset, to: first) ?? first

        return VStack(spacing: 2) {
            HStack {
                control("month", "-1") {
                    Image(systemName: "chevron.left").frame(width: 28, height: 20)
                }
                .accessibilityLabel("Mois précédent")
                Spacer()
                Text(VectoraWidgetStore.capital(VectoraWidgetStore.format(first, "MMMM yyyy")))
                    .font(.system(size: 13, weight: .semibold))
                Spacer()
                control("month", "1") {
                    Image(systemName: "chevron.right").frame(width: 28, height: 20)
                }
                .accessibilityLabel("Mois suivant")
                control("today") {
                    Text("Aujourd'hui").font(.system(size: 10, weight: .semibold)).foregroundColor(indigo)
                }
            }
            weekdayHeader
            ForEach(0..<weeks, id: \.self) { week in
                HStack(spacing: 2) {
                    ForEach(0..<7, id: \.self) { weekday in
                        dayView(calendar.date(byAdding: .day, value: week * 7 + weekday, to: start) ?? start, month: month)
                    }
                }
            }
        }
    }

    private var weekView: some View {
        let calendar = VectoraWidgetStore.calendar
        let selected = VectoraWidgetStore.date(VectoraWidgetStore.selected(entry.state))
        let offset = (calendar.component(.weekday, from: selected) + 5) % 7
        let start = calendar.date(byAdding: .day, value: -offset, to: selected) ?? selected
        return VStack(spacing: 2) {
            weekdayHeader
            HStack(spacing: 2) {
                ForEach(0..<7, id: \.self) { index in
                    dayView(calendar.date(byAdding: .day, value: index, to: start) ?? start,
                            month: VectoraWidgetStore.month(entry.state))
                }
            }
        }
    }

    private var weekdayHeader: some View {
        HStack(spacing: 2) {
            ForEach(0..<7, id: \.self) { index in
                Text(["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"][index])
                    .font(.system(size: 9, weight: .medium))
                    .foregroundColor(muted)
                    .frame(maxWidth: .infinity)
            }
        }
    }

    private func dayView(_ date: Date, month: String) -> some View {
        let key = VectoraWidgetStore.today(date)
        let selected = key == VectoraWidgetStore.selected(entry.state)
        let count = entry.state.data?.calendar.items.filter { $0.date == key }.count ?? 0
        return control("day", key) {
            VStack(spacing: 1) {
                Text(String(VectoraWidgetStore.calendar.component(.day, from: date)))
                    .font(.system(size: 11, weight: selected || key == today ? .bold : .regular))
                Circle()
                    .fill(selected ? Color.white : indigo)
                    .frame(width: 3, height: 3)
                    .opacity(count > 0 ? 1 : 0)
            }
            .frame(maxWidth: .infinity)
            .frame(height: 23)
            .foregroundColor(selected ? .white : key.hasPrefix(month) ? (key == today ? indigo : ink) : muted.opacity(0.6))
            .background(selected ? indigo : Color.clear)
            .cornerRadius(5)
        }
    }

    private func itemRow(_ item: VectoraWidgetItem) -> some View {
        HStack(spacing: 6) {
            if tasksTab {
                if #available(iOS 17.0, *), item.canChange == true, !entry.state.offline,
                   let user = entry.state.data?.user.id {
                    Button(intent: VectoraWidgetActionIntent(item.done ? "reopen" : "complete", user + "|" + item.id)) {
                        Image(systemName: item.done ? "checkmark.circle.fill" : "circle")
                            .font(.system(size: 17))
                            .foregroundColor(Color(red: 13 / 255, green: 148 / 255, blue: 136 / 255))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel((item.done ? "Rouvrir : " : "Terminer : ") + item.title)
                } else {
                    Image(systemName: item.done ? "checkmark.circle.fill" : "circle")
                        .foregroundColor(muted)
                }
            } else {
                RoundedRectangle(cornerRadius: 1)
                    .fill(color(item))
                    .frame(width: 3, height: 25)
            }
            Link(destination: url(entry.state.tab)) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(item.title)
                        .font(.system(size: 11, weight: .semibold))
                        .strikethrough(item.done)
                        .foregroundColor(item.done ? muted : ink)
                        .lineLimit(1)
                    Text(subtitle(item))
                        .font(.system(size: 9))
                        .foregroundColor(muted)
                        .lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(.horizontal, 5)
        .padding(.vertical, 3)
        .background(Color.white)
        .cornerRadius(6)
    }

    private func subtitle(_ item: VectoraWidgetItem) -> String {
        var parts: [String] = []
        if tasksTab {
            if item.noDueDate == true {
                parts.append("Sans échéance")
            } else if item.date != today {
                parts.append(VectoraWidgetStore.format(VectoraWidgetStore.date(item.date), "dd/MM"))
            }
            if let time = item.time, !time.isEmpty { parts.append(time) }
            if let priority = item.priorityLabel { parts.append(priority) }
            if let project = item.project { parts.append(project) }
        } else {
            switch item.kind {
            case "appointment": parts.append("Rendez-vous")
            case "reminder": parts.append("Rappel")
            default: parts.append("Tâche")
            }
            if let time = item.time, !time.isEmpty { parts.append(time) } else { parts.append("Journée") }
            if let subtitle = item.subtitle, !subtitle.isEmpty { parts.append(subtitle) }
        }
        return parts.filter { !$0.isEmpty }.joined(separator: " · ")
    }
}

struct VectoraAgendaWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: VectoraWidgetStore.kind, provider: VectoraAgendaProvider()) { entry in
            if #available(iOS 17.0, *) {
                VectoraAgendaView(entry: entry)
                    .containerBackground(for: .widget) {
                        Color(red: 241 / 255, green: 245 / 255, blue: 249 / 255)
                    }
            } else {
                VectoraAgendaView(entry: entry)
                    .padding()
                    .background(Color(red: 241 / 255, green: 245 / 255, blue: 249 / 255))
            }
        }
        .configurationDisplayName("Vectora Agenda")
        .description("Votre calendrier, vos rendez-vous, vos rappels et vos tâches du jour.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

@main
struct VectoraAgendaWidgetBundle: WidgetBundle {
    var body: some Widget {
        VectoraAgendaWidget()
    }
}
