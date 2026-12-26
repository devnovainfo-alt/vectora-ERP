import UIKit
import Capacitor

class VectoraBridgeViewController: CAPBridgeViewController {
    private var releaseChecker: VectoraReleaseChecker?

    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(VectoraUpdatePlugin())
        releaseChecker = VectoraReleaseChecker(bridge: bridge)
        releaseChecker?.check()
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(appBecameActive),
            name: UIApplication.didBecomeActiveNotification,
            object: nil
        )
    }

    @objc private func appBecameActive() {
        releaseChecker?.check()
    }
}
