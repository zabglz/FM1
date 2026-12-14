// SPDX-License-Identifier: GPL-3.0-only
// The web view that shows the FM-1, and the model that owns it: the local server, saving, backups and MIDI.

import SwiftUI
import UIKit
import WebKit

struct PlayerWebView: UIViewRepresentable {
    let webView: WKWebView

    func makeUIView(context: Context) -> WKWebView { webView }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

@MainActor
final class PlayerModel: NSObject, ObservableObject, WKScriptMessageHandler, WKNavigationDelegate {
    @Published var problem: String?

    let webView: WKWebView
    private var server: LocalServer?
    private let midi = MIDIBridge()

    override init() {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = .default()
        let controller = WKUserContentController()
        config.userContentController = controller

        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.backgroundColor = UIColor(red: 0.043, green: 0.043, blue: 0.051, alpha: 1)
        web.scrollView.backgroundColor = web.backgroundColor
        web.scrollView.isScrollEnabled = false
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.pinchGestureRecognizer?.isEnabled = false
        web.allowsLinkPreview = false
        if #available(iOS 16.4, *) { web.isInspectable = true }   // Safari > Develop, for debugging
        webView = web
        super.init()

        controller.add(self, name: "fm1")
        web.navigationDelegate = self

        midi.onMessage = { [weak self] status, d1, d2 in
            self?.webView.evaluateJavaScript("window.fm1Midi && window.fm1Midi(\(status),\(d1),\(d2))", completionHandler: nil)
        }
    }

    // MARK: starting

    func start() {
        problem = nil
        guard let root = Self.webRoot() else {
            problem = "The app's Web folder is missing. Copy the repository's web/ folder into FM1Skiff.swiftpm/Web."
            return
        }
        if let server, server.port != 0 {
            load(port: server.port)
            return
        }
        let server = LocalServer(root: root, flashURL: FlashStore.url)
        self.server = server
        server.start { [weak self] result in
            DispatchQueue.main.async {
                switch result {
                case .success(let port): self?.load(port: port)
                case .failure(let error): self?.problem = "The local server didn't start: \(error.localizedDescription)"
                }
            }
        }
        midi.start()
    }

    private func load(port: UInt16) {
        let url = URL(string: "http://127.0.0.1:\(port)/index.html")!
        webView.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData))
    }

    static func webRoot() -> URL? {
        #if SWIFT_PACKAGE
        if let url = Bundle.module.url(forResource: "Web", withExtension: nil) { return url }
        #endif
        return Bundle.main.url(forResource: "Web", withExtension: nil)
    }

    // MARK: messages from the page

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "save":
            if let data = body["data"] as? String { FlashStore.write(data) }
        case "replace":
            // a backup loaded, or everything erased: write it, then start the FM-1 again from it
            let data = body["data"] as? String ?? "{}"
            FlashStore.write(data) { [weak self] in self?.webView.reload() }
        case "export":
            let name = (body["name"] as? String) ?? "Skiff backup.json"
            if let data = body["data"] as? String { share(data, name: name) }
        default:
            break
        }
    }

    private func share(_ json: String, name: String) {
        let safe = name.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(safe)
        do { try Data(json.utf8).write(to: url, options: [.atomic]) } catch { return }
        let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        guard let top = Self.topViewController() else { return }
        if let pop = sheet.popoverPresentationController {         // iPad: anchor it to the middle of the screen
            pop.sourceView = top.view
            pop.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 1, height: 1)
            pop.permittedArrowDirections = []
        }
        top.present(sheet, animated: true)
    }

    private static func topViewController() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let window = scenes.flatMap(\.windows).first { $0.isKeyWindow } ?? scenes.first?.windows.first
        var top = window?.rootViewController
        while let next = top?.presentedViewController { top = next }
        return top
    }

    // MARK: navigation: links leave the app for Safari

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = action.request.url, let host = url.host, host != "127.0.0.1",
           url.scheme == "https" || url.scheme == "http" {
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()                                            // iOS reclaimed the page: start it again
    }
}

/// Documents/Skiff flash.json: the FM-1's saved patterns, songs, sounds and settings (the flash sectors that hold
/// something), as the page keeps them: {"offset": "base64 of 4096 bytes"}. Written in order, off the main thread.
enum FlashStore {
    static let queue = DispatchQueue(label: "fm1skiff.save", qos: .utility)

    static var url: URL {
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        return docs.appendingPathComponent("Skiff flash.json")
    }

    static func write(_ json: String, then done: (@MainActor () -> Void)? = nil) {
        queue.async {
            do {
                try Data(json.utf8).write(to: url, options: [.atomic])
            } catch {
                NSLog("FM1 Skiff: could not save: \(error)")
            }
            if let done { DispatchQueue.main.async { done() } }
        }
    }
}
