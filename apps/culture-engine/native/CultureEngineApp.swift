// Culture Engine — native macOS window (built the same way as ClipVault's).
//
// A real NSWindow hosting a WKWebView, with no browser chrome. The app starts
// the local server (node server/server.mjs), waits for it to answer, then loads
// the UI. Quitting the app stops the server; if the app dies, the server sees
// its stdin close and stops too.
//
// WKWebView does nothing by default for downloads, confirm() or target=_blank,
// so this file handles all three: PNG and ZIP downloads land in ~/Downloads,
// "Remove source?" gets a real dialog, and outside links open in the browser.
//
// Built by native/build-app.sh into "Culture Engine.app" (gitignored).

import Cocoa
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var server: Process?
    private var serverStdin: Pipe?
    private var attempts = 0
    private var ready = false

    private let port = ProcessInfo.processInfo.environment["CULTURE_PORT"] ?? "8791"
    private var appURL: URL { URL(string: "http://127.0.0.1:\(port)/")! }
    /// Absolute only: this side can't see the folder the server would resolve a relative one against.
    private var dataDir: URL {
        if let dir = ProcessInfo.processInfo.environment["CULTURE_DATA_DIR"], !dir.isEmpty {
            let expanded = (dir as NSString).expandingTildeInPath
            if expanded.hasPrefix("/") { return URL(fileURLWithPath: expanded) }
        }
        return FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".culture-engine")
    }
    private var logURL: URL { dataDir.appendingPathComponent("server.log") }

    /// The copy of the code inside the bundle (Contents/Resources/app), which only the
    /// self-contained build (native/build-dmg.sh) ships, with its UI already built.
    private var bundledRoot: URL? {
        guard let app = Bundle.main.resourceURL?.appendingPathComponent("app") else { return nil }
        return FileManager.default.fileExists(atPath: app.appendingPathComponent("server/server.mjs").path) ? app : nil
    }

    /// apps/culture-engine. CULTURE_ENGINE_HOME wins, then the code inside the bundle, then the path baked in at
    /// build time, then the folder the app bundle sits in.
    private var appRoot: URL? {
        let fm = FileManager.default
        var candidates: [String] = []
        if let home = ProcessInfo.processInfo.environment["CULTURE_ENGINE_HOME"], !home.isEmpty { candidates.append(home) }
        if let bundled = bundledRoot { candidates.append(bundled.path) }
        if let baked = Bundle.main.object(forInfoDictionaryKey: "CEAppRoot") as? String { candidates.append(baked) }
        candidates.append(Bundle.main.bundleURL.deletingLastPathComponent().path)
        return candidates
            .map { URL(fileURLWithPath: $0) }
            .first { fm.fileExists(atPath: $0.appendingPathComponent("server/server.mjs").path) }
    }

    /// Apps opened from Finder don't get the shell's PATH (nvm, Homebrew), so
    /// use the node inside the bundle, then the node the app was built with, then the usual install locations.
    private var nodeBinary: String? {
        let fm = FileManager.default
        var candidates: [String] = []
        if let bundled = Bundle.main.url(forAuxiliaryExecutable: "node") { candidates.append(bundled.path) }
        if let baked = Bundle.main.object(forInfoDictionaryKey: "CENodePath") as? String { candidates.append(baked) }
        candidates += ["/opt/homebrew/bin/node", "/usr/local/bin/node"]
        return candidates.first { fm.isExecutableFile(atPath: $0) }
    }

    // MARK: - Lifecycle

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        buildWindow()
        showSplash("Starting the Culture Engine…", detail: "Opening the database and the desk.")
        if startServer() { waitForServer() }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) {
        // SIGTERM lets the server close the database cleanly.
        server?.terminate()
    }

    // MARK: - Server

    private func startServer() -> Bool {
        guard let root = appRoot else {
            showSplash("Can't find the Culture Engine",
                       detail: "Set CULTURE_ENGINE_HOME to the apps/culture-engine folder, or rebuild the app with native/build-app.sh.")
            return false
        }
        guard let node = nodeBinary else {
            showSplash("Node.js not found",
                       detail: "Install Node 22 or newer, then rebuild the app with native/build-app.sh.")
            return false
        }
        guard FileManager.default.fileExists(atPath: root.appendingPathComponent("node_modules").path) else {
            showSplash("Dependencies missing", detail: "Run npm install in \(root.path), then reopen the app.")
            return false
        }

        try? FileManager.default.createDirectory(at: dataDir, withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: logURL.path, contents: nil)   // one log per launch
        let log = try? FileHandle(forWritingTo: logURL)

        var env = ProcessInfo.processInfo.environment
        env["CULTURE_PORT"] = port
        env["CULTURE_EXIT_ON_STDIN_CLOSE"] = "1"
        if root.standardizedFileURL.path == bundledRoot?.standardizedFileURL.path { env["CULTURE_PORTABLE"] = "1" }
        let nodeDir = URL(fileURLWithPath: node).deletingLastPathComponent().path
        env["PATH"] = "\(nodeDir):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"

        let stdin = Pipe()
        let process = Process()
        process.executableURL = URL(fileURLWithPath: node)
        process.arguments = ["--env-file-if-exists=.env", "server/server.mjs"]
        process.currentDirectoryURL = root
        process.environment = env
        process.standardInput = stdin
        process.standardOutput = log ?? FileHandle.nullDevice
        process.standardError = log ?? FileHandle.nullDevice
        process.terminationHandler = { [weak self] proc in
            DispatchQueue.main.async {
                guard let self, !self.ready else { return }
                self.attempts = Int.max   // stop polling
                self.showSplash("The Culture Engine stopped (exit \(proc.terminationStatus))",
                                detail: "The log says why: \(self.logURL.path)")
            }
        }

        do {
            try process.run()
            server = process
            serverStdin = stdin   // held open for the server's lifetime
            return true
        } catch {
            showSplash("Couldn't start the server", detail: error.localizedDescription)
            return false
        }
    }

    /// Poll /healthz until the server answers. A cold start may rebuild the UI.
    private func waitForServer() {
        guard attempts != Int.max else { return }
        attempts += 1
        var request = URLRequest(url: appURL.appendingPathComponent("healthz"))
        request.timeoutInterval = 2
        request.cachePolicy = .reloadIgnoringLocalCacheData

        URLSession.shared.dataTask(with: request) { [weak self] data, response, _ in
            guard let self else { return }
            let up = (response as? HTTPURLResponse)?.statusCode == 200
                && data.map { String(decoding: $0, as: UTF8.self) } == "culture-engine"
            DispatchQueue.main.async {
                if up {
                    self.ready = true
                    self.webView.load(URLRequest(url: self.appURL))
                } else if self.attempts == Int.max {
                    return
                } else if self.attempts > 240 {   // ~2 minutes
                    self.showSplash("The Culture Engine didn't start",
                                    detail: "Nothing answered on \(self.appURL.absoluteString). The log says why: \(self.logURL.path)")
                } else {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.waitForServer() }
                }
            }
        }.resume()
    }

    // MARK: - Window

    private func buildWindow() {
        let config = WKWebViewConfiguration()
        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground")   // no white flash on load

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1440, height: 920),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "Culture Engine"
        window.titlebarAppearsTransparent = true
        window.appearance = NSAppearance(named: .darkAqua)   // the UI is black + gold
        window.backgroundColor = .black
        window.minSize = NSSize(width: 960, height: 640)
        window.contentView = webView
        window.center()
        window.setFrameAutosaveName("CultureEngineMainWindow")
        window.makeKeyAndOrderFront(nil)

        NSApp.setActivationPolicy(.regular)
        NSApp.activate(ignoringOtherApps: true)
    }

    /// A DGTL holding screen, shown before the server is up.
    private func showSplash(_ title: String, detail: String) {
        let esc = { (s: String) in s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;") }
        let html = """
        <html><head><meta charset="utf-8">
        <style>
          html,body{height:100%;margin:0;background:#000;color:#F0F0F0;
            font-family:'Manrope',ui-sans-serif,system-ui,-apple-system,sans-serif;
            display:flex;align-items:center;justify-content:center;text-align:center}
          .bolt{width:44px;height:58px;margin:0 auto 22px;background:#F0CF50;
            clip-path:polygon(58% 0,0 58%,38% 58%,30% 100%,100% 40%,56% 40%);
            animation:pulse 1.8s ease-in-out infinite}
          @keyframes pulse{0%,100%{opacity:.35}50%{opacity:1}}
          @media (prefers-reduced-motion:reduce){.bolt{animation:none;opacity:.8}}
          h1{font-size:17px;font-weight:700;margin:0 0 8px}
          p{font-size:13px;color:#8a8a8a;margin:0 auto;max-width:460px;line-height:1.5;word-break:break-word}
        </style></head>
        <body><div><div class="bolt"></div><h1>\(esc(title))</h1><p>\(esc(detail))</p></div></body></html>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }

    // MARK: - Navigation: downloads and outside links

    private func isAppURL(_ url: URL?) -> Bool {
        guard let url else { return false }
        if url.scheme == "blob" || url.scheme == "about" || url.scheme == "data" { return true }
        return (url.host == "127.0.0.1" || url.host == "localhost") && url.port.map(String.init) == port
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if navigationAction.shouldPerformDownload { return decisionHandler(.download) }
        if let url = navigationAction.request.url, !isAppURL(url),
           url.scheme == "http" || url.scheme == "https" {
            NSWorkspace.shared.open(url)
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let disposition = (navigationResponse.response as? HTTPURLResponse)?
            .value(forHTTPHeaderField: "Content-Disposition") ?? ""
        if disposition.lowercased().hasPrefix("attachment") || !navigationResponse.canShowMIMEType {
            return decisionHandler(.download)
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let fm = FileManager.default
        let downloads = fm.urls(for: .downloadsDirectory, in: .userDomainMask).first ?? fm.homeDirectoryForCurrentUser
        let name = suggestedFilename.isEmpty ? "culture-download" : suggestedFilename
        let base = (name as NSString).deletingPathExtension
        let ext = (name as NSString).pathExtension
        var target = downloads.appendingPathComponent(name)
        var n = 2
        while fm.fileExists(atPath: target.path) {
            target = downloads.appendingPathComponent(ext.isEmpty ? "\(base) (\(n))" : "\(base) (\(n)).\(ext)")
            n += 1
        }
        completionHandler(target)
    }

    func downloadDidFinish(_ download: WKDownload) {
        // Bounce the Downloads stack in the Dock, the way Safari does.
        if let path = download.progress.fileURL?.path {
            DistributedNotificationCenter.default().post(name: .init("com.apple.DownloadFileFinished"), object: path)
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        let alert = NSAlert()
        alert.messageText = "Download failed"
        alert.informativeText = error.localizedDescription
        alert.beginSheetModal(for: window)
    }

    // MARK: - JavaScript dialogs and new windows

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }

    /// target="_blank" links ("Open the original") go to the default browser.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url, url.scheme == "http" || url.scheme == "https" {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    // MARK: - Menu (so ⌘Q / ⌘W / ⌘R / ⌘Z behave like a real app)

    private func buildMenu() {
        let main = NSMenu()

        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "About Culture Engine", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Show Data Folder", action: #selector(showDataFolder), keyEquivalent: "")
        appMenu.addItem(withTitle: "Show Server Log", action: #selector(showLog), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Hide Culture Engine", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: "Quit Culture Engine", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        main.addItem(appItem)

        let editItem = NSMenuItem()
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        let redo = editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu
        main.addItem(editItem)

        let viewItem = NSMenuItem()
        let viewMenu = NSMenu(title: "View")
        viewMenu.addItem(withTitle: "Reload", action: #selector(reload), keyEquivalent: "r")
        viewMenu.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        viewItem.submenu = viewMenu
        main.addItem(viewItem)

        let windowItem = NSMenuItem()
        let windowMenu = NSMenu(title: "Window")
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.miniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowItem.submenu = windowMenu
        main.addItem(windowItem)

        NSApp.mainMenu = main
        NSApp.windowsMenu = windowMenu
    }

    @objc private func reload() {
        if ready { webView.load(URLRequest(url: appURL)) }
    }

    @objc private func showDataFolder() { NSWorkspace.shared.activateFileViewerSelecting([dataDir]) }

    @objc private func showLog() { NSWorkspace.shared.open(logURL) }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
