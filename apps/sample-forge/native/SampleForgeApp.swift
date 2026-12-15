// Sample Forge — native macOS window (built the same way as ClipVault's and
// the Culture Engine's).
//
// A real NSWindow hosting a WKWebView, with no browser chrome. The app starts
// the local server (node server/server.mjs), waits for it to answer, then loads
// the UI. Quitting the app stops the server; if the app dies, the server sees
// its stdin close and stops too.
//
// WKWebView does nothing by default for <input type="file">, confirm() or
// target=_blank, so this file handles all three: "Add track" opens a real
// Open panel filtered to audio, "Delete sample?" gets a real dialog, and
// outside links open in the browser. Audio may play without a click first
// (the page still starts it from one), and a file dropped outside the drop
// zones never navigates the window away from the app.
//
// An audio file opened with Sample Forge (Finder's Open With, the Dock icon, or
// another app running `open -b io.dgtl.sample-forge song.wav`) becomes a
// reference: see "Files opened with Sample Forge" below.
//
// Built by native/build-app.sh into "Sample Forge.app" (gitignored), which runs
// this checkout in place, or by native/build-dmg.sh into a self-contained app
// that carries its own code (Contents/Resources/app) and node (Contents/MacOS).

import Cocoa
import UniformTypeIdentifiers
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var server: Process?
    private var serverStdin: Pipe?
    private var attempts = 0
    private var ready = false

    /// Files opened with Sample Forge that the page hasn't been given yet.
    private var pendingFiles: [URL] = []
    /// The page has loaded the library and said so ("ready"). Cleared on every navigation.
    private var pageReady = false
    /// A batch is uploading; files opened meanwhile wait for the next one.
    private var handingOver = false

    private let port = ProcessInfo.processInfo.environment["SAMPLE_FORGE_PORT"] ?? "8795"
    private var appURL: URL { URL(string: "http://127.0.0.1:\(port)/")! }
    /// Absolute only: the server resolves a relative SAMPLE_FORGE_DATA_DIR against
    /// the app folder, which this side can't see, so a relative one is ignored here.
    private var dataDir: URL {
        if let dir = ProcessInfo.processInfo.environment["SAMPLE_FORGE_DATA_DIR"], !dir.isEmpty {
            let expanded = (dir as NSString).expandingTildeInPath
            if expanded.hasPrefix("/") { return URL(fileURLWithPath: expanded) }
        }
        return FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".sample-forge")
    }
    private var exportDir: URL {
        if let dir = ProcessInfo.processInfo.environment["SAMPLE_FORGE_EXPORT_DIR"], !dir.isEmpty {
            return URL(fileURLWithPath: (dir as NSString).expandingTildeInPath)
        }
        return FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Music/Sample Forge")
    }
    private var logURL: URL { dataDir.appendingPathComponent("server.log") }

    /// The copy of the code inside the bundle (Contents/Resources/app), which only
    /// the portable build (native/build-dmg.sh) ships, with its UI already built.
    private var bundledRoot: URL? {
        guard let app = Bundle.main.resourceURL?.appendingPathComponent("app") else { return nil }
        return FileManager.default.fileExists(atPath: app.appendingPathComponent("server/server.mjs").path) ? app : nil
    }

    /// The app folder (this repo). SAMPLE_FORGE_HOME wins, then the code inside
    /// the bundle, then the path baked in at build time, then the folder the app
    /// bundle sits in.
    private var appRoot: URL? {
        let fm = FileManager.default
        var candidates: [String] = []
        if let home = ProcessInfo.processInfo.environment["SAMPLE_FORGE_HOME"], !home.isEmpty { candidates.append(home) }
        if let bundled = bundledRoot { candidates.append(bundled.path) }
        if let baked = Bundle.main.object(forInfoDictionaryKey: "SFAppRoot") as? String { candidates.append(baked) }
        candidates.append(Bundle.main.bundleURL.deletingLastPathComponent().path)
        return candidates
            .map { URL(fileURLWithPath: $0) }
            .first { fm.fileExists(atPath: $0.appendingPathComponent("server/server.mjs").path) }
    }

    /// Apps opened from Finder don't get the shell's PATH (nvm, Homebrew), so
    /// use the node inside the bundle (portable build), then the node the app
    /// was built with, then the usual install locations.
    private var nodeBinary: String? {
        let fm = FileManager.default
        var candidates: [String] = []
        if let bundled = Bundle.main.url(forAuxiliaryExecutable: "node") { candidates.append(bundled.path) }
        if let baked = Bundle.main.object(forInfoDictionaryKey: "SFNodePath") as? String { candidates.append(baked) }
        candidates += ["/opt/homebrew/bin/node", "/usr/local/bin/node"]
        return candidates.first { fm.isExecutableFile(atPath: $0) }
    }

    // MARK: - Lifecycle

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        buildWindow()
        showSplash("Starting Sample Forge…", detail: "Opening the library.")
        if startServer() { waitForServer() }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) {
        server?.terminate()
    }

    // MARK: - Server

    private func startServer() -> Bool {
        guard let root = appRoot else {
            showSplash("Can't find Sample Forge",
                       detail: "Set SAMPLE_FORGE_HOME to the Sample Forge folder, or rebuild the app with native/build-app.sh.")
            return false
        }
        guard let node = nodeBinary else {
            showSplash("Node.js not found",
                       detail: "Install Node 22 or newer, then rebuild the app with native/build-app.sh.")
            return false
        }
        // The bundled copy has no node_modules: its UI is built and the server needs none.
        let bundled = root.standardizedFileURL.path == bundledRoot?.standardizedFileURL.path
        guard bundled || FileManager.default.fileExists(atPath: root.appendingPathComponent("node_modules").path) else {
            showSplash("Dependencies missing", detail: "Run npm install in \(root.path), then reopen the app.")
            return false
        }

        try? FileManager.default.createDirectory(at: dataDir, withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: logURL.path, contents: nil)   // one log per launch
        let log = try? FileHandle(forWritingTo: logURL)

        var env = ProcessInfo.processInfo.environment
        env["SAMPLE_FORGE_PORT"] = port
        env["SAMPLE_FORGE_EXIT_ON_STDIN_CLOSE"] = "1"
        if bundled { env["SAMPLE_FORGE_PREBUILT_UI"] = "1" }   // the bundle is signed and may be read-only
        let nodeDir = URL(fileURLWithPath: node).deletingLastPathComponent().path
        env["PATH"] = "\(nodeDir):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"

        let stdin = Pipe()
        let process = Process()
        process.executableURL = URL(fileURLWithPath: node)
        process.arguments = ["server/server.mjs"]
        process.currentDirectoryURL = root
        process.environment = env
        process.standardInput = stdin
        process.standardOutput = log ?? FileHandle.nullDevice
        process.standardError = log ?? FileHandle.nullDevice
        process.terminationHandler = { [weak self] proc in
            DispatchQueue.main.async {
                guard let self, !self.ready else { return }
                self.attempts = Int.max   // stop polling
                self.showSplash("Sample Forge stopped (exit \(proc.terminationStatus))",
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
                && data.map { String(decoding: $0, as: UTF8.self) } == "sample-forge"
            DispatchQueue.main.async {
                if up {
                    self.ready = true
                    self.webView.load(URLRequest(url: self.appURL))
                } else if self.attempts == Int.max {
                    return
                } else if self.attempts > 240 {   // ~2 minutes
                    self.showSplash("Sample Forge didn't start",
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
        config.mediaTypesRequiringUserActionForPlayback = []
        // The page's full-screen view asks for the window to go full screen
        // (requestFullscreen). WebKit only allows that when this is on.
        if #available(macOS 12.3, *) {
            config.preferences.isElementFullscreenEnabled = true
        }
        // The page says "ready" here once it has loaded the library (Forge.jsx).
        config.userContentController.add(self, name: "sampleForge")
        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground")   // no white flash on load

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1320, height: 900),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "Sample Forge"
        window.titlebarAppearsTransparent = true
        window.appearance = NSAppearance(named: .darkAqua)   // the UI is black + gold
        window.backgroundColor = .black
        window.minSize = NSSize(width: 980, height: 660)
        window.contentView = webView
        window.center()
        window.setFrameAutosaveName("SampleForgeMainWindow")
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
          .bars{display:flex;gap:6px;align-items:center;justify-content:center;height:58px;margin:0 auto 22px}
          .bars i{display:block;width:7px;border-radius:4px;background:#F0CF50;animation:pulse 1.4s ease-in-out infinite}
          .bars i:nth-child(1){height:22px}.bars i:nth-child(2){height:44px;animation-delay:.15s}
          .bars i:nth-child(3){height:58px;animation-delay:.3s}.bars i:nth-child(4){height:36px;animation-delay:.45s}
          .bars i:nth-child(5){height:18px;animation-delay:.6s}
          @keyframes pulse{0%,100%{opacity:.35}50%{opacity:1}}
          @media (prefers-reduced-motion:reduce){.bars i{animation:none;opacity:.8}}
          h1{font-size:17px;font-weight:700;margin:0 0 8px}
          p{font-size:13px;color:#8a8a8a;margin:0 auto;max-width:460px;line-height:1.5;word-break:break-word}
        </style></head>
        <body><div><div class="bars"><i></i><i></i><i></i><i></i><i></i></div><h1>\(esc(title))</h1><p>\(esc(detail))</p></div></body></html>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }

    // MARK: - Navigation: stay on the app, send outside links to the browser

    private func isAppURL(_ url: URL?) -> Bool {
        guard let url else { return false }
        if url.scheme == "blob" || url.scheme == "about" || url.scheme == "data" { return true }
        return (url.host == "127.0.0.1" || url.host == "localhost") && url.port.map(String.init) == port
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        pageReady = false   // a new page (a reload, the splash) says when it's ready again
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { return decisionHandler(.cancel) }
        // A file dropped outside a drop zone would otherwise replace the app with the file.
        if url.isFileURL { return decisionHandler(.cancel) }
        if !isAppURL(url), url.scheme == "http" || url.scheme == "https" {
            NSWorkspace.shared.open(url)
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    // MARK: - <input type="file">

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.title = "Add reference tracks"
        panel.prompt = "Add"
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.allowedContentTypes = [.audio]
        panel.beginSheetModal(for: window) { response in
            completionHandler(response == .OK ? panel.urls : nil)
        }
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

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url, url.scheme == "http" || url.scheme == "https" {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    // MARK: - Files opened with Sample Forge
    //
    // Open With, a file dropped on the Dock icon, and another app running
    // `open -b io.dgtl.sample-forge song.wav` (DGTLize's "Open Sample Forge") all
    // arrive here, whether the app was running or this launched it. The window
    // posts each file to /api/references exactly as the page posts a dropped one:
    // the same endpoint, the page's own session cookie, and no Origin. So the
    // server's guards are unchanged and a web page gains nothing. Then it calls
    // the page's sampleForgeHandedOver, which lists the new references, reads and
    // analyses them like dropped files, and shows any refusal (all three slots
    // full, already loaded, not audio). Files that arrive before the page has
    // loaded the library wait for its "ready" message.

    func application(_ application: NSApplication, open urls: [URL]) {
        let files = urls.filter { url in
            url.isFileURL && (try? url.resourceValues(forKeys: [.isRegularFileKey]))?.isRegularFile == true
        }
        guard !files.isEmpty else { return }
        pendingFiles += files
        window?.makeKeyAndOrderFront(nil)   // nil on a cold launch: the window comes up anyway
        NSApp.activate(ignoringOtherApps: true)
        handOverFiles()
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "sampleForge", message.body as? String == "ready", message.frameInfo.isMainFrame,
              let url = message.frameInfo.request.url, url.scheme == "http", isAppURL(url) else { return }
        pageReady = true
        handOverFiles()
    }

    private func handOverFiles() {
        guard pageReady, !handingOver, !pendingFiles.isEmpty else { return }
        handingOver = true
        let files = pendingFiles
        pendingFiles = []
        // The session cookie is HttpOnly, so the page can't read it, but its own window can.
        webView.configuration.websiteDataStore.httpCookieStore.getAllCookies { [weak self] cookies in
            guard let self else { return }
            let session = cookies.first { $0.name == "sf_session_\(self.port)" }
            self.upload(files[...], cookie: session, results: [])
        }
    }

    /// One file at a time, in order, so the three-slot limit refuses the right ones.
    private func upload(_ files: ArraySlice<URL>, cookie: HTTPCookie?, results: [[String: Any]]) {
        guard let file = files.first else { return report(results) }
        let name = file.lastPathComponent.precomposedStringWithCanonicalMapping
        var request = URLRequest(url: appURL.appendingPathComponent("api/references"))
        request.httpMethod = "POST"
        request.httpShouldHandleCookies = false   // exactly the page's cookie, nothing from URLSession's jar
        request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue(Self.headerSafe(name), forHTTPHeaderField: "X-Filename")
        if let cookie { request.setValue("\(cookie.name)=\(cookie.value)", forHTTPHeaderField: "Cookie") }
        URLSession.shared.uploadTask(with: request, fromFile: file) { [weak self] data, response, error in
            let result: [String: Any] = [
                "name": name,
                "status": (response as? HTTPURLResponse)?.statusCode ?? 0,
                "body": data.map { String(decoding: $0, as: UTF8.self) } ?? "",
                "error": error?.localizedDescription ?? ""
            ]
            DispatchQueue.main.async { self?.upload(files.dropFirst(), cookie: cookie, results: results + [result]) }
        }.resume()
    }

    private func report(_ results: [[String: Any]]) {
        webView.callAsyncJavaScript("await window.sampleForgeHandedOver?.(files); return true;",
                                    arguments: ["files": results], in: nil, in: .page) { [weak self] _ in
            // A page reloaded mid-upload misses this call, but lists the new references when it loads.
            guard let self else { return }
            self.handingOver = false
            self.handOverFiles()   // anything opened while this batch uploaded
        }
    }

    /// Percent-encoded down to ASCII letters, digits and -._~ (CharacterSet.alphanumerics
    /// lets non-ASCII letters through, which a header can't carry). The server decodes it.
    private static func headerSafe(_ name: String) -> String {
        let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
        return name.addingPercentEncoding(withAllowedCharacters: allowed) ?? ""
    }

    // MARK: - Menu (so ⌘Q / ⌘W / ⌘R / ⌘Z behave like a real app)

    private func buildMenu() {
        let main = NSMenu()

        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "About Sample Forge", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Show Exports Folder", action: #selector(showExports), keyEquivalent: "e")
        appMenu.addItem(withTitle: "Show Library Folder", action: #selector(showDataFolder), keyEquivalent: "")
        appMenu.addItem(withTitle: "Show Server Log", action: #selector(showLog), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Hide Sample Forge", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: "Quit Sample Forge", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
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

    @objc private func showExports() {
        try? FileManager.default.createDirectory(at: exportDir, withIntermediateDirectories: true)
        NSWorkspace.shared.open(exportDir)
    }

    @objc private func showDataFolder() { NSWorkspace.shared.activateFileViewerSelecting([dataDir]) }

    @objc private func showLog() { NSWorkspace.shared.open(logURL) }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
