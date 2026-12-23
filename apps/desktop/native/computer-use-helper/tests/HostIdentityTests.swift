// Pure checks of HostIdentity.swift, compiled and run by
// apps/desktop/src/cua/ComputerUseHelperHost.test.ts on macOS.

import Foundation

@main
struct HostIdentityTests {
  static func main() {
    var failures = 0
    func check(_ name: String, _ ok: Bool) {
      print((ok ? "ok   " : "FAIL ") + name)
      if !ok { failures += 1 }
    }
    func owns(_ pid: Int, _ bundle: String?) -> Bool {
      HostIdentity.ownsWindow(ownerPid: pid, ownerBundleId: bundle, ntpoPids: [500, 501])
    }

    check("a window of the app that launched the helper is ntpo's", owns(500, "com.github.Electron"))
    check("a window of a helper process is ntpo's", owns(501, nil))
    for id in [
      "org.ntroppo.ntpo", "org.ntroppo.ntpo.dev",
      "org.ntroppo.ntpo.computer-use", "org.ntroppo.ntpo.dev.computer-use",
    ] {
      check("a window of \(id) is ntpo's on every channel, whatever its pid", owns(9, id))
    }
    check("another app's window is not ntpo's", !owns(9, "com.apple.calculator"))
    check("a look-alike id is not ntpo's", !owns(9, "org.ntroppo.ntpoper"))
    check("a window with no known owner app and another pid is not ntpo's", !owns(9, nil))

    exit(failures == 0 ? 0 : 1)
  }
}
