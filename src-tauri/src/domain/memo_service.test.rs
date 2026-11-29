//! 备忘录领域服务单测：占位符解析、关系表重建、redirect 解析、回收站与分页。

use super::{
    batch_toggle_favorite, create, extract_refs, get, list_ids, list_page, list_trashed,
    markdown_plain_text, purge, restore, set_edit_view, soft_delete, update, MemoEditView,
    MemoListQuery,
};
use crate::domain::list_query::SearchMode;
use crate::infra::db;

fn setup() -> (std::path::PathBuf, db::BkDb) {
    let dir = db::test_temp_dir("memo-service");
    let db = db::init(dir.join("paim.db")).expect("init test db");
    (dir, db)
}

fn seed_entities(conn: &rusqlite::Connection) {
    conn.execute_batch(
        "INSERT INTO prompts(id, title, content) VALUES ('pmt_1', '提示词一', '内容一');
         INSERT INTO images(id, file_name, stored_name, relative_path)
           VALUES ('img_1', 'a.png', 'img_1.png', 'images/202611/img_1.png');
         INSERT INTO images(id, file_name, stored_name, relative_path)
           VALUES ('img_2', 'b.png', 'img_2.png', 'images/202611/img_2.png');",
    )
    .expect("seed entities");
}

fn query(search: &str) -> MemoListQuery {
    MemoListQuery {
        offset: 0,
        limit: 50,
        search: search.into(),
        search_mode: SearchMode::Substring,
        sort: "updatedAt".into(),
        desc: true,
    }
}

#[test]
fn plain_text_strips_markdown_but_keeps_link_text() {
    let text = markdown_plain_text(
        "# 标题\n\n- 第一项\n- 第二项\n\n[[paim:image:img_1]]\n\n[[paim:prompt:pmt_1]]",
    );
    assert!(text.contains("标题"));
    assert!(text.contains("第一项"));
    assert!(!text.contains("[[paim:"));
    assert!(!text.contains("!["));
    assert!(!text.contains("]("));
}

#[test]
fn extract_refs_keeps_first_order_and_dedupes() {
    let (images, prompts) = extract_refs(
        "[[paim:image:img_1]] [[paim:image:img_1]] [[paim:prompt:pmt_1]] [[paim:image:img_2]]",
    );
    assert_eq!(images, vec!["img_1", "img_2"]);
    assert_eq!(prompts, vec!["pmt_1"]);

    // 旧 Markdown 形式不再识别
    let (old_images, old_prompts) = extract_refs("![a](paim-img:img_1) [p](paim-prompt:pmt_1)");
    assert!(old_images.is_empty());
    assert!(old_prompts.is_empty());
}

#[test]
fn image_height_parameter_is_ignored_by_ref_extraction() {
    let (images, prompts) =
        extract_refs("[[paim:image:img_1?h=240]] [[paim:prompt:pmt_1]] [[paim:image:img_2?h=720]]");
    assert_eq!(images, vec!["img_1", "img_2"]);
    assert_eq!(prompts, vec!["pmt_1"]);

    let text = markdown_plain_text("正文 [[paim:image:img_1?h=240]] 结束");
    assert!(text.contains("正文"));
    assert!(text.contains("结束"));
    assert!(!text.contains("[[paim:"));
}

