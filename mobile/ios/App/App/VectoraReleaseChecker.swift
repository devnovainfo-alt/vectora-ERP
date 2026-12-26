import Foundation
import UIKit
import Capacitor
import WebKit

final class VectoraReleaseChecker {
    private let revisionKey = "vectora-content-revision"
    private weak var bridge: CAPBridgeProtocol?
    private var checking = false

    init(bridge: CAPBridgeProtocol?) {
        self.bridge = bridge
    }

    func check() {
        guard !checking, let bridge = bridge else { return }
        let serverUrl = bridge.config.serverURL.absoluteString
        checking = true
        let releaseUrl = serverUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + "/api/mobile/release"
        guard let url = URL(string: releaseUrl) else {
            checking = false
            return
        }

        var request = URLRequest(url: url)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        URLSession.shared.dataTask(with: request) { [weak self] data, response, _ in
            defer { self?.checking = false }
            guard
                let self,
                let data,
                let http = response as? HTTPURLResponse,
                http.statusCode == 200,
                let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            else { return }

            let installed = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0.0"
            let minNative = ((json["minNativeVersion"] as? [String: Any])?["ios"] as? String) ?? "1.0.0"
            let latestNative = ((json["latestNativeVersion"] as? [String: Any])?["ios"] as? String) ?? "1.0.0"
            let storeUrl = json["iosStoreUrl"] as? String
            let contentRevision = json["contentRevision"] as? String ?? ""

            DispatchQueue.main.async {
                if Self.compareSemver(installed, minNative) < 0 {
                    self.showNativeUpdateAlert(required: true, storeUrl: storeUrl)
                    return
                }
                if Self.compareSemver(installed, latestNative) < 0 {
                    self.showNativeUpdateAlert(required: false, storeUrl: storeUrl)
                }

                let previous = UserDefaults.standard.string(forKey: self.revisionKey)
                UserDefaults.standard.set(contentRevision, forKey: self.revisionKey)
                if let previous, previous != contentRevision {
                    self.reloadErp()
                }
            }
        }.resume()
    }

    private func reloadErp() {
        guard let webView = bridge?.webView else { return }
        URLCache.shared.removeAllCachedResponses()
        WKWebsiteDataStore.default().removeData(
            ofTypes: [WKWebsiteDataTypeDiskCache, WKWebsiteDataTypeMemoryCache],
            modifiedSince: Date.distantPast
        ) {
            webView.reload()
        }
    }

    private func showNativeUpdateAlert(required: Bool, storeUrl: String?) {
        guard let controller = bridge?.viewController else { return }
        let alert = UIAlertController(
            title: required ? "Mise à jour requise" : "Mise à jour disponible",
            message: required
                ? "Cette version iOS est trop ancienne. Installez la nouvelle version depuis TestFlight ou l'App Store."
                : "Une nouvelle version iOS est disponible. Les pages de l'ERP se mettent déjà à jour toutes seules.",
            preferredStyle: .alert
        )
        if let storeUrl, let url = URL(string: storeUrl) {
            alert.addAction(UIAlertAction(title: "Mettre à jour", style: .default) { _ in
                UIApplication.shared.open(url, options: [:], completionHandler: nil)
            })
        }
        if !required {
            alert.addAction(UIAlertAction(title: "Plus tard", style: .cancel))
        }
        controller.present(alert, animated: true)
    }

    static func compareSemver(_ left: String, _ right: String) -> Int {
        let parse: (String) -> [Int] = { value in
            value.split(separator: ".").map { part in
                Int(part.prefix { $0.isNumber }) ?? 0
            }
        }
        let a = parse(left)
        let b = parse(right)
        let length = max(max(a.count, b.count), 3)
        for index in 0..<length {
            let leftPart = index < a.count ? a[index] : 0
            let rightPart = index < b.count ? b[index] : 0
            if leftPart != rightPart { return leftPart > rightPart ? 1 : -1 }
        }
        return 0
    }
}
