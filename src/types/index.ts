export type NotificationType = { message: string; type: "success" | "error" } | null;
export type Notify = (notification: NotificationType) => void;
