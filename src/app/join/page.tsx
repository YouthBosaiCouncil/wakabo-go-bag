import { isWorkspaceConfigured } from "@/server/availability";
import PublicPage from "../PublicPage";

export const metadata = { title: "コードで参加 | 防災もちだしバッグ" };

export default function JoinPage() {
  return <PublicPage codeEntry configured={isWorkspaceConfigured()} />;
}
