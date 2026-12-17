export function csvCell(value: string | number): string {
  let text = String(value);
  // Some spreadsheet locales interpret full-width formula characters too.
  // Normalize only for detection, preserving the original Japanese text.
  if (
    /^[\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]*[=+@-]/u.test(text.normalize("NFKC")) ||
    /^[\t\r\n]/.test(text)
  )
    text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function makeCsv(rows: (string | number)[][]): string {
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

export function csvFilename(name: string) {
  const safe = name
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]/gu, "_")
    .replace(/^[. ]+/, "");
  return (Array.from(safe).slice(0, 50).join("") || "ワーク") + "_集計結果.csv";
}
