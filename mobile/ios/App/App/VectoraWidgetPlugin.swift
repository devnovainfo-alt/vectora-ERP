import Foundation
import Capacitor
import WebKit
import CryptoKit
import UIKit

@objc(VectoraWidgetPlugin)
public class VectoraWidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "VectoraWidgetPlugin"
    public let jsName = "VectoraWidget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "sync", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pin", returnType: CAPPluginReturnPromise)
    ]

    private var timer: Timer?
    private var generation = 0

    override public func load() {
        DispatchQueue.main.async { [weak self] in
            self?.synchronize()
            self?.timer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
                guard UIApplication.shared.applicationState == .active else { return }
                self?.synchronize(onlyIfChanged: true)
            }
        }
    }

    deinit {
        timer?.invalidate()
    }

    func synchronize(onlyIfChanged: Bool = false, completion: (() -> Void)? = nil) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self, let bridge = self.bridge else {
                completion?()
                return
            }
            let serverURL = bridge.config.serverURL
            let current = self.generation
            let store = bridge.webView?.configuration.websiteDataStore.httpCookieStore ?? WKWebsiteDataStore.default().httpCookieStore
            store.getAllCookies { [weak self] cookies in
                DispatchQueue.main.async {
                    guard let self = self else {
                        completion?()
                        return
                    }
                    guard current == self.generation else {
                        completion?()
                        return
                    }
                    let host = (serverURL.host ?? "").lowercased()
                    let cookie = cookies.first { cookie in
                        guard cookie.name == "boostera_session" else { return false }
                        let domain = cookie.domain.lowercased()
                        let matches = domain == host || (domain.hasPrefix(".") && (host == String(domain.dropFirst()) || host.hasSuffix(domain)))
                        if let expires = cookie.expiresDate, expires <= Date() { return false }
                        return matches
                    }
                    let server = serverURL.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                    let previous = VectoraWidgetStore.snapshot().0
                    let suppressed = UserDefaults.standard.string(forKey: "vectora-widget-cleared-token")
                    var token = cookie?.value
                    if let value = token, suppressed == VectoraWidgetPlugin.fingerprint(value) {
                        token = nil
                    } else if token != nil {
                        UserDefaults.standard.removeObject(forKey: "vectora-widget-cleared-token")
                    }
                    let changed = previous?.token != token || (token != nil && previous?.server != server)
                    if changed {
                        VectoraWidgetStore.setSession(token: token, server: server)
                        VectoraWidgetStore.reload()
                    }
                    if !onlyIfChanged || changed {
                        Task {
                            await VectoraWidgetStore.sync()
                            completion?()
                        }
                    } else {
                        completion?()
                    }
                }
            }
        }
    }

    private static func fingerprint(_ token: String) -> String {
        // Store only a digest of a session that the user explicitly closed.
        var hasher = SHA256Digest()
        return hasher.hash(token)
    }

    @objc func sync(_ call: CAPPluginCall) {
        let scope = call.getString("scope")
        let taskScope = call.getString("taskScope")
        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                call.resolve()
                return
            }
            self.synchronize(onlyIfChanged: true) { [weak self] in
                VectoraWidgetStore.update { state in
                    var changed = false
                    if let scope = scope, ["mine", "all"].contains(scope), scope != state.scope {
                        state.scope = scope
                        changed = true
                    }
                    if let taskScope = taskScope, ["mine", "all"].contains(taskScope), taskScope != state.taskScope {
                        state.taskScope = taskScope
                        changed = true
                    }
                    if changed { state.data = nil }
                }
                self?.synchronize {
                    call.resolve()
                }
            }
        }
    }

    @objc func clear(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                VectoraWidgetStore.clear()
                call.resolve()
                return
            }
            self.generation += 1
            if let session = VectoraWidgetStore.snapshot().0 {
                UserDefaults.standard.set(VectoraWidgetPlugin.fingerprint(session.token), forKey: "vectora-widget-cleared-token")
            }
            VectoraWidgetStore.clear()
            call.resolve()
        }
    }

    @objc func pin(_ call: CAPPluginCall) {
        call.resolve(["requested": false])
    }
}

private struct SHA256Digest {
    func hash(_ value: String) -> String {
        SHA256.hash(data: Data(value.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}
