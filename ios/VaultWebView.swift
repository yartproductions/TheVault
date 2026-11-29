import SwiftUI
import UIKit
import WebKit

/// The Vault website in a full-screen web view, made to behave like an app:
/// - sign-ins and the local cache persist between launches,
/// - pull down to reload,
/// - downloads (backups, CSV, photo zips) open the share sheet so you can save them to Files,
/// - links that open a new tab (Shopify, eBay listings) open in Safari,
/// - photo uploads can use the camera or the photo library,
/// - with no connection, a simple "can't reach the vault" page with a retry.
struct VaultWebView: UIViewRepresentable {
    let hostedURL: URL

    func makeCoordinator() -> Coordinator { Coordinator(hostedURL: hostedURL) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()                      // keeps the Firebase sign-in and local data
        config.allowsInlineMediaPlayback = true
        config.defaultWebpagePreferences.preferredContentMode = .mobile

        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.allowsBackForwardNavigationGestures = true           // swipe back, like Safari
        web.isOpaque = false
        web.backgroundColor = UIColor(red: 0.043, green: 0.059, blue: 0.055, alpha: 1)
        web.scrollView.backgroundColor = web.backgroundColor
        web.scrollView.contentInsetAdjustmentBehavior = .never   // the page handles the notch and home bar itself
        web.customUserAgent = nil
        if #available(iOS 16.4, *) { web.isInspectable = true }   // Safari ▸ Develop on a Mac can inspect it

        let refresh = UIRefreshControl()
        refresh.tintColor = UIColor(red: 0.24, green: 0.86, blue: 0.59, alpha: 1)
        refresh.addTarget(context.coordinator, action: #selector(Coordinator.pullToRefresh(_:)), for: .valueChanged)
        web.scrollView.refreshControl = refresh

        context.coordinator.webView = web
        web.load(URLRequest(url: hostedURL))
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
        let hostedURL: URL
        weak var webView: WKWebView?
        private var downloads: [WKDownload: URL] = [:]

        init(hostedURL: URL) { self.hostedURL = hostedURL }

        @objc func pullToRefresh(_ sender: UIRefreshControl) {
            if webView?.url == nil || webView?.url?.scheme == "about" { webView?.load(URLRequest(url: hostedURL)) } else { webView?.reload() }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { sender.endRefreshing() }
        }

        // MARK: Navigation

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            if action.shouldPerformDownload { decisionHandler(.download); return }
            guard let url = action.request.url else { decisionHandler(.allow); return }
            // Phone, email and Maps links go to their apps.
            if ["tel", "mailto", "sms", "maps"].contains(url.scheme ?? "") {
                UIApplication.shared.open(url); decisionHandler(.cancel); return
            }
            decisionHandler(.allow)
        }

        func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            let attachment = ((response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition") ?? "").lowercased().hasPrefix("attachment")
            decisionHandler(attachment || !response.canShowMIMEType ? .download : .allow)
        }

        func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
        func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { showOffline(error) }
        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { showOffline(error) }

        private func showOffline(_ error: Error) {
            let e = error as NSError
            if e.code == NSURLErrorCancelled || e.domain == "WebKitErrorDomain" && e.code == 102 { return }   // a download or a cancelled load, not an outage
            let html = """
            <html><head><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"></head>
            <body style="margin:0;height:100vh;display:grid;place-items:center;background:#0B0F0E;color:#C3CEC8;font:16px -apple-system,system-ui;text-align:center">
            <div style="padding:24px"><div style="font-size:40px;color:#3DDC97">◇</div><h2 style="color:#fff;font-weight:600">Can’t reach the vault</h2>
            <p>Check your connection, then pull down to try again.</p>
            <p><a href="\(hostedURL.absoluteString)" style="display:inline-block;margin-top:8px;padding:12px 20px;border-radius:12px;background:#3DDC97;color:#06120D;text-decoration:none;font-weight:600">Try again</a></p></div></body></html>
            """
            webView?.loadHTMLString(html, baseURL: nil)
        }

        // MARK: New tabs → Safari

        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url {
                if url.host == hostedURL.host && url.path.hasPrefix(hostedURL.path) { webView.load(action.request) }   // the vault itself stays in the app
                else if url.scheme == "http" || url.scheme == "https" { UIApplication.shared.open(url) }
            }
            return nil
        }

        // MARK: alert / confirm / prompt

        private var presenter: UIViewController? {
            var top = webView?.window?.rootViewController
            while let p = top?.presentedViewController { top = p }
            return top
        }

        func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
            let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
            if let p = presenter { p.present(a, animated: true) } else { completionHandler() }
        }

        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
            a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
            if let p = presenter { p.present(a, animated: true) } else { completionHandler(false) }
        }

        func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
            let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
            a.addTextField { $0.text = defaultText }
            a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
            a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(a.textFields?.first?.text) })
            if let p = presenter { p.present(a, animated: true) } else { completionHandler(nil) }
        }

        // MARK: Downloads → share sheet (Save to Files, AirDrop, Messages…)

        func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let dest = dir.appendingPathComponent(suggestedFilename.isEmpty ? "vault-download" : suggestedFilename)
            downloads[download] = dest
            completionHandler(dest)
        }

        func downloadDidFinish(_ download: WKDownload) {
            guard let file = downloads.removeValue(forKey: download) else { return }
            DispatchQueue.main.async {
                let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
                if let pop = share.popoverPresentationController, let view = self.webView {
                    pop.sourceView = view; pop.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.maxY - 80, width: 1, height: 1)
                }
                self.presenter?.present(share, animated: true)
            }
        }

        func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) { downloads.removeValue(forKey: download) }
    }
}
