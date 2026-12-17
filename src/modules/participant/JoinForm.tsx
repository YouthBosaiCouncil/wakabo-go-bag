"use client";
import { useRef, useState, type FormEvent } from "react";
import { ArrowRight } from "lucide-react";
import { EntryPanel } from "@/components/AppShell";
import { Button, Problem, Title, useHydrated } from "@/components/ui";
import type { Participation } from "@/domain/model";
import { CODE_LENGTH, formatCode, normalizeCode, validCode } from "@/domain/participation";
import { api, messageFor } from "@/lib/api";

export default function JoinForm({
  onJoin,
  configured,
  focus,
}: {
  focus?: boolean;
  configured: boolean;
  onJoin: (info: Participation) => void;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const code = normalizeCode(value);
  const hydrated = useHydrated();
  const input = useRef<HTMLInputElement>(null);

  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !configured) return;
    if (!validCode(code)) {
      setError("0〜9の数字とA〜Fの英字で、16桁のコードを入力してください。");
      input.current?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const info = await api<Participation>("/join", {
        method: "POST",
        body: { code },
        participant: true,
      });
      onJoin(info);
    } catch (error) {
      setError(messageFor(error));
      setBusy(false);
      input.current?.focus();
    }
  }

  return (
    <EntryPanel>
      <Title focus={focus}>コードで参加</Title>
      <p>先生やスタッフから受け取った16桁のコードを入力してください。</p>
      {!configured && (
        <Problem>
          この環境ではコード参加を利用できません。公開ワークでひとり練習を試せます。
        </Problem>
      )}
      <form onSubmit={join} className="form-stack" noValidate method="post">
        <div className="field">
          <div className="line-between">
            <label htmlFor="access-code">参加コード</label>
            <small id="code-length">
              {code.length} / {CODE_LENGTH} 桁
            </small>
          </div>
          <input
            ref={input}
            id="access-code"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setError("");
            }}
            onBlur={() => {
              if (validCode(code)) setValue(formatCode(code));
            }}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            aria-describedby={error ? "code-length code-error" : "code-length"}
            aria-invalid={!!error}
            disabled={!configured}
            readOnly={busy}
            maxLength={64}
            required
            className="code-field"
            placeholder="ABCD 1234 EF56 7890"
          />
        </div>
        {error && (
          <div id="code-error">
            <Problem>{error}</Problem>
          </div>
        )}
        <Button size="lg" type="submit" disabled={!configured || busy || !hydrated}>
          {busy ? "参加しています…" : "参加する"} <ArrowRight size={20} />
        </Button>
      </form>
    </EntryPanel>
  );
}
