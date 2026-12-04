import AppKit
import Carbon.HIToolbox
import Combine
import SwiftUI

/// What the cover does to the rest of the Mac. Tests stand in for it, so that running them
/// neither covers the screen nor locks anything down.
@MainActor
struct CoverSystem {
    var screenFrames: () -> [CGRect]
    var level: NSWindow.Level
    var isInFront: () -> Bool
    var comeToFront: () -> Void
    var setPresentation: (NSApplication.PresentationOptions) -> Void

    static let mac = CoverSystem(
        screenFrames: { NSScreen.screens.map(\.frame) },
        level: .screenSaver,
        isInFront: { NSWorkspace.shared.frontmostApplication == NSRunningApplication.current },
        // Ignoring other apps, deprecated as that is: the cover comes up from a timer, and then a
        // plain `activate()` leaves the other app in front while `isActive` claims otherwise.
        comeToFront: { NSApp.activate(ignoringOtherApps: true) },
        setPresentation: { if NSApp.presentationOptions != $0 { NSApp.presentationOptions = $0 } })
}

/// Covers every screen for the last minutes of an unprayed prayer. The cover goes when the
/// prayer is marked as prayed, when its time runs out, or when Namaz is quit.
@MainActor
final class TakeoverController {
    /// While Namaz is the app in front, these have macOS itself shut ways round the cover: ⌘Tab,
    /// Hide, the Dock, the menu bar and, from macOS 27, hot corners.
    static var lockdown: NSApplication.PresentationOptions {
        var options: NSApplication.PresentationOptions = [
            .hideDock, .hideMenuBar, .disableProcessSwitching, .disableHideApplication,
        ]
        // `.disableScreenCornerInteractions`, by value so that older SDKs still build this.
        if #available(macOS 27, *) { options.insert(.init(rawValue: 1 << 15)) }
        return options
    }

    private let model: AppModel
    private let system: CoverSystem
    private(set) var panels: [CoverPanel] = []
    private let quitHotKey = QuitHotKey()
    private var observers = Set<AnyCancellable>()
    private var isCovering = false
    /// Watches for anything moving the cover aside, only while it is up.
    private var watch: AnyCancellable?
    /// The app the user was in when the cover took the keyboard, to give it back to afterwards.
    private var previouslyActive: NSRunningApplication?

    init(model: AppModel, system: CoverSystem = .mac) {
        self.model = model
        self.system = system

        model.$warning
            .combineLatest(model.$settings.map(\.endOfTimeCover))
            .map { warning, coverIsOn in coverIsOn && (warning?.urgency ?? .calm) >= .ten }
            .removeDuplicates()
            .sink { [weak self] shouldCover in
                self?.isCovering = shouldCover
                self?.update()
            }
            .store(in: &observers)

        // A display plugged in while the cover is up must be covered too.
        NotificationCenter.default.publisher(for: NSApplication.didChangeScreenParametersNotification)
            .receive(on: DispatchQueue.main)
            .sink { [weak self] _ in self?.update() }
            .store(in: &observers)
    }

    private func update() {
        quitHotKey.isHeld = isCovering
        guard isCovering else {
            watch = nil
            system.setPresentation([])
            // No fade: the view empties as soon as the warning goes, so there is nothing left to
            // fade, and a panel that lingers would keep swallowing clicks and keys.
            panels.forEach { $0.orderOut(nil) }
            handBackKeyboard()
            return
        }

        let screens = system.screenFrames()
        while panels.count < screens.count { panels.append(makePanel()) }
        panels.dropFirst(screens.count).forEach { $0.orderOut(nil) }
        for (panel, screen) in zip(panels, screens) {
            panel.setFrame(screen, display: true)
            // If ⌘Q could not be reserved, the cover has to offer the way out itself.
            (panel.contentView as? ClickThroughHostingView<TakeoverView>)?.rootView =
                TakeoverView(model: model, offersQuit: !quitHotKey.isReserved)
            // Already up, as when a display changes: the new frame is all it needs.
            if panel.isVisible { continue }
            panel.alphaValue = 0
            panel.orderFrontRegardless()
            NSAnimationContext.runAnimationGroup { context in
                context.duration = 0.4
                panel.animator().alphaValue = 1
            }
        }
        takeKeyboard()
        if watch == nil { watch = watchForEscapes() }
    }

