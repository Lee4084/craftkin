import AdSupport
import AdjustSdk
import AppTrackingTransparency
import Combine
import Foundation

@MainActor
final class LoadingAttribution: NSObject, AdjustDelegate {
    static let shared = LoadingAttribution()
    @Published private(set) var latest: [String: String]?
    private var revision = 0

    nonisolated func adjustAttributionChanged(_ attribution: ADJAttribution?) {
        guard let attribution else { return }
        let fields = Self.fields(from: attribution)
        DispatchQueue.main.async { self.collect(fields) }
    }

    // Adjust need not issue a change notification for a previously attributed install.
    func restoreIfAvailable() {
        Adjust.attribution { attribution in
            guard let attribution else { return }
            let fields = Self.fields(from: attribution)
            DispatchQueue.main.async {
                if self.revision == 0 { self.collect(fields) }
            }
        }
    }

    private nonisolated static func fields(from attribution: ADJAttribution) -> [String: String] {
        ["network": attribution.network ?? "", "adgroup": attribution.adgroup ?? "",
         "creative": attribution.creative ?? "", "campaign": attribution.campaign ?? ""]
    }

    private func collect(_ fields: [String: String]) {
        revision += 1
        let generation = revision
        Task {
            let adid = await Adjust.adid(withTimeout: 1_000)
            let version = await Adjust.sdkVersion()
            guard revision == generation else { return }
            var result = fields
            result["adid"] = adid ?? ""
            result["sdk"] = "AJ"
            result["sdkVersion"] = version ?? ""
            result["appVersion"] = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
            latest = result
        }
    }

    static var authorizedIDFA: String {
        guard ATTrackingManager.trackingAuthorizationStatus == .authorized else { return "" }
        let identifier = ASIdentifierManager.shared().advertisingIdentifier.uuidString
        return identifier == "00000000-0000-0000-0000-000000000000" ? "" : identifier
    }
}
