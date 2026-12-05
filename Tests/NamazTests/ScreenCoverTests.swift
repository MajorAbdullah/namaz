import AppKit
import NamazCore
import Testing
@testable import Namaz

/// The controller that raises the screen cover and holds it there, run against a stand-in for the
/// Mac so that the test neither covers the screen nor locks anything down.
@MainActor
@Suite struct ScreenCoverTests {
    final class FakeMac {
        var options: NSApplication.PresentationOptions = []
        var timesBroughtForward = 0

        @MainActor var system: CoverSystem {
            CoverSystem(
                screenFrames: { [CGRect(x: 4, y: 4, width: 8, height: 8)] },
                level: .normal,
                isInFront: { false },
                comeToFront: { self.timesBroughtForward += 1 },
                setPresentation: { self.options = $0 })
        }
    }

    /// A model that keeps to itself, with eight minutes left before today's Asr.
    func modelNearTheEndOfDhuhr() throws -> AppModel {
        _ = NSApplication.shared
        let settings = AppSettings.defaults()
        let schedule = try #require(PrayerSchedule(
            around: Date(), at: settings.place.coordinates,
            timeZone: .current, configuration: settings.calculation))
        var diagnostics = Diagnostics()
        diagnostics.isActive = true
        diagnostics.mutesSound = true
        diagnostics.clockOffset = (schedule.today.asr - 8 * 60).timeIntervalSinceNow
        let model = AppModel(diagnostics: diagnostics)
        model.refresh()
        return model
    }

    @Test func theCoverComesBackIfMovedAsideAndLetsGoOnceThePrayerIsMarked() async throws {
        let model = try modelNearTheEndOfDhuhr()
        let mac = FakeMac()
        let controller = TakeoverController(model: model, system: mac.system)
        let panel = try #require(controller.panels.first)
        defer { panel.close() }

        #expect(panel.isVisible)
        #expect(mac.options == TakeoverController.lockdown)

        panel.orderOut(nil)
        let askedBefore = mac.timesBroughtForward
        try await Task.sleep(for: .milliseconds(1500))
        #expect(panel.isVisible, "put back by the watch")
        #expect(mac.timesBroughtForward > askedBefore, "still not in front, so asked again")

        model.setPrayed(true, for: try #require(model.warning).window.event)
        try await Task.sleep(for: .milliseconds(100))
        #expect(!panel.isVisible)
        #expect(mac.options.isEmpty, "the Dock and menu bar are given back")

        let askedAfter = mac.timesBroughtForward
        try await Task.sleep(for: .milliseconds(1500))
        #expect(!panel.isVisible)
        #expect(mac.timesBroughtForward == askedAfter, "the watch has stopped")
    }

    @Test func theLockDownTurnsOffSwitchingAppsAndHiding() {
        #expect(TakeoverController.lockdown.isSuperset(
            of: [.hideDock, .hideMenuBar, .disableProcessSwitching, .disableHideApplication]))
    }
}
