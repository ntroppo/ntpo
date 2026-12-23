// What the helper treats as ntpo itself, so a live picture never shows it (#1321): its windows
// show other sessions and the agent's own cursor, and capturing them would leak those and loop
// back on itself. Pure, so tests/HostIdentityTests.swift can check it.

import Foundation

enum HostIdentity {
  /// Set by the launcher for the service it starts: the pid of the app that launched it. The
  /// service runs only under its own launcher (launcherIsSelf), and the launcher always sets
  /// this itself, so no one else can.
  static let hostPidVariable = "NTPO_COMPUTER_USE_HOST_PID"

  /// NTPO's bundle ids on every channel: org.ntroppo.ntpo and everything under it (dev,
  /// and each channel's .computer-use helper). A dev helper must not picture a stable NTPO either.
  static func isNtpoBundleId(_ bundleId: String) -> Bool {
    bundleId == "org.ntroppo.ntpo" || bundleId.hasPrefix("org.ntroppo.ntpo.")
  }

  /// Whether a window's owner is ntpo itself: the app that launched the helper, the helper's own
  /// processes, or any app with a ntpo bundle id.
  static func ownsWindow(ownerPid: Int, ownerBundleId: String?, ntpoPids: Set<Int>) -> Bool {
    ntpoPids.contains(ownerPid) || ownerBundleId.map(isNtpoBundleId) == true
  }
}
