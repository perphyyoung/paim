//! db 模块单元测试：数据集切换防呆的目录扫描逻辑（D4-A/D5-A 约定）。

use super::*;
use std::path::PathBuf;

fn temp_dir(name: &str) -> PathBuf {
    test_temp_dir(name)
}

/// 回归：`relative_path` 相对**数据目录**（形如 `images/202607/x.webp`），拼出的绝对路径里
/// 不能出现重复的 `images` 段 —— 历史 bug：相似度索引误用 `images_dir` 再拼一次，
/// 得到 `images/images/...`，整批索引报「系统找不到指定的路径」。
#[test]
fn data_path_does_not_duplicate_images_segment() {
    let dir = test_temp_dir("data-path");
    let full = data_path(&dir, "images/202607/a.webp");
    assert!(full.starts_with(&dir));
    assert!(full.ends_with("a.webp"));
    let shown = full.to_string_lossy().replace('\\', "/");
    assert_eq!(shown.matches("/images/").count(), 1, "实际：{shown}");
    assert!(!shown.contains("images/images"), "实际：{shown}");

    // 按该拼法能真的读到文件
    std::fs::create_dir_all(dir.join("images").join("202607")).unwrap();
    std::fs::write(dir.join("images").join("202607").join("a.webp"), b"x").unwrap();
    assert!(full.is_file());
}

