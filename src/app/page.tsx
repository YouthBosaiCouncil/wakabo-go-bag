import { isWorkspaceConfigured } from "@/server/availability";
import PublicPage from "./PublicPage";

export default function Page() {
  return <PublicPage configured={isWorkspaceConfigured()} />;
}
