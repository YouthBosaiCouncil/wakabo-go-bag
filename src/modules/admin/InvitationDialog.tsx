import { useEffect, useState } from "react";
import { Check, Copy, RefreshCw } from "lucide-react";
import { formatCode, type Invitation, type SessionSummary } from "@/domain/model";
import { Button, Loading, Modal, Problem } from "@/components/ui";
import { api, messageFor } from "@/lib/api";
import { ActionDialog } from "./Directory";

export default function InvitationDialog({
  session,
  onClose,
  onRotated,
}: {
  session: SessionSummary;
  onClose: () => void;
  onRotated: () => void;
}) {
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [error, setError] = useState("");
  const [copy, setCopy] = useState<number | "failed" | null>(null);
  const [rotate, setRotate] = useState(false);
  const path = "/sessions/" + session.id;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api<Invitation[]>(path + "/codes", { signal })
      .then((codes) => {
        if (!signal.aborted) setInvitations(codes);
      })
      .catch((e) => {
        if (!signal.aborted) setError(messageFor(e));
      });
    return () => controller.abort();
  }, [path]);

  async function copyCode(index: number) {
    try {
      await navigator.clipboard.writeText(formatCode(invitations[index].accessCode));
      setCopy(index);
    } catch {
      setCopy("failed");
    }
  }

  return (
    <Modal
      title="参加コード"
      onClose={onClose}
      wide={session.kind === "lesson"}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => setRotate(true)}
            disabled={!invitations.length}
          >
            <RefreshCw size={17} />
            コードを再発行
          </Button>
          <Button onClick={onClose}>完了</Button>
        </>
      }
    >
      <h3 className="subject">{session.name}</h3>
      <p>
        参加する{session.kind === "lesson" ? "各チーム" : "人"}
        だけに伝えてください。画面共有にご注意ください。
      </p>
      {session.status === "closed" && (
        <p className="muted">現在は受付終了です。受付開始後に参加できます。</p>
      )}
      {error ? (
        <Problem>{error}</Problem>
      ) : invitations.length === 0 ? (
        <Loading>コードを読み込み中…</Loading>
      ) : (
        <ul className="invites">
          {invitations.map(({ teamNumber, accessCode }, index) => (
            <li key={teamNumber ?? 0}>
              {teamNumber && <strong>チーム {teamNumber}</strong>}
              <code>{formatCode(accessCode)}</code>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => copyCode(index)}
                aria-label={
                  teamNumber ? "チーム " + teamNumber + " のコードをコピー" : "コードをコピー"
                }
              >
                {copy === index ? (
                  <>
                    <Check size={15} />
                    コピー済み
                  </>
                ) : (
                  <>
                    <Copy size={15} />
                    コピー
                  </>
                )}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {copy === "failed" && (
        <Problem>コピーできませんでした。コードを選択してコピーしてください。</Problem>
      )}
      {typeof copy === "number" && <output className="sr-only">コードをコピーしました。</output>}
      {rotate && (
        <ActionDialog
          title="参加コードを再発行しますか？"
          label="再発行する"
          danger
          onClose={() => setRotate(false)}
          onDone={onRotated}
          action={() =>
            api(path + "/rotate", { method: "POST", body: { generation: session.generation } })
          }
        >
          <p>
            {session.kind === "lesson" && "全チームの"}
            旧コードは使えなくなります。参加中の人も新しいコードでの再参加が必要です。提出済みの回答と集計結果は残ります。
          </p>
        </ActionDialog>
      )}
    </Modal>
  );
}
