import Foundation
import UIKit
import Capacitor

@objc(VectoraUpdatePlugin)
public class VectoraUpdatePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "VectoraUpdatePlugin"
    public let jsName = "VectoraUpdate"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "openUrl", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "installApk", returnType: CAPPluginReturnPromise)
    ]

    @objc func openUrl(_ call: CAPPluginCall) {
        guard let urlString = call.getString("url"), let url = URL(string: urlString) else {
            call.reject("url is required")
            return
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
            call.resolve()
        }
    }

    @objc func installApk(_ call: CAPPluginCall) {
        call.reject("iOS updates are installed through TestFlight or the App Store.")
    }
}
