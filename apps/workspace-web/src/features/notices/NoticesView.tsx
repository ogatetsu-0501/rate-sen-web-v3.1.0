import {
  isNoticePublicationDate,
  isOptionalNoticeLink,
  MAX_NOTICE_LINK_LENGTH,
  MAX_NOTICE_TITLE_LENGTH,
} from "@shared/notice-publication-fields.mjs";
import { formErrorMessage } from "@shared/formErrorMessage";
import { WorkspaceFormError } from "@workspace/components/WorkspaceFormError";
import { formatDateWithSlashes } from "@shared/date";
import { sortNotices } from "@shared/notices";
import { useMemo, useRef, useState } from "react";
import type { NoticeDraftInput, NoticesViewProps } from "./types";

const EMPTY_DRAFT: NoticeDraftInput = {
  "notice-id": "",
  "published-on": "",
  title: "",
  url: "",
};

/** TOPとお知らせ一覧へ公開する記事を端末内で追加・編集します。 */
export function NoticesView({ notices, isBusy, onSave, onDelete, integrated = false }: NoticesViewProps) {
  const [draft, setDraft] = useState<NoticeDraftInput>(EMPTY_DRAFT);
  const [formError, setFormError] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  const dateInput = useRef<HTMLInputElement>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  const titleInput = useRef<HTMLTextAreaElement>(null);
  // 操作中に入力や選択が変わったら、その前に送った応答でフォームを戻しません。
  const editVersion = useRef(0);
  const sortedNotices = useMemo(() => sortNotices(notices), [notices]);

  function selectNotice(noticeId: string) {
    const notice = notices.find((candidate) => candidate["notice-id"] === noticeId);
    if (!notice || noticeId === draft["notice-id"]) {
      return;
    }
    editVersion.current += 1;
    setFormError("");
    setDraft({
      "notice-id": notice["notice-id"],
      "published-on": notice["published-on"],
      title: notice.title,
      url: notice.url,
    });
  }

  function createNewNotice() {
    editVersion.current += 1;
    setFormError("");
    setDraft(EMPTY_DRAFT);
  }

  function editDraftField(key: "published-on" | "url" | "title", value: string) {
    editVersion.current += 1;
    setDraft(current => ({ ...current, [key]: value }));
  }

  // 保存・公開で同じ入力検証と新規IDを使用します。
  async function saveNotice(shouldPublish = false) {
    const publishedOn = draft["published-on"].trim();
    const title = draft.title.trim();
    const url = draft.url.trim();
    if (!publishedOn || !title) {
      (publishedOn ? titleInput : dateInput).current?.focus();
      setFormError("掲載日とお知らせ本文を入力してください。");
      return;
    }
    if (!isOptionalNoticeLink(url)) {
      linkInput.current?.focus();
      setFormError("リンクは http:// または https:// で始まるURLを入力してください。");
      return;
    }
    // 公開できない内容も、下書きとして保存し後から直すことはできます。
    if (integrated && shouldPublish) {
      if (!isNoticePublicationDate(publishedOn)) {
        dateInput.current?.focus();
        setFormError("実在する掲載日を入力してください。");
        return;
      }
      if (title.length > MAX_NOTICE_TITLE_LENGTH || url.length > MAX_NOTICE_LINK_LENGTH) {
        (url.length > MAX_NOTICE_LINK_LENGTH ? linkInput : titleInput).current?.focus();
        setFormError(`公開する本文は${MAX_NOTICE_TITLE_LENGTH.toLocaleString("ja-JP")}文字以内、リンクは${MAX_NOTICE_LINK_LENGTH.toLocaleString("ja-JP")}文字以内にしてください。`);
        return;
      }
    }
    setFormError("");
    // 新規下書きのIDを先に保持し、通信応答を失っても別のレコードを作りません。
    const input = { ...draft, "published-on": publishedOn, title, url };
    if (integrated && !input["notice-id"]) {
      input["notice-id"] = `notice-${crypto.randomUUID()}`;
      setDraft(input);
    }
    const version = ++editVersion.current;
    try {
      const result = onSave(input, shouldPublish);
      if (integrated) {
        await result;
        if (version !== editVersion.current) return;
        // 一時保存後も同じ記事を表示し、続けて公開できるようにします。
        setDraft(input);
        setIsEditing(true);
      } else {
        setDraft(EMPTY_DRAFT);
      }
    } catch (caught) {
      if (version !== editVersion.current) return;
      setFormError(formErrorMessage(caught, "お知らせを保存できませんでした。"));
    }
  }

  async function deleteSelectedNotice() {
    if (!draft["notice-id"]) {
      return;
    }
    if (!window.confirm("このお知らせを削除しますか？")) {
      return;
    }
    const version = ++editVersion.current;
    try {
      const result = onDelete(draft["notice-id"]);
      if (integrated) await result;
      if (version !== editVersion.current) return;
      setDraft(EMPTY_DRAFT);
    } catch (caught) {
      if (version !== editVersion.current) return;
      setFormError(formErrorMessage(caught, "お知らせを削除できませんでした。"));
    }
  }

  let saveLabel = "お知らせを追加";
  if (integrated) saveLabel = "一時保存";
  else if (draft["notice-id"]) saveLabel = "変更を保存";

  return (
    <section className="workspace-section" aria-labelledby="notices-title">
      <header className="section-heading">
        <div>
          <p className="section-kicker">NEWS MANAGEMENT</p>
          <h2 id="notices-title">お知らせ</h2>
        </div>
        <span className="status-chip">{notices.length}件</span>
      </header>

      {integrated && (
        <div className="workspace-submenu">
          <button type="button" className="secondary-action" aria-pressed={!isEditing}
            onClick={() => { createNewNotice(); setIsEditing(false); }}>新規作成</button>
          <button type="button" className="secondary-action" aria-pressed={isEditing}
            onClick={() => { if (!isEditing) { createNewNotice(); setIsEditing(true); } }}>修正</button>
        </div>
      )}
      <div className={integrated ? "integrated-tournament-fields" : "split-layout"}>
        {(!integrated || isEditing) && <div className="list-panel">
          <button className="secondary-action notice-new-button" type="button" onClick={() => { createNewNotice(); setIsEditing(false); }}>
            ＋ 新しいお知らせ
          </button>
          {!sortedNotices.length && <p className="empty-message">お知らせはまだありません。</p>}
          {sortedNotices.map((notice) => (
            <button
              className={draft["notice-id"] === notice["notice-id"] ? "record-button record-button--selected" : "record-button"}
              type="button"
              key={notice["notice-id"]}
              onClick={() => selectNotice(notice["notice-id"])}
            >
              <span>{formatDateWithSlashes(notice["published-on"])}</span>
              <strong className="notice-record-title">{notice.title}</strong>
              <small>{notice.url || "リンクなし"}</small>
            </button>
          ))}
        </div>}

        {(!integrated || !isEditing || !!draft["notice-id"]) && <div className="editor-card">
          <h3>{draft["notice-id"] ? "お知らせを編集" : "お知らせを追加"}</h3>
          <div className="form-grid">
            <label>
              掲載日
              <input
                ref={dateInput}
                type="date"
                value={draft["published-on"]}
                onChange={(event) => editDraftField("published-on", event.target.value)}
              />
            </label>
            <label>
              リンク（任意）
              <input
                ref={linkInput}
                type="url"
                placeholder="https://..."
                value={draft.url}
                onChange={(event) => editDraftField("url", event.target.value)}
              />
            </label>
          </div>
          <label className="notice-title-field">
            お知らせ本文
            <textarea
              ref={titleInput}
              rows={5}
              value={draft.title}
              onChange={(event) => editDraftField("title", event.target.value)}
            />
          </label>
          <p className="field-note">改行もそのまま公開サイトへ反映されます。リンクを設定した場合は本文全体がリンクになります。</p>
          {<WorkspaceFormError message={formError} />}
          <div className="notice-editor-actions">
            <button className={integrated ? "secondary-action" : "primary-action"} type="button" disabled={isBusy} onClick={() => void saveNotice()}>
              {saveLabel}
            </button>
            {integrated && <button className="primary-action" type="button" disabled={isBusy} onClick={() => void saveNotice(true)}>公開</button>}
            {!!draft["notice-id"] && (
              <button className="danger-button" type="button" disabled={isBusy} onClick={() => void deleteSelectedNotice()}>削除</button>
            )}
          </div>
          {!integrated && <p className="field-note">端末内へ保存した後、「公開」からHostingへ反映してください。</p>}
        </div>}
      </div>
    </section>
  );
}