#[test]
fn legacy_memo_schema_migrates_to_note_schema() {
    let dir = temp_dir("legacy-note-schema");
    let path = dir.join("paim.db");

    {
        let conn = open_connection(path.clone()).expect("init db");
        conn.execute_batch(
            "ALTER TABLE notes RENAME TO memos;
             ALTER TABLE note_image_relations RENAME TO memo_image_relations;
             ALTER TABLE note_prompt_relations RENAME TO memo_prompt_relations;
             ALTER TABLE memo_image_relations RENAME COLUMN note_id TO memo_id;
             ALTER TABLE memo_prompt_relations RENAME COLUMN note_id TO memo_id;
             ALTER TABLE prompts RENAME COLUMN remark TO note;
             ALTER TABLE images RENAME COLUMN remark TO note;
             INSERT INTO prompts(id, title, content) VALUES ('prompt_1', 'p', 'c');
             INSERT INTO images(id, file_name, stored_name, relative_path)
               VALUES ('img_1', 'a.png', 'a.png', 'images/a.png');
             INSERT INTO memos(id, title, content_md, edit_view)
               VALUES ('memo_legacy', 'legacy', '[[paim:image:img_1]]', 'preview');
             INSERT INTO memo_image_relations(memo_id, image_id)
               VALUES ('memo_legacy', 'img_1');",
        )
        .expect("downgrade schema to legacy names");
    }

    let conn = open_connection(path).expect("migrate legacy schema");
    assert!(table_exists(&conn, "notes").unwrap());
    assert!(!table_exists(&conn, "memos").unwrap());
    assert!(column_exists(&conn, "prompts", "remark").unwrap());
    assert!(!column_exists(&conn, "prompts", "note").unwrap());
    assert!(column_exists(&conn, "images", "remark").unwrap());
    assert!(!column_exists(&conn, "images", "note").unwrap());
    assert!(column_exists(&conn, "note_image_relations", "note_id").unwrap());
    assert!(!column_exists(&conn, "note_image_relations", "memo_id").unwrap());

    let (id, edit_view): (String, String) = conn
        .query_row("SELECT id, edit_view FROM notes", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .unwrap();
    assert_eq!(id, "note_legacy");
    assert_eq!(edit_view, "preview");

    let relation_note_id: String = conn
        .query_row("SELECT note_id FROM note_image_relations", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(relation_note_id, "note_legacy");
    let violations = conn
        .prepare("PRAGMA foreign_key_check")
        .unwrap()
        .query_map([], |_| Ok(()))
        .unwrap()
        .count();
    assert_eq!(violations, 0);
}

#[test]
fn base_exists_is_never_pending() {
    let root = temp_dir("exists");
    let base = root.join("paim-data");
    std::fs::create_dir_all(&base).unwrap();
    std::fs::create_dir_all(root.join("paim-data.工作")).unwrap();
    assert!(pending_switch_datasets_at(&base).is_empty());
}

/// 复现 pm 备份导入的让位场景：应用运行中持有 paim.db 连接，
/// 换成内存连接释放文件锁后，数据目录应可整体改名（否则导入报 os error 5）。
#[test]
fn connection_swap_releases_db_for_dir_rename() {
    let dir = test_temp_dir("rename-after-swap");
    let bk = crate::infra::db::init(dir.join("paim.db")).expect("init db");
    let mut guard = bk.0.lock().unwrap();

    // 与 pm_backup_service::import 一致：换成内存连接，旧连接随之关闭
    *guard = rusqlite::Connection::open_in_memory().unwrap();

    let backup = dir.parent().unwrap().join(format!(
        "{}__moved",
        dir.file_name().unwrap().to_str().unwrap()
    ));
    std::fs::rename(&dir, &backup).expect("换内存连接后应可整体改名数据目录");
    std::fs::rename(&backup, &dir).expect("改回原名");
}

/// 有界策略（默认）：连接被长期占用时**到点报错退出**，而不是把命令永久挂住；
/// 错误文案要点名持锁者，便于线上直接定位（卡死 → 可读的失败 + 证据）。
#[test]
fn bounded_lock_times_out_and_names_holder() {
    let dir = test_temp_dir("bounded-lock-timeout");
    let bk = init(dir.join("paim.db")).expect("init db");
    let handle = Arc::clone(&bk.0);

    let holder = std::thread::spawn(move || {
        let _guard = handle.lock_unbounded().expect("白名单取锁");
        std::thread::sleep(Duration::from_millis(400));
    });
    std::thread::sleep(Duration::from_millis(50)); // 让占用者先拿到锁

    // 用极短超时（而非真等 10s）验证：有界到点即返回 Err
    let msg = match bk.0.lock_wait(
        Location::caller(),
        WaitPolicy::Bounded,
        Duration::from_millis(50),
    ) {
        Ok(_) => panic!("有界等待应在超时后报错"),
        Err(e) => e.to_string(),
    };
    assert!(msg.contains("等待连接锁超过"), "实际：{msg}");
    assert!(msg.contains("当前持有"), "应点名持锁者，实际：{msg}");

    holder.join().unwrap();
}

/// 无界策略（白名单，备份导入/导出）：占用者短暂持锁后释放，等待方最终取到锁，不报错。
#[test]
fn unbounded_lock_waits_until_released() {
    let dir = test_temp_dir("unbounded-lock-wait");
    let bk = init(dir.join("paim.db")).expect("init db");
    let handle = Arc::clone(&bk.0);

    let holder = std::thread::spawn(move || {
        let _guard = handle.lock_unbounded().expect("白名单取锁");
        std::thread::sleep(Duration::from_millis(200));
    });
    std::thread::sleep(Duration::from_millis(50));

    let acquired = bk.0.lock_wait(
        Location::caller(),
        WaitPolicy::Unbounded,
        Duration::from_millis(50),
    );
    assert!(acquired.is_ok(), "无界等待不应超时：{:?}", acquired.err());

    holder.join().unwrap();
}

#[test]
fn missing_base_with_datasets_is_pending() {
    let root = temp_dir("pending");
    let base = root.join("paim-data");
    std::fs::create_dir_all(root.join("paim-data.测试")).unwrap();
    std::fs::create_dir_all(root.join("paim-data.工作")).unwrap();
    // 结果按 UTF-8 字节序稳定排序
    assert_eq!(
        pending_switch_datasets_at(&base),
        vec!["paim-data.工作", "paim-data.测试"]
    );
}

#[test]
fn missing_base_without_datasets_is_first_launch() {
    let root = temp_dir("first-launch");
    let base = root.join("paim-data");
    assert!(pending_switch_datasets_at(&base).is_empty());
}

#[test]
fn non_directory_entries_are_ignored() {
    let root = temp_dir("noise");
    let base = root.join("paim-data");
    std::fs::write(root.join("paim-data.txt"), b"x").unwrap();
    std::fs::create_dir_all(root.join("other")).unwrap();
    std::fs::create_dir_all(root.join("paim-dataX")).unwrap();
    assert!(pending_switch_datasets_at(&base).is_empty());
}