    /// Take the keyboard if the system lets us, so typing does not carry on unseen in the app
    /// underneath, and lock the rest down. The cover stays up whether or not this succeeds.
    private func takeKeyboard() {
        if previouslyActive == nil, let front = NSWorkspace.shared.frontmostApplication,
           front != NSRunningApplication.current {
            previouslyActive = front
        }
        // A cover on another screen that the user has clicked keeps the keyboard.
        if !panels.contains(where: \.isKeyWindow) { panels.first?.makeKey() }
        // Asked again until Namaz really is in front, the only app whose options macOS honours.
        if !system.isInFront() { system.comeToFront() }
        system.setPresentation(Self.lockdown)
    }

    /// Changing Space, switching app or waking the display can each leave the cover behind or
    /// under something. It is put back at every such sign, and once a second for any that gives
    /// none.
    private func watchForEscapes() -> AnyCancellable {
        let workspace = NSWorkspace.shared.notificationCenter
        let names = [
            NSWorkspace.activeSpaceDidChangeNotification,
            NSWorkspace.didActivateApplicationNotification,
            NSWorkspace.screensDidWakeNotification,
        ]
        // Onto the main queue before any closure here runs, for the reason in `AppModel.start`.
        let signs = Publishers.MergeMany(names.map { workspace.publisher(for: $0) })
            .receive(on: DispatchQueue.main)
            .map { _ in () }
        let beat = Timer.publish(every: 1, on: .main, in: .common).autoconnect().map { _ in () }
        return signs.merge(with: beat).sink { [weak self] in self?.holdOn() }
    }

    private func holdOn() {
        guard isCovering else { return }
        panels.prefix(system.screenFrames().count).forEach { $0.orderFrontRegardless() }
        takeKeyboard()
    }

    /// Namaz has no window of its own to keep the keyboard in, so without this the user's app
    /// would stay without focus until clicked, and a habitual ⌘Q would quit Namaz.
    private func handBackKeyboard() {
        guard let previous = previouslyActive else { return }
        previouslyActive = nil
        guard NSApp.isActive, !previous.isTerminated else { return }
        NSApp.yieldActivation(to: previous)
        previous.activate()
    }

    private func makePanel() -> CoverPanel {
        let panel = CoverPanel()
        panel.level = system.level
        let hosting = ClickThroughHostingView(rootView: TakeoverView(model: model))
        hosting.sizingOptions = []
        panel.contentView = hosting
        return panel
    }
}

/// ⌘Q for the whole system, held only while the screen is covered.
///
/// The cover cannot count on having keyboard focus: macOS may leave it with the app the user
/// was typing in, and an ordinary ⌘Q would then quit that app, out of sight. A hot key reaches
/// Namaz whichever app is in front. It is the one way out of the cover other than praying, so
/// if reserving the key fails, the cover shows a Quit button in its place.
@MainActor
private final class QuitHotKey {
    /// False while held if the system refused the key.
    private(set) var isReserved = false
    private var hotKey: EventHotKeyRef?
    private var handler: EventHandlerRef?

    var isHeld = false {
        didSet {
            guard isHeld != oldValue else { return }
            if isHeld { hold() } else { release() }
        }
    }

    private func hold() {
        if handler == nil {
            var pressed = EventTypeSpec(
                eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
            InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in
                // Hot keys are delivered on the main thread, through the app's event loop.
                MainActor.assumeIsolated { NSApp.terminate(nil) }
                return noErr
            }, 1, &pressed, nil, &handler)
        }
        let status = RegisterEventHotKey(
            UInt32(kVK_ANSI_Q), UInt32(cmdKey), EventHotKeyID(signature: 0x4E4D_5A51, id: 1),
            GetApplicationEventTarget(), 0, &hotKey)
        isReserved = status == noErr
        if !isReserved { Log.info("Could not reserve ⌘Q while the screen is covered (\(status))") }
    }

    private func release() {
        if let hotKey { UnregisterEventHotKey(hotKey) }
        hotKey = nil
        isReserved = false
    }
}