#[test]
fn create_and_update_rebuild_relations() {
    let (_dir, db) = setup();
    let conn = db.0.lock().unwrap();
    seed_entities(&conn);

    let created = create(
        &conn,
        "标题",
        "正文\n\n[[paim:image:img_1]]\n\n[[paim:prompt:pmt_1]]",
    )
    .expect("create");
    assert_eq!(created.images.len(), 1);
    assert_eq!(created.prompts.len(), 1);
    assert!(created.memo.plain_text.contains("正文"));

    let updated =
        update(&conn, &created.memo.id, "新标题", "[[paim:prompt:pmt_1]]").expect("update");
    assert_eq!(updated.memo.title, "新标题");
    assert!(updated.images.is_empty());
    assert_eq!(updated.prompts.len(), 1);

    let image_rels: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM memo_image_relations WHERE memo_id = ?1",
            [&created.memo.id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(image_rels, 0);
}

#[test]
fn redirect_prefers_live_id_and_falls_back_to_new_image() {
    let (_dir, db) = setup();
    let conn = db.0.lock().unwrap();
    seed_entities(&conn);
    conn.execute(
        "INSERT INTO entity_redirects(from_kind, from_id, to_kind, to_id)
         VALUES ('image', 'img_1', 'image', 'img_2')",
        [],
    )
    .unwrap();
    conn.execute("UPDATE images SET is_deleted = 1 WHERE id = 'img_1'", [])
        .unwrap();

    let created = create(&conn, "", "[[paim:image:img_1]]").expect("create");
    let detail = get(&conn, &created.memo.id).unwrap().expect("detail");
    assert_eq!(detail.images.len(), 1);
    assert_eq!(detail.images[0].id, "img_2");
    assert!(!detail.images[0].is_deleted);

    // 还原旧图：活 id 优先，回到旧图
    conn.execute("UPDATE images SET is_deleted = 0 WHERE id = 'img_1'", [])
        .unwrap();
    let detail = get(&conn, &created.memo.id).unwrap().expect("detail");
    assert_eq!(detail.images[0].id, "img_1");
}

#[test]
fn trash_lifecycle_cascades_relations() {
    let (_dir, db) = setup();
    let conn = db.0.lock().unwrap();
    seed_entities(&conn);

    let created = create(&conn, "t", "[[paim:prompt:pmt_1]]").expect("create");
    soft_delete(&conn, &created.memo.id).unwrap();
    let trashed = list_trashed(&conn).unwrap();
    assert_eq!(trashed.len(), 1);

    restore(&conn, &created.memo.id).unwrap();
    assert!(list_trashed(&conn).unwrap().is_empty());

    purge(&conn, &created.memo.id).unwrap();
    let rel: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM memo_prompt_relations WHERE memo_id = ?1",
            [&created.memo.id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(rel, 0);
}

#[test]
fn list_page_searches_and_lists_ids() {
    let (_dir, db) = setup();
    let conn = db.0.lock().unwrap();
    seed_entities(&conn);

    create(&conn, "裙装", "红色长裙").unwrap();
    create(&conn, "风景", "山顶日落").unwrap();

    let page = list_page(&conn, &query("长裙")).unwrap();
    assert_eq!(page.total, 1);
    assert_eq!(page.items.len(), 1);
    assert_eq!(list_ids(&conn, &query("长裙")).unwrap().len(), 1);

    let all = list_page(&conn, &query("")).unwrap();
    assert_eq!(all.total, 2);
}

#[test]
fn batch_toggle_favorite_flips_each_row() {
    let (_dir, db) = setup();
    let conn = db.0.lock().unwrap();
    let created = create(&conn, "t", "c").unwrap();
    let n = batch_toggle_favorite(&conn, &[created.memo.id.clone()]).unwrap();
    assert_eq!(n, 1);
    let detail = get(&conn, &created.memo.id).unwrap().unwrap();
    assert!(detail.memo.is_favorite);
}

#[test]
fn edit_view_is_persisted_per_memo() {
    let (_dir, db) = setup();
    let conn = db.0.lock().unwrap();
    let first = create(&conn, "first", "").unwrap();
    let second = create(&conn, "second", "").unwrap();
    assert_eq!(first.memo.edit_view, MemoEditView::Split);

    set_edit_view(&conn, &first.memo.id, MemoEditView::Preview).unwrap();
    set_edit_view(&conn, &second.memo.id, MemoEditView::Edit).unwrap();

    assert_eq!(
        get(&conn, &first.memo.id).unwrap().unwrap().memo.edit_view,
        MemoEditView::Preview
    );
    assert_eq!(
        get(&conn, &second.memo.id).unwrap().unwrap().memo.edit_view,
        MemoEditView::Edit
    );
}

#[test]
fn legacy_memos_without_edit_view_gets_default() {
    let dir = db::test_temp_dir("memo-legacy-edit-view");
    let path = dir.join("paim.db");
    {
        let conn = rusqlite::Connection::open(&path).unwrap();
        conn.execute_batch(
            "CREATE TABLE memos (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL DEFAULT '',
                content_md TEXT NOT NULL DEFAULT '',
                plain_text TEXT NOT NULL DEFAULT '',
                created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
                updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
                is_deleted INTEGER DEFAULT 0,
                deleted_at TEXT,
                is_favorite INTEGER DEFAULT 0
            );
            INSERT INTO memos(id, title) VALUES ('memo_legacy', 'legacy');",
        )
        .unwrap();
    }

    let migrated = db::init(path).unwrap();
    let conn = migrated.0.lock().unwrap();
    let detail = get(&conn, "memo_legacy").unwrap().unwrap();
    assert_eq!(detail.memo.edit_view, MemoEditView::Split);
    set_edit_view(&conn, "memo_legacy", MemoEditView::Preview).unwrap();
    assert_eq!(
        get(&conn, "memo_legacy").unwrap().unwrap().memo.edit_view,
        MemoEditView::Preview
    );
}

#[test]
fn invalid_edit_view_falls_back_to_split() {
    let (_dir, db) = setup();
    let conn = db.0.lock().unwrap();
    let created = create(&conn, "t", "").unwrap();
    conn.execute(
        "UPDATE memos SET edit_view = 'invalid' WHERE id = ?1",
        [&created.memo.id],
    )
    .unwrap();
    assert_eq!(
        get(&conn, &created.memo.id)
            .unwrap()
            .unwrap()
            .memo
            .edit_view,
        MemoEditView::Split
    );
}

#[test]
fn missing_target_is_ignored_in_relations() {
    let (_dir, db) = setup();
    let conn = db.0.lock().unwrap();
    let created = create(&conn, "", "[[paim:image:not_exists]]").unwrap();
    assert!(created.images.is_empty());
    let rel: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM memo_image_relations WHERE memo_id = ?1",
            [&created.memo.id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(rel, 0);
}
