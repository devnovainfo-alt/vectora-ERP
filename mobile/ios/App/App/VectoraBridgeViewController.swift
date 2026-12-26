import UIKit
import Capacitor

class VectoraBridgeViewController: CAPBridgeViewController {
    static weak var current: VectoraBridgeViewController?
    static var pendingWidgetTab: String?

    private var releaseChecker: VectoraReleaseChecker?
    private var widgetPlugin: VectoraWidgetPlugin?

    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(VectoraUpdatePlugin())
        let widget = VectoraWidgetPlugin()
        bridge?.registerPluginInstance(widget)
        widgetPlugin = widget
        VectoraBridgeViewController.current = self
        releaseChecker = VectoraReleaseChecker(bridge: bridge)
        releaseChecker?.check()
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(appBecameActive),
            name: UIApplication.didBecomeActiveNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(appEnteredBackground),
            name: UIApplication.didEnterBackgroundNotification,
            object: nil
        )
        if let tab = VectoraBridgeViewController.pendingWidgetTab {
            DispatchQueue.main.async { [weak self] in self?.openWidget(tab) }
        }
    }

    static func handle(_ url: URL) -> Bool {
        guard url.scheme == "vectora-erp", url.host == "widget" else { return false }
        let components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        let tab = components?.queryItems?.first(where: { $0.name == "vue" })?.value == "taches" ? "taches" : "calendrier"
        if let current = current {
            current.openWidget(tab)
        } else {
            pendingWidgetTab = tab
        }
        return true
    }

    private func openWidget(_ tab: String) {
        guard let bridge = bridge else {
            VectoraBridgeViewController.pendingWidgetTab = tab
            return
        }
        let server = bridge.config.serverURL.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard let url = URL(string: server + "/widget-mobile?vue=" + tab) else { return }
        VectoraBridgeViewController.pendingWidgetTab = nil
        bridge.webView?.load(URLRequest(url: url))
    }

    @objc private func appBecameActive() {
        releaseChecker?.check()
        widgetPlugin?.synchronize()
    }

    @objc private func appEnteredBackground() {
        widgetPlugin?.synchronize()
    }
}
