// DGTLize — native macOS window (the ClipVault / Culture Engine recipe).
//
// A real NSWindow hosting a WKWebView, with no browser chrome. The app starts the local
// server (.venv/bin/python -m dgtlize serve), waits for /healthz, then loads the panel.
// Quitting the app stops the server; if the app dies, the server sees its stdin close
// and stops too.
//
// Two things a browser can't do, this file does:
//   - "Add clips" and "Choose song" open an NSOpenPanel and hand the panel real paths
//     (window.DGTLize.picked), so a 4K clip is read in place instead of uploaded;
//   - files dragged in from Finder arrive as paths too (window.DGTLize.dropped).
// confirm() gets a real sheet, and outside links open in the browser.
//
// Built by native/build-app.sh into DGTLize.app (gitignored), or by native/build-dmg.sh into a
// self-contained copy with its own Python and ffmpeg (dist/, gitignored).

import Cocoa
import UniformTypeIdentifiers
import WebKit

/// Takes file drags itself, so the page gets paths rather than anonymous File objects.
final class DropWebView: WKWebView {
    var onDragging: ((Bool) -> Void)?
    var onDrop: (([String]) -> Void)?

    private func files(_ info: NSDraggingInfo?) -> [URL] {
        guard let info else { return [] }
        let options: [NSPasteboard.ReadingOptionKey: Any] = [.urlReadingFileURLsOnly: true]
        return info.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: options) as? [URL] ?? []
    }

    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        guard !files(sender).isEmpty else { return super.draggingEntered(sender) }
        onDragging?(true)
        return .copy
    }

    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation {
        guard !files(sender).isEmpty else { return super.draggingUpdated(sender) }
        return .copy
    }

    override func draggingExited(_ sender: NSDraggingInfo?) {
        guard !files(sender).isEmpty else { return super.draggingExited(sender) }
        onDragging?(false)
    }

    override func prepareForDragOperation(_ sender: NSDraggingInfo) -> Bool {
        files(sender).isEmpty ? super.prepareForDragOperation(sender) : true
    }

    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        let urls = files(sender)
        guard !urls.isEmpty else { return super.performDragOperation(sender) }
        onDrop?(urls.map(\.path))
        return true
    }

    override func concludeDragOperation(_ sender: NSDraggingInfo?) {
        guard !files(sender).isEmpty else { return super.concludeDragOperation(sender) }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    private var window: NSWindow!
    private var webView: DropWebView!
    private var server: Process?
    private var serverStdin: Pipe?
    private var attempts = 0
    private var ready = false

    private let port = ProcessInfo.processInfo.environment["DGTLIZE_PORT"] ?? "8793"
    private var appURL: URL { URL(string: "http://127.0.0.1:\(port)/")! }
    private var dataDir: URL {
        if let dir = ProcessInfo.processInfo.environment["DGTLIZE_DATA_DIR"], !dir.isEmpty {
            return URL(fileURLWithPath: (dir as NSString).expandingTildeInPath)
        }
        return FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".dgtlize")
    }
    private var logURL: URL { dataDir.appendingPathComponent("server.log") }
    private var exportDir: URL {
        FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Movies/DGTLize")
    }

    /// A path baked into Info.plist. build-app.sh bakes absolute paths into this checkout;
    /// build-dmg.sh bakes relative ones, which live inside this app's Resources.
    private func bakedPath(_ key: String) -> String? {
        guard let value = Bundle.main.object(forInfoDictionaryKey: key) as? String, !value.isEmpty else { return nil }
        if value.hasPrefix("/") { return value }
        return Bundle.main.resourceURL?.appendingPathComponent(value).path
    }

    /// True for the build from build-dmg.sh, which carries its own Python, code and ffmpeg.
    private var selfContained: Bool {
        Bundle.main.object(forInfoDictionaryKey: "DZSelfContained") as? Bool ?? false
    }

    /// The DGTLize folder (a clone of stfphen/dgtlize). DGTLIZE_HOME wins, then the path baked
    /// in at build time, then the folder the app bundle sits in.
    private var appRoot: URL? {
        let fm = FileManager.default
        var candidates: [String] = []
        if !selfContained, let home = ProcessInfo.processInfo.environment["DGTLIZE_HOME"], !home.isEmpty {
            candidates.append(home)
        }
        if let baked = bakedPath("DZAppRoot") { candidates.append(baked) }
        candidates.append(Bundle.main.bundleURL.deletingLastPathComponent().path)
        return candidates
            .map { URL(fileURLWithPath: $0) }
            .first { fm.fileExists(atPath: $0.appendingPathComponent("dgtlize/__main__.py").path) }
    }

    /// The venv's python, so numpy and OpenCV are the pinned ones.
    private func python(in root: URL) -> String? {
        let fm = FileManager.default
        var candidates: [String] = []
        if let baked = bakedPath("DZPythonPath") { candidates.append(baked) }
        candidates.append(root.appendingPathComponent(".venv/bin/python").path)
        return candidates.first { fm.isExecutableFile(atPath: $0) }
    }

    /// Finder-launched apps get a bare PATH, so pass the ffmpeg the app was built with.
    private var ffmpeg: String? {
        let fm = FileManager.default
        var candidates: [String] = []
        if let baked = bakedPath("DZFFmpegPath") { candidates.append(baked) }
        // The self-contained build uses only its own ffmpeg, so a broken copy shows up.
        if !selfContained { candidates += ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"] }
        return candidates.first { fm.isExecutableFile(atPath: $0) }
    }

    // MARK: - Lifecycle

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        buildWindow()
        showSplash("Starting DGTLize…", detail: "Waking the beat engine.")
        if startServer() { waitForServer() }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) {
        server?.terminate()   // SIGTERM: the server cancels a running render first
    }

    // MARK: - Server

    private func startServer() -> Bool {
        // The self-contained build can only be repaired by installing it again.
        let reinstall = "This copy of DGTLize is incomplete. Drag DGTLize from its disk image to Applications again."
        guard let root = appRoot else {
            showSplash("Can't find DGTLize", detail: selfContained ? reinstall
                       : "Set DGTLIZE_HOME to your DGTLize folder, or rebuild the app with native/build-app.sh.")
            return false
        }
        guard let python = python(in: root) else {
            showSplash("The Python environment is missing", detail: selfContained ? reinstall
                       : "Run native/build-app.sh in \(root.path) again. It creates .venv and installs numpy and OpenCV.")
            return false
        }
        guard let ffmpeg else {
            showSplash("ffmpeg not found", detail: selfContained ? reinstall
                       : "Install it with  brew install ffmpeg  then reopen DGTLize.")
            return false
        }

        try? FileManager.default.createDirectory(at: dataDir, withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: logURL.path, contents: nil)   // one log per launch
        let log = try? FileHandle(forWritingTo: logURL)

        var env = ProcessInfo.processInfo.environment
        env["DGTLIZE_PORT"] = port
        env["DGTLIZE_EXIT_ON_STDIN_CLOSE"] = "1"
        env["DGTLIZE_FFMPEG"] = ffmpeg
        env["PYTHONUNBUFFERED"] = "1"
        let ffmpegDir = URL(fileURLWithPath: ffmpeg).deletingLastPathComponent().path
        if selfContained {
            // Only what's inside the app: no Homebrew tools, no user site-packages, and no
            // bytecode written into the signed bundle (build-dmg.sh compiles it ahead).
            env["PATH"] = "\(ffmpegDir):/usr/bin:/bin"
            env["PYTHONNOUSERSITE"] = "1"
            env["PYTHONDONTWRITEBYTECODE"] = "1"
            env["DGTLIZE_SELF_CONTAINED"] = "1"     // a copy made to give away: no Claude in it
            env.removeValue(forKey: "PYTHONHOME")
            env.removeValue(forKey: "PYTHONPATH")
        } else {
            env["PATH"] = "\(ffmpegDir):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
        }

        let stdin = Pipe()
        let process = Process()
        process.executableURL = URL(fileURLWithPath: python)
        process.arguments = ["-m", "dgtlize", "serve"]
        process.currentDirectoryURL = root
        process.environment = env
        process.standardInput = stdin
        process.standardOutput = log ?? FileHandle.nullDevice
        process.standardError = log ?? FileHandle.nullDevice
        process.terminationHandler = { [weak self] proc in
            DispatchQueue.main.async {
                guard let self, !self.ready else { return }
                // 3 = the port is taken. If it's another DGTLize, the health check finds it.
                if proc.terminationStatus == 3 { return }
                self.attempts = Int.max   // stop polling
                self.showSplash("DGTLize stopped (exit \(proc.terminationStatus))",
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

    /// Poll /healthz until the server answers.
    private func waitForServer() {
        guard attempts != Int.max else { return }
        attempts += 1
        var request = URLRequest(url: appURL.appendingPathComponent("healthz"))
        request.timeoutInterval = 2
        request.cachePolicy = .reloadIgnoringLocalCacheData

        URLSession.shared.dataTask(with: request) { [weak self] data, response, _ in
            guard let self else { return }
            let up = (response as? HTTPURLResponse)?.statusCode == 200
                && data.map { String(decoding: $0, as: UTF8.self) } == "dgtlize"
            DispatchQueue.main.async {
                if up {
                    self.ready = true
                    self.webView.load(URLRequest(url: self.appURL))
                } else if self.attempts == Int.max {
                    return
                } else if self.attempts > 120 {   // ~1 minute
                    self.showSplash("DGTLize didn't start",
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
        config.userContentController.add(self, name: "dgtlize")
        config.mediaTypesRequiringUserActionForPlayback = []
        webView = DropWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground")   // no white flash on load
        webView.onDragging = { [weak self] on in self?.callPage("window.DGTLize && window.DGTLize.dragging(\(on))") }
        webView.onDrop = { [weak self] paths in self?.callPage("window.DGTLize && window.DGTLize.dropped(\(Self.json(paths)))") }

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1320, height: 860),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "DGTLize"
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.appearance = NSAppearance(named: .darkAqua)   // the UI is black + gold
        window.backgroundColor = .black
        window.minSize = NSSize(width: 980, height: 640)
        window.contentView = webView
        window.center()
        window.setFrameAutosaveName("DGTLizeMainWindow")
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
          .eq{display:flex;gap:6px;align-items:center;justify-content:center;height:56px;margin:0 auto 22px}
          .eq i{width:7px;border-radius:4px;background:#5a5a56;animation:eq 1.1s ease-in-out infinite}
          .eq i:nth-child(1){height:40%}.eq i:nth-child(2){height:75%;animation-delay:-.4s}
          .eq i:nth-child(3){height:100%;background:#F0CF50;animation-delay:-.7s}
          .eq i:nth-child(4){height:60%;animation-delay:-.2s}.eq i:nth-child(5){height:35%;animation-delay:-.55s}
          @keyframes eq{50%{transform:scaleY(.4)}}
          @media (prefers-reduced-motion:reduce){.eq i{animation:none}}
          h1{font-size:17px;font-weight:700;margin:0 0 8px}
          p{font-size:13px;color:#8a8a8a;margin:0 auto;max-width:460px;line-height:1.5;word-break:break-word}
        </style></head>
        <body><div><div class="eq"><i></i><i></i><i></i><i></i><i></i></div><h1>\(esc(title))</h1><p>\(esc(detail))</p></div></body></html>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }

    // MARK: - The page's bridge: file pickers

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "dgtlize", let body = message.body as? [String: Any],
              (body["action"] as? String) == "pick" else { return }
        let kind = (body["kind"] as? String) == "audio" ? "audio" : "clips"
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canCreateDirectories = false
        if kind == "audio" {
            panel.message = "Choose the song to cut to"
            panel.prompt = "Use Song"
            panel.allowsMultipleSelection = false
            panel.canChooseDirectories = false
            panel.allowedContentTypes = [.audio, .mpeg4Audio, .mp3, .wav, .aiff]
        } else {
            panel.message = "Choose up to 50 clips, or a folder of them"
            panel.prompt = "Add Clips"
            panel.allowsMultipleSelection = true
            panel.canChooseDirectories = true
            panel.allowedContentTypes = [.movie, .video, .quickTimeMovie, .mpeg4Movie, .folder]
        }
        panel.beginSheetModal(for: window) { [weak self] response in
            guard let self, response == .OK else { return }
            let paths = panel.urls.map(\.path)
            self.callPage("window.DGTLize && window.DGTLize.picked(\(Self.json(kind)), \(Self.json(paths)))")
        }
    }

    private func callPage(_ script: String) {
        DispatchQueue.main.async { self.webView.evaluateJavaScript(script, completionHandler: nil) }
    }

    private static func json(_ value: Any) -> String {
        let wrapped = [value]
        guard let data = try? JSONSerialization.data(withJSONObject: wrapped, options: [.fragmentsAllowed]),
              let text = String(data: data, encoding: .utf8) else { return "null" }
        return String(text.dropFirst().dropLast())   // strip the wrapping [ ]
    }

    // MARK: - Navigation, dialogs, new windows

    private func isAppURL(_ url: URL?) -> Bool {
        guard let url else { return false }
        if url.scheme == "blob" || url.scheme == "about" || url.scheme == "data" { return true }
        return (url.host == "127.0.0.1" || url.host == "localhost") && url.port.map(String.init) == port
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = navigationAction.request.url, !isAppURL(url),
           url.scheme == "http" || url.scheme == "https" {
            NSWorkspace.shared.open(url)
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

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

    // MARK: - Menu (so ⌘Q / ⌘W / ⌘R / ⌘O behave like a real app)

    private func buildMenu() {
        let main = NSMenu()

        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "About DGTLize", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Show Exports", action: #selector(showExports), keyEquivalent: "e")
        appMenu.addItem(withTitle: "Show Data Folder", action: #selector(showDataFolder), keyEquivalent: "")
        appMenu.addItem(withTitle: "Show Server Log", action: #selector(showLog), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Hide DGTLize", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: "Quit DGTLize", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        main.addItem(appItem)

        let fileItem = NSMenuItem()
        let fileMenu = NSMenu(title: "File")
        fileMenu.addItem(withTitle: "Add Clips…", action: #selector(addClips), keyEquivalent: "o")
        let song = fileMenu.addItem(withTitle: "Choose Song…", action: #selector(chooseSong), keyEquivalent: "o")
        song.keyEquivalentModifierMask = [.command, .shift]
        fileItem.submenu = fileMenu
        main.addItem(fileItem)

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

    @objc private func addClips() {
        if ready { callPage("document.getElementById('addClips') && document.getElementById('addClips').click()") }
    }

    @objc private func chooseSong() {
        if ready { callPage("document.getElementById('pickAudio') && document.getElementById('pickAudio').click()") }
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
