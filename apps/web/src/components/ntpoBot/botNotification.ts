export function canNotify() {
  return typeof Notification !== "undefined" && Notification.permission === "granted";
}

export function createBotNotification(title: string, options: NotificationOptions) {
  try {
    return canNotify() ? new Notification(title, options) : null;
  } catch {
    // Permission or platform support can change between checking and showing an alert.
    return null;
  }
}
