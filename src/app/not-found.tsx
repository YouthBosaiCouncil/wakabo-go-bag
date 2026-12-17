import Link from "next/link";
import { ArrowRight } from "lucide-react";
import AppShell, { EntryPanel } from "@/components/AppShell";
import { Title } from "@/components/ui";

export const metadata = { title: "ページが見つかりません | 防災もちだしバッグ" };

export default function NotFound() {
  return (
    <AppShell>
      <EntryPanel>
        <Title>ページがありません</Title>
        <p>
          URLをご確認ください。参加コードを持っている人は、コード入力画面からワークに参加できます。
        </p>
        <Link className="btn btn-primary btn-lg recovery" href="/join" prefetch={false}>
          コードで参加 <ArrowRight size={20} />
        </Link>
      </EntryPanel>
    </AppShell>
  );
}
