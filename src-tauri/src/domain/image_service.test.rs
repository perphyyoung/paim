//! 图像领域服务单元测试：搜索 WHERE 子句拼接（filter_sql）、导入、替换图像、详情更新。

use super::{
    compress_png_to_webp, filter_sql, filter_sql_with_mode, first_prompts_for_trashed, import_with,
    list_ids, list_page, list_related_prompts, parse_webp_chunks,
    relate_images_to_prompt_with_safe, replace_image_with, sanitize_file_stem, special_tags_counts,
    thumbs_for, update_detail, write_webp_workflow, ImageReplaceOutcome, PaginatedImages,
};
use crate::domain::list_query::{ListQuery, SearchMode};
use crate::domain::similarity_service;
use crate::infra::db;
use image::GenericImageView; // DynamicImage::dimensions()

/// 生成一张指定颜色的 2×2 png 源图（不同颜色 ⇒ 不同 MD5）。
fn make_png(path: &std::path::Path, r: u8, g: u8, b: u8) {
    let img = image::ImageBuffer::from_fn(2, 2, |_, _| image::Rgb([r, g, b]));
    image::DynamicImage::ImageRgb8(img).save(path).unwrap();
}

/// 生成一张指定尺寸的 WebP（RGBA 渐变）：导入/缩略图路径的测试夹具。
fn make_webp(path: &std::path::Path, w: u32, h: u32) {
    let rgba = image::RgbaImage::from_fn(w, h, |x, y| {
        image::Rgba([
            (x * 255 / w.max(1)) as u8,
            (y * 255 / h.max(1)) as u8,
            128,
            255,
        ])
    });
    let encoder = webp::Encoder::from_rgba(&rgba, w, h);
    let mut config = webp::WebPConfig::new().unwrap();
    config.quality = 90.0;
    config.lossless = 0;
    config.method = 4;
    std::fs::write(path, &*encoder.encode_advanced(&config).unwrap()).unwrap();
}

/// 建临时库（含完整 DDL），返回目录与连接句柄。
fn setup_image_db() -> (std::path::PathBuf, db::BkDb) {
    let dir = crate::infra::db::test_temp_dir("image-service");
    let db = db::init(dir.join("paim.db")).expect("init test db");
    (dir, db)
}

#[test]
fn search_escapes_wildcards_and_adds_escape_clause() {
    let (clause, params) = filter_sql(Some("50%"), None);
    assert!(
        clause.contains("ESCAPE '\\'"),
        "搜索 SQL 必须带 ESCAPE 子句，实际：{clause}"
    );
    assert_eq!(params.len(), 3, "三处 LIKE 各一个参数");
    assert_eq!(params[0], "%50\\%%", "百分号必须被转义");
}

#[test]
fn search_underscore_is_literal() {
    let (_, params) = filter_sql(Some("a_b"), None);
    assert_eq!(params[0], "%a\\_b%");
}

#[test]
fn search_with_backslash_is_escaped() {
    let (_, params) = filter_sql(Some("a\\b"), None);
    assert_eq!(params[0], "%a\\\\b%");
}

#[test]
fn empty_search_yields_no_clause() {
    let (clause, params) = filter_sql(Some("   "), None);
    assert!(clause.is_empty());
    assert!(params.is_empty());
}

#[test]
fn tag_filter_is_separate_from_search() {
    let (clause, params) = filter_sql(None, Some("收藏"));
    assert!(!clause.contains("LIKE"), "纯标签筛选不应出现 LIKE");
    assert_eq!(params, vec!["收藏".to_string()]);
}

#[test]
fn regex_mode_uses_regexp_conditions() {
    let (clause, params) = filter_sql_with_mode(Some(r"\bsole\b"), None, SearchMode::Regex);
    assert!(clause.contains("file_name REGEXP ?"), "实际：{clause}");
    assert!(!clause.contains("LIKE"), "正则模式不应出现 LIKE");
    assert_eq!(
        params,
        vec![r"\bsole\b".to_string(); 3],
        "文件名 / 备注 / 标签各绑定一次同一模式"
    );
}

/// png 后缀伪装成图像的坏内容（如 AVIF 数据）必须被拒绝，不得落库——
/// 否则 thumbnail_path 为 NULL 会让提示词页卡片背景整批失效。
#[test]
fn import_with_rejects_undecodable_content() {
    let (dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    let src = dir.join("fake.png");
    std::fs::write(&src, b"not an image at all").unwrap();

    let err = import_with(
        &conn,
        &dir.join("images"),
        &dir.join("thumbnails"),
        src.to_str().unwrap(),
    )
    .unwrap_err();
    assert!(err.to_string().contains("无法解析图像文件"), "实际：{err}");

    let cnt: i64 = conn
        .query_row("SELECT COUNT(*) FROM images", [], |r| r.get(0))
        .unwrap();
    assert_eq!(cnt, 0, "坏文件不应落库");
}

#[test]
fn update_detail_writes_file_name() {
    let (_dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    conn.execute(
        "INSERT INTO images(id, file_name, stored_name, relative_path)
         VALUES ('i1', 'a.png', 's.png', 'x')",
        [],
    )
    .unwrap();

    // 文件名随传入更新；非空校验已上移前端，后端只负责写
    let upd = update_detail(&conn, "i1", Some("b.png"), None, None, None)
        .unwrap()
        .expect("row must exist");
    assert_eq!(upd.file_name, "b.png");
}

#[test]
fn replace_image_copies_relations_and_meta() {
    let (dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    let src_a = dir.join("src-a.png");
    let src_b = dir.join("src-b.png");
    make_png(&src_a, 10, 20, 30);
    make_png(&src_b, 200, 100, 50);
    let images_dir = dir.join("images");
    let thumbs_dir = dir.join("thumbnails");

    // 旧图走真实入库管线（保证 md5、磁盘文件存在）
    let (old, _) = import_with(&conn, &images_dir, &thumbs_dir, src_a.to_str().unwrap()).unwrap();
    // 预置旧图元数据、关联提示词与标签
    conn.execute(
        "UPDATE images SET remark = '备注', is_favorite = 1, is_safe = 0 WHERE id = ?1",
        rusqlite::params![old.id],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO prompts(id, title, content) VALUES ('p1', 't', 'c')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO prompt_image_relations(prompt_id, image_id) VALUES ('p1', ?1)",
        rusqlite::params![old.id],
    )
    .unwrap();
    conn.execute("INSERT INTO image_tags(name) VALUES ('tag1')", [])
        .unwrap();
    conn.execute(
        "INSERT INTO image_tag_relations(image_id, tag_id)
         SELECT ?1, id FROM image_tags WHERE name = 'tag1'",
        rusqlite::params![old.id],
    )
    .unwrap();

    let outcome = replace_image_with(
        &conn,
        &images_dir,
        &thumbs_dir,
        &old.id,
        src_b.to_str().unwrap(),
    )
    .unwrap();
    let ImageReplaceOutcome::Replaced {
        image: new_img,
        related_prompt_ids,
    } = outcome
    else {
        panic!("应为 Replaced");
    };
    assert_ne!(new_img.id, old.id);
    assert_eq!(related_prompt_ids, vec!["p1".to_string()]);

    // 旧图进回收站
    let deleted: bool = conn
        .query_row(
            "SELECT is_deleted FROM images WHERE id = ?1",
            rusqlite::params![old.id],
            |r| r.get(0),
        )
        .unwrap();
    assert!(deleted);

    // 提示词/标签关联迁移到新图
    let rel_prompt: String = conn
        .query_row(
            "SELECT prompt_id FROM prompt_image_relations WHERE image_id = ?1",
            rusqlite::params![new_img.id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(rel_prompt, "p1");
    let tag_cnt: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM image_tag_relations WHERE image_id = ?1",
            rusqlite::params![new_img.id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(tag_cnt, 1);

    // 旧图保留原关联与标签（回收站恢复后原信息完整）
    let old_rel: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM prompt_image_relations WHERE image_id = ?1",
            rusqlite::params![old.id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(old_rel, 1, "旧图应保留原提示词关联");
    let old_tag: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM image_tag_relations WHERE image_id = ?1",
            rusqlite::params![old.id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(old_tag, 1, "旧图应保留原标签关联");

    // 元数据（备注/收藏/安全）复制到新图
    let (remark, fav, safe): (String, bool, bool) = conn
        .query_row(
            "SELECT remark, is_favorite, is_safe FROM images WHERE id = ?1",
            rusqlite::params![new_img.id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .unwrap();
    assert_eq!(remark, "备注");
    assert!(fav);
    assert!(!safe);
}

#[test]
fn sanitize_file_stem_replaces_illegal_chars() {
    assert_eq!(sanitize_file_stem("my:image?"), "my_image_");
    assert_eq!(sanitize_file_stem("  ...  "), "image");
}

#[test]
fn compress_uses_display_name_for_webp_file() {
    let (dir, _db) = setup_image_db();
    let src = dir.join("src.png");
    make_png(&src, 1, 2, 3);
    let out = compress_png_to_webp(&src, "e2e-upload.png").unwrap();
    assert_eq!(out.file_name().unwrap(), "paim-e2e-upload.webp");
    let _ = std::fs::remove_file(&out);
}

fn vec_blob(v: &[f32]) -> Vec<u8> {
    v.iter().flat_map(|x| x.to_le_bytes()).collect()
}

#[test]
fn picker_similarity_sorts_by_cosine_and_reports_availability() {
    let (dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    conn.execute(
        "INSERT INTO prompts(id, title, content, vec) VALUES ('p1', 't', 'c', ?1)",
        rusqlite::params![vec_blob(&[1.0, 0.0])],
    )
    .unwrap();
    // 首图：关联 p1（会被排除），vec 与提示词同向
    conn.execute(
        "INSERT INTO images(id, file_name, stored_name, relative_path, vec)
         VALUES ('first', 'first.png', 'first', 'images/202601/first.png', ?1)",
        rusqlite::params![vec_blob(&[1.0f32, 0.0f32])],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO prompt_image_relations(prompt_id, image_id, sort_order)
         VALUES ('p1', 'first', 0)",
        [],
    )
    .unwrap();
    // 候选 near/far：不关联 p1，才不会被排除；两者点积都需 ≥0.5 才进结果
    for (id, v) in [("near", [0.9f32, 0.1f32]), ("far", [0.6f32, 0.8f32])] {
        conn.execute(
            "INSERT INTO images(id, file_name, stored_name, relative_path, vec)
             VALUES (?1, ?2, ?1, ?3, ?4)",
            rusqlite::params![
                id,
                format!("{id}.png"),
                format!("images/202601/{id}.png"),
                vec_blob(&v)
            ],
        )
        .unwrap();
    }

    let availability = super::picker_sort_availability(&conn, "p1").unwrap();
    assert!(availability.prompt);
    assert!(availability.first_image);

    let rows = super::list_picker_images_by_similarity(&conn, "p1", super::PickerSortMode::Prompt)
        .unwrap();
    assert_eq!(rows.excluded, 1);
    assert_eq!(rows.vec_unavailable, 0);
    assert_eq!(rows.items.len(), 2);
    assert_eq!(rows.items[0].image.id, "near");
    assert!(rows.items[0].similarity > rows.items[1].similarity);

    let _ = dir;
}

#[test]
fn replace_image_rejects_same_content() {
    let (dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    let src_a = dir.join("src-a.png");
    make_png(&src_a, 10, 20, 30);
    let images_dir = dir.join("images");
    let thumbs_dir = dir.join("thumbnails");

    let (old, _) = import_with(&conn, &images_dir, &thumbs_dir, src_a.to_str().unwrap()).unwrap();
    // 同内容文件（md5 相同）→ SameImage，不做任何替换
    let outcome = replace_image_with(
        &conn,
        &images_dir,
        &thumbs_dir,
        &old.id,
        src_a.to_str().unwrap(),
    )
    .unwrap();
    assert!(matches!(outcome, ImageReplaceOutcome::SameImage));
    let deleted: bool = conn
        .query_row(
            "SELECT is_deleted FROM images WHERE id = ?1",
            rusqlite::params![old.id],
            |r| r.get(0),
        )
        .unwrap();
    assert!(!deleted);
}

#[test]
fn replace_image_rejects_missing_old() {
    let (dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    let src = dir.join("src.png");
    make_png(&src, 1, 2, 3);

    let err = replace_image_with(
        &conn,
        &dir.join("images"),
        &dir.join("thumbnails"),
        "missing",
        src.to_str().unwrap(),
    )
    .unwrap_err();
    assert!(err.to_string().contains("不存在"), "实际：{err}");
}

#[test]
fn relate_image_to_prompt_refreshes_both_updated_at() {
    let (dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    let src = dir.join("src.png");
    make_png(&src, 5, 5, 5);
    let (img, _) = import_with(
        &conn,
        &dir.join("images"),
        &dir.join("thumbnails"),
        src.to_str().unwrap(),
    )
    .unwrap();
    conn.execute(
        "INSERT INTO prompts(id, title, content) VALUES ('p1', 't', 'c')",
        [],
    )
    .unwrap();
    conn.execute(
        "UPDATE prompts SET updated_at = '2000-01-01T00:00:00.000Z' WHERE id = 'p1'",
        [],
    )
    .unwrap();
    conn.execute(
        "UPDATE images SET updated_at = '2000-01-01T00:00:00.000Z' WHERE id = ?1",
        rusqlite::params![img.id],
    )
    .unwrap();

    let n = super::relate_image_to_prompt(&conn, "p1", &img.id).unwrap();
    assert_eq!(n, 1);
    let prompt_at: String = conn
        .query_row("SELECT updated_at FROM prompts WHERE id = 'p1'", [], |r| {
            r.get(0)
        })
        .unwrap();
    let image_at: String = conn
        .query_row(
            "SELECT updated_at FROM images WHERE id = ?1",
            rusqlite::params![img.id],
            |r| r.get(0),
        )
        .unwrap();
    assert_ne!(
        prompt_at, "2000-01-01T00:00:00.000Z",
        "关联应刷新提示词 updated_at"
    );
    assert_ne!(
        image_at, "2000-01-01T00:00:00.000Z",
        "关联应刷新图像 updated_at"
    );

    // 幂等重复关联：不新增也不刷新
    conn.execute(
        "UPDATE prompts SET updated_at = '2000-01-01T00:00:00.000Z' WHERE id = 'p1'",
        [],
    )
    .unwrap();
    let n2 = super::relate_image_to_prompt(&conn, "p1", &img.id).unwrap();
    assert_eq!(n2, 0);
    let prompt_at2: String = conn
        .query_row("SELECT updated_at FROM prompts WHERE id = 'p1'", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(prompt_at2, "2000-01-01T00:00:00.000Z", "重复关联不应刷新");
}

#[test]
fn relate_images_with_safe_syncs_only_new_relations() {
    let (dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    let src = dir.join("src.png");
    make_png(&src, 11, 11, 11);
    let (img, _) = import_with(
        &conn,
        &dir.join("images"),
        &dir.join("thumbnails"),
        src.to_str().unwrap(),
    )
    .unwrap();
    conn.execute(
        "INSERT INTO prompts(id, title, content, is_safe) VALUES ('p1', 't', 'c', 0)",
        [],
    )
    .unwrap();
    conn.execute(
        "UPDATE images SET is_safe = 1 WHERE id = ?1",
        rusqlite::params![img.id],
    )
    .unwrap();

    let first = relate_images_to_prompt_with_safe(&conn, "p1", &[img.id.clone()]).unwrap();
    assert_eq!(first, 1);
    let safe: i64 = conn
        .query_row("SELECT is_safe FROM images WHERE id = ?1", [&img.id], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(safe, 0, "新关联的图像应继承提示词安全评级");

    // 已关联的图像再次导入不覆盖用户后续单独调整过的安全评级
    conn.execute(
        "UPDATE images SET is_safe = 1 WHERE id = ?1",
        rusqlite::params![img.id],
    )
    .unwrap();
    let again = relate_images_to_prompt_with_safe(&conn, "p1", &[img.id.clone()]).unwrap();
    assert_eq!(again, 0);
    let safe_after: i64 = conn
        .query_row("SELECT is_safe FROM images WHERE id = ?1", [&img.id], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(safe_after, 1, "重复关联不应改写已有图像");

    assert!(
        relate_images_to_prompt_with_safe(&conn, "missing", &[img.id]).is_err(),
        "提示词不存在应报错"
    );
}

#[test]
fn relate_images_with_safe_appends_after_existing_sort_order() {
    let (dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    let existing_src = dir.join("existing.png");
    let new_src = dir.join("new.png");
    make_png(&existing_src, 21, 21, 21);
    make_png(&new_src, 22, 22, 22);
    let (existing, _) = import_with(
        &conn,
        &dir.join("images"),
        &dir.join("thumbnails"),
        existing_src.to_str().unwrap(),
    )
    .unwrap();
    let (new_image, _) = import_with(
        &conn,
        &dir.join("images"),
        &dir.join("thumbnails"),
        new_src.to_str().unwrap(),
    )
    .unwrap();
    conn.execute(
        "INSERT INTO prompts(id, title, content, is_safe) VALUES ('p2', 't', 'c', 1)",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO prompt_image_relations(prompt_id, image_id, sort_order)
         VALUES ('p2', ?1, 7)",
        [&existing.id],
    )
    .unwrap();

    assert_eq!(
        relate_images_to_prompt_with_safe(&conn, "p2", &[new_image.id.clone()]).unwrap(),
        1
    );
    let order: i64 = conn
        .query_row(
            "SELECT sort_order FROM prompt_image_relations WHERE prompt_id = 'p2' AND image_id = ?1",
            [&new_image.id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(order, 8, "新关联应追加到最大 sort_order 之后");
}

#[test]
fn purge_image_refreshes_related_prompt_updated_at() {
    let (dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    let src = dir.join("src.png");
    make_png(&src, 9, 9, 9);
    let (img, _) = import_with(
        &conn,
        &dir.join("images"),
        &dir.join("thumbnails"),
        src.to_str().unwrap(),
    )
    .unwrap();
    conn.execute(
        "INSERT INTO prompts(id, title, content) VALUES ('p1', 't', 'c')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO prompt_image_relations(prompt_id, image_id) VALUES ('p1', ?1)",
        rusqlite::params![img.id],
    )
    .unwrap();
    conn.execute(
        "UPDATE prompts SET updated_at = '2000-01-01T00:00:00.000Z' WHERE id = 'p1'",
        [],
    )
    .unwrap();

    super::purge_with(&conn, std::path::Path::new(&dir), &img.id).unwrap();
    let prompt_at: String = conn
        .query_row("SELECT updated_at FROM prompts WHERE id = 'p1'", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_ne!(
        prompt_at, "2000-01-01T00:00:00.000Z",
        "purge 图像应刷新关联提示词 updated_at"
    );
}

#[test]
fn list_related_prompts_groups_tags_per_prompt_without_crosstalk() {
    let (_dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    conn
        .execute(
            "INSERT INTO images(id, file_name, stored_name, relative_path) VALUES ('i1', 'a.png', 's.png', 'x')",
            [],
        )
        .unwrap();
    // created_at 显式错开，保证 ORDER BY 结果确定
    for (id, at) in [
        ("p1", "2024-01-01T00:00:00.000Z"),
        ("p2", "2024-01-02T00:00:00.000Z"),
    ] {
        conn.execute(
            "INSERT INTO prompts(id, title, content, created_at, vec) VALUES (?1, ?1, 'c', ?2, CASE WHEN ?1 = 'p1' THEN X'00' ELSE NULL END)",
            rusqlite::params![id, at],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO prompt_image_relations(prompt_id, image_id) VALUES (?1, 'i1')",
            rusqlite::params![id],
        )
        .unwrap();
    }
    conn.execute(
        "INSERT INTO prompt_tags(id, name) VALUES (1, 'b'), (2, 'a')",
        [],
    )
    .unwrap();
    // p1 两个标签，p2 一个
    conn
        .execute(
            "INSERT INTO prompt_tag_relations(prompt_id, tag_id) VALUES ('p1', 1), ('p1', 2), ('p2', 1)",
            [],
        )
        .unwrap();

    let out = list_related_prompts(&conn, "i1").unwrap();
    assert_eq!(out.len(), 2, "两条关联提示词都要返回");
    assert_eq!(out[0].id, "p1", "按 created_at 升序");
    assert!(out[0].has_vec, "p1 已建立向量");
    assert!(!out[1].has_vec, "p2 未建立向量");
    assert_eq!(
        out[0].tags,
        vec!["a".to_string(), "b".to_string()],
        "单条提示词的标签按名称升序"
    );
    assert_eq!(
        out[1].tags,
        vec!["b".to_string()],
        "标签必须归属各自的提示词，不能串到邻居"
    );
}

#[test]
fn soft_delete_restore_restore_all_touch_related_prompts() {
    let (_dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    conn
        .execute(
            "INSERT INTO images(id, file_name, stored_name, relative_path) VALUES ('i1', 'a.png', 's.png', 'x')",
            [],
        )
        .unwrap();
    conn.execute(
        "INSERT INTO prompts(id, title, content) VALUES ('p1', 't', 'c')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO prompt_image_relations(prompt_id, image_id) VALUES ('p1', 'i1')",
        [],
    )
    .unwrap();

    // 软删除：关联提示词 updated_at 刷新
    conn.execute(
        "UPDATE prompts SET updated_at = '2000-01-01T00:00:00.000Z' WHERE id = 'p1'",
        [],
    )
    .unwrap();
    super::soft_delete(&conn, "i1").unwrap();
    let prompt_at: String = conn
        .query_row("SELECT updated_at FROM prompts WHERE id = 'p1'", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_ne!(
        prompt_at, "2000-01-01T00:00:00.000Z",
        "软删除图像应刷新关联提示词 updated_at"
    );

    // 恢复：关联提示词 updated_at 再次刷新
    conn.execute(
        "UPDATE prompts SET updated_at = '2000-01-01T00:00:00.000Z' WHERE id = 'p1'",
        [],
    )
    .unwrap();
    super::restore(&conn, "i1").unwrap();
    let prompt_at2: String = conn
        .query_row("SELECT updated_at FROM prompts WHERE id = 'p1'", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_ne!(
        prompt_at2, "2000-01-01T00:00:00.000Z",
        "恢复图像应刷新关联提示词 updated_at"
    );

    // restore_all：只刷回收站图像的关联提示词，不误刷在册图像的关联提示词
    conn
        .execute(
            "INSERT INTO images(id, file_name, stored_name, relative_path) VALUES ('i2', 'b.png', 's2.png', 'y')",
            [],
        )
        .unwrap();
    conn.execute(
        "INSERT INTO prompts(id, title, content) VALUES ('p2', 't2', 'c2')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO prompt_image_relations(prompt_id, image_id) VALUES ('p2', 'i2')",
        [],
    )
    .unwrap();
    super::soft_delete(&conn, "i1").unwrap();
    conn.execute(
        "UPDATE prompts SET updated_at = '2000-01-01T00:00:00.000Z' WHERE id IN ('p1','p2')",
        [],
    )
    .unwrap();
    super::restore_all(&conn).unwrap();
    let p1_at: String = conn
        .query_row("SELECT updated_at FROM prompts WHERE id = 'p1'", [], |r| {
            r.get(0)
        })
        .unwrap();
    let p2_at: String = conn
        .query_row("SELECT updated_at FROM prompts WHERE id = 'p2'", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_ne!(
        p1_at, "2000-01-01T00:00:00.000Z",
        "restore_all 应刷新回收站图像的关联提示词 updated_at"
    );
    assert_eq!(
        p2_at, "2000-01-01T00:00:00.000Z",
        "restore_all 不应误刷在册图像的关联提示词 updated_at"
    );
}

// —— 主页分页列表：排序 / 分页 / 标签筛选（含特殊标签）——

/// 直接插入图像行：分页查询只读库，不需要真实文件
fn insert_image(conn: &rusqlite::Connection, id: &str, size: i64, created: &str, fav: bool) {
    conn.execute(
        "INSERT INTO images(id, file_name, stored_name, relative_path, file_size, is_favorite, created_at, updated_at)
         VALUES (?1, ?1, ?1, ?2, ?3, ?4, ?5, ?5)",
        rusqlite::params![
            id,
            format!("images/202601/{id}.png"),
            size,
            fav as i64,
            created
        ],
    )
    .unwrap();
}

fn tag_image(conn: &rusqlite::Connection, image_id: &str, tag: &str) {
    conn.execute("INSERT OR IGNORE INTO image_tags(name) VALUES (?1)", [tag])
        .unwrap();
    conn.execute(
        "INSERT INTO image_tag_relations(image_id, tag_id)
         SELECT ?1, id FROM image_tags WHERE name = ?2",
        rusqlite::params![image_id, tag],
    )
    .unwrap();
}

fn query(sort: &str, desc: bool) -> ListQuery {
    ListQuery {
        offset: 0,
        limit: 200,
        search: String::new(),
        search_mode: crate::domain::list_query::SearchMode::Substring,
        tags: Vec::new(),
        inverted: false,
        sort: sort.to_string(),
        desc,
        seed: None,
    }
}

fn ids_of(page: &PaginatedImages) -> Vec<String> {
    page.items.iter().map(|i| i.id.clone()).collect()
}

#[test]
fn list_page_sorts_by_whitelist_and_pages_with_total() {
    let (_dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    insert_image(&conn, "i1", 300, "2026-01-01T00:00:00.000Z", false);
    insert_image(&conn, "i2", 100, "2026-01-02T00:00:00.000Z", false);
    insert_image(&conn, "i3", 200, "2026-01-03T00:00:00.000Z", false);

    let asc = list_page(&conn, &query("fileSize", false)).unwrap();
    assert_eq!(asc.total, 3);
    assert_eq!(ids_of(&asc), vec!["i2", "i3", "i1"], "按文件大小升序");

    let desc = list_page(&conn, &query("fileSize", true)).unwrap();
    assert_eq!(ids_of(&desc), vec!["i1", "i3", "i2"], "desc 只改方向");

    let second = list_page(
        &conn,
        &ListQuery {
            offset: 2,
            limit: 1,
            ..query("fileSize", false)
        },
    )
    .unwrap();
    assert_eq!(ids_of(&second), vec!["i1"], "offset/limit 生效");
    assert_eq!(second.total, 3, "total 不随分页变化");

    let beyond = list_page(
        &conn,
        &ListQuery {
            offset: 99,
            ..query("fileSize", false)
        },
    )
    .unwrap();
    assert!(beyond.items.is_empty(), "offset 越界返回空页");
    assert_eq!(beyond.total, 3);

    // 未知排序键回落默认（created_at）
    let fallback = list_page(&conn, &query("nope", true)).unwrap();
    assert_eq!(
        ids_of(&fallback),
        vec!["i3", "i2", "i1"],
        "未知键回落 created_at"
    );
}

#[test]
fn invalid_regex_returns_empty_page_with_flag() {
    let (_dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    insert_image(&conn, "i1", 1, "2026-01-01T00:00:00.000Z", false);
    let page = list_page(
        &conn,
        &ListQuery {
            search: "(".into(),
            search_mode: SearchMode::Regex,
            ..query("fileSize", false)
        },
    )
    .unwrap();
    assert!(page.items.is_empty(), "非法正则不应返回条目");
    assert_eq!(page.total, 0);
    assert!(page.invalid_regex, "必须标记非法正则，不能当成「无匹配」");
}

#[test]
fn list_page_multi_tag_is_and_and_inverted_excludes_all_hits() {
    let (_dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    insert_image(&conn, "i1", 1, "2026-01-01T00:00:00.000Z", false);
    insert_image(&conn, "i2", 2, "2026-01-02T00:00:00.000Z", false);
    insert_image(&conn, "i3", 3, "2026-01-03T00:00:00.000Z", false);
    tag_image(&conn, "i1", "甲");
    tag_image(&conn, "i1", "乙");
    tag_image(&conn, "i2", "甲");

    let one = list_page(
        &conn,
        &ListQuery {
            tags: vec!["甲".into()],
            ..query("fileSize", false)
        },
    )
    .unwrap();
    assert_eq!(ids_of(&one), vec!["i1", "i2"], "单标签命中");

    let both = list_page(
        &conn,
        &ListQuery {
            tags: vec!["甲".into(), "乙".into()],
            ..query("fileSize", false)
        },
    )
    .unwrap();
    assert_eq!(ids_of(&both), vec!["i1"], "多标签是 AND");

    let inverted = list_page(
        &conn,
        &ListQuery {
            tags: vec!["甲".into(), "乙".into()],
            inverted: true,
            ..query("fileSize", false)
        },
    )
    .unwrap();
    assert_eq!(
        ids_of(&inverted),
        vec!["i2", "i3"],
        "反选排除同时命中全部所选标签的条目"
    );
}

#[test]
fn list_page_special_tags_hit_sql_conditions() {
    let (_dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    insert_image(&conn, "i1", 1, "2026-01-01T00:00:00.000Z", true);
    insert_image(&conn, "i2", 2, "2026-01-02T00:00:00.000Z", false);
    insert_image(&conn, "i3", 3, "2026-01-03T00:00:00.000Z", false);
    tag_image(&conn, "i1", "甲");
    // i1 关联一个在册提示词 → 不算「未引」；i2 关联一个已删除提示词 → 仍算「未引」
    conn.execute(
        "INSERT INTO prompts(id, title, content) VALUES ('p1', 't', 'c')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO prompts(id, title, content, is_deleted) VALUES ('p2', 't', 'c', 1)",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO prompt_image_relations(prompt_id, image_id) VALUES ('p1', 'i1'), ('p2', 'i2')",
        [],
    )
    .unwrap();

    let unreferenced = list_page(
        &conn,
        &ListQuery {
            tags: vec!["未引".into()],
            ..query("fileSize", false)
        },
    )
    .unwrap();
    assert_eq!(
        ids_of(&unreferenced),
        vec!["i2", "i3"],
        "未引需排除「仅关联已删除提示词」之外的在册关联"
    );

    let no_tag = list_page(
        &conn,
        &ListQuery {
            tags: vec!["无标".into()],
            ..query("fileSize", false)
        },
    )
    .unwrap();
    assert_eq!(ids_of(&no_tag), vec!["i2", "i3"], "无标＝没有任何标签关联");

    let favorite = list_page(
        &conn,
        &ListQuery {
            tags: vec!["收藏".into()],
            ..query("fileSize", false)
        },
    )
    .unwrap();
    assert_eq!(ids_of(&favorite), vec!["i1"]);
}

#[test]
fn list_ids_and_special_tags_counts_share_the_same_filter() {
    let (_dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    insert_image(&conn, "i1", 1, "2026-01-01T00:00:00.000Z", true);
    insert_image(&conn, "i2", 2, "2026-01-02T00:00:00.000Z", false);
    tag_image(&conn, "i1", "甲");

    let all = list_ids(&conn, &query("fileSize", false)).unwrap();
    assert_eq!(all, vec!["i1", "i2"], "list_ids 与列表同序");

    let filtered = list_ids(
        &conn,
        &ListQuery {
            tags: vec!["无标".into()],
            ..query("fileSize", false)
        },
    )
    .unwrap();
    assert_eq!(filtered, vec!["i2"], "list_ids 走同一套筛选");

    let counts = special_tags_counts(&conn).unwrap();
    assert_eq!(counts.get("收藏"), Some(&1));
    assert_eq!(counts.get("无标"), Some(&1));
    assert_eq!(counts.get("未引"), Some(&2));
    assert_eq!(counts.get("安全"), Some(&2), "is_safe 默认 1");
}

/// 无向＝未建立相似度向量（`vec IS NULL`）：筛选只命中未索引的图像，计数与之同口径。
#[test]
fn no_vec_filter_and_count_track_missing_vectors() {
    let (_dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    insert_image(&conn, "i1", 1, "2026-01-01T00:00:00.000Z", false);
    insert_image(&conn, "i2", 2, "2026-01-02T00:00:00.000Z", false);
    similarity_service::store(&conn, "i2", &[1.0, 0.0]).unwrap();

    let no_vec = list_ids(
        &conn,
        &ListQuery {
            tags: vec!["无向".into()],
            ..query("fileSize", false)
        },
    )
    .unwrap();
    assert_eq!(no_vec, vec!["i1"], "只命中未建向量的图像");

    let has_vec = list_ids(
        &conn,
        &ListQuery {
            tags: vec!["无向".into()],
            inverted: true,
            ..query("fileSize", false)
        },
    )
    .unwrap();
    assert_eq!(has_vec, vec!["i2"], "反选「无向」即已建立向量");

    let counts = special_tags_counts(&conn).unwrap();
    assert_eq!(counts.get("无向"), Some(&1));
}

/// 回收站特殊语义：图像与关联提示词**两边都已软删**时，回收站映射仍返回该提示词内容
/// （关系还在就显示）；没有任何关联的图像不进映射。
#[test]
fn first_prompts_for_trashed_includes_prompts_also_trashed() {
    let (_dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    conn.execute(
        "INSERT INTO images(id, file_name, stored_name, relative_path, is_deleted, deleted_at)
         VALUES ('i1', 'a.png', 'a.png', 'images/202610/a.png', 1, '2026-10-04T00:00:00Z'),
                ('i2', 'b.png', 'b.png', 'images/202610/b.png', 1, '2026-10-04T00:00:00Z')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO prompts(id, title, content, is_deleted, deleted_at)
         VALUES ('p1', 't', '关联内容', 1, '2026-10-04T00:00:00Z')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO prompt_image_relations(prompt_id, image_id) VALUES ('p1', 'i1')",
        [],
    )
    .unwrap();

    let map = first_prompts_for_trashed(&conn, &["i1".to_string(), "i2".to_string()]).unwrap();
    assert_eq!(
        map.get("i1").map(String::as_str),
        Some("关联内容"),
        "图像与提示词都在回收站里，关系还在就显示"
    );
    assert!(!map.contains_key("i2"), "无关联的回收站图像不进映射");
    assert!(
        first_prompts_for_trashed(&conn, &[]).unwrap().is_empty(),
        "空 ids 应直接返回空映射"
    );
}

/// 多条关联时取 created_at 最早的提示词内容（与主页 imagePrompts[id][0] 同口径）。
#[test]
fn first_prompts_for_trashed_picks_earliest_created_prompt() {
    let (_dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    conn.execute(
        "INSERT INTO images(id, file_name, stored_name, relative_path, is_deleted)
         VALUES ('i1', 'a.png', 'a.png', 'images/202610/a.png', 1)",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO prompts(id, title, content, created_at)
         VALUES ('p1', 't', '较早', '2026-10-01T00:00:00Z'),
                ('p2', 't', '较晚', '2026-10-03T00:00:00Z')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO prompt_image_relations(prompt_id, image_id) VALUES ('p2', 'i1'), ('p1', 'i1')",
        [],
    )
    .unwrap();

    let map = first_prompts_for_trashed(&conn, &["i1".to_string()]).unwrap();
    assert_eq!(
        map.get("i1").map(String::as_str),
        Some("较早"),
        "应取 created_at 最早的关联提示词，与关系插入顺序无关"
    );
}

/// 图像缩略图映射：{imageId: 相对路径}。无缩略图、已删除、未请求的 id 都不出现；空入参不发 SQL。
#[test]
fn thumbs_for_skips_deleted_and_null_thumbnail_rows() {
    let (_dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    conn.execute(
        "INSERT INTO images(id, file_name, stored_name, relative_path, thumbnail_path, is_deleted)
         VALUES ('i1', 'a.png', 'a.png', 'images/202610/a.png', 'thumbnails/202610/a.jpg', 0),
                ('i2', 'b.png', 'b.png', 'images/202610/b.png', NULL, 0),
                ('i3', 'c.png', 'c.png', 'images/202610/c.png', 'thumbnails/202610/c.jpg', 1)",
        [],
    )
    .unwrap();

    let map = thumbs_for(&conn, &["i1".into(), "i2".into(), "i3".into()]).unwrap();
    assert_eq!(
        map.get("i1").map(String::as_str),
        Some("thumbnails/202610/a.jpg"),
        "正常图返回 thumbnail_path 原值（相对路径，由前端拼数据目录）"
    );
    assert!(!map.contains_key("i2"), "无缩略图的图像不应出现在映射中");
    assert!(!map.contains_key("i3"), "已删除的图像不应出现在映射中");
    assert!(
        thumbs_for(&conn, &[]).unwrap().is_empty(),
        "空入参直接返回空映射，不拼空 IN"
    );
}

// —— 随机排序：种子稳定、分页一致 ——

#[test]
fn random_sort_is_stable_and_paged_consistently() {
    let (_dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    for i in 0..10 {
        insert_image(
            &conn,
            &format!("i{i:02}"),
            100 + i as i64,
            "2026-01-01T00:00:00.000Z",
            false,
        );
    }
    let mut q = query("random", false);
    q.seed = Some(42);

    let first = list_page(&conn, &q).unwrap();
    assert_eq!(first.total, 10);
    assert_eq!(
        ids_of(&first),
        ids_of(&list_page(&conn, &q).unwrap()),
        "同 seed 两次请求顺序一致"
    );

    let mut all = Vec::new();
    for offset in [0, 4, 8] {
        let mut page_q = q.clone();
        page_q.offset = offset;
        page_q.limit = 4;
        all.extend(ids_of(&list_page(&conn, &page_q).unwrap()));
    }
    assert_eq!(all, ids_of(&first));

    let mut other = q.clone();
    other.seed = Some(43);
    assert_ne!(ids_of(&list_page(&conn, &other).unwrap()), ids_of(&first));
}

// —— WebP 的 EXIF 位置：必须在图像数据之后 ——
// 回归背景：`little_exif 0.6.23` 把 EXIF 插在 ALPH 后 / VP8 前，带 alpha 的图会被 libwebp
// 判成非法容器（Pillow 报 could not create decoder object，WebView2 里表现为破图）。

/// 带 alpha 的 WebP 写 workflow 后：仍能被 libwebp 解码、EXIF 在图像数据之后、标志位已置。
#[test]
fn webp_workflow_appends_exif_after_image_data() {
    let dir = crate::infra::db::test_temp_dir("webp-workflow-alpha");
    let path = dir.join("alpha.webp");
    let rgba = image::RgbaImage::from_fn(8, 6, |x, y| {
        image::Rgba([x as u8 * 8, y as u8 * 8, 128, 255])
    });
    let encoder = webp::Encoder::from_rgba(&rgba, rgba.width(), rgba.height());
    let mut config = webp::WebPConfig::new().unwrap();
    config.quality = 100.0;
    config.lossless = 0;
    config.method = 6;
    std::fs::write(&path, &*encoder.encode_advanced(&config).unwrap()).unwrap();

    write_webp_workflow(&path, "{\"k\":1}").unwrap();
    let bytes = std::fs::read(&path).unwrap();
    let _ = std::fs::remove_dir_all(&dir);

    image::load_from_memory(&bytes).expect("带 EXIF 的 alpha WebP 必须能被 libwebp 解码");
    let chunks = parse_webp_chunks(&bytes).unwrap();
    let ids: Vec<&[u8; 4]> = chunks.iter().map(|(id, _)| id).collect();
    let exif_pos = ids
        .iter()
        .position(|id| *id == b"EXIF")
        .expect("EXIF chunk 应存在");
    let image_pos = ids
        .iter()
        .position(|id| *id == b"VP8 " || *id == b"VP8L")
        .expect("图像数据 chunk 应存在");
    assert!(
        exif_pos > image_pos,
        "EXIF 必须在图像数据之后，实际顺序 {ids:?}"
    );

    let (_, vp8x) = chunks
        .iter()
        .find(|(id, _)| id == b"VP8X")
        .expect("应存在 VP8X");
    assert_eq!(vp8x[0] & 0x08, 0x08, "VP8X 的 EXIF 标志位应置位");

    let (_, exif) = &chunks[exif_pos];
    assert!(
        exif.starts_with(b"II\x2a\x00"),
        "EXIF chunk 内容应是 TIFF 字节"
    );
    assert!(
        String::from_utf8_lossy(exif).contains("Workflow:{\"k\":1}"),
        "EXIF 里应带 workflow 原文"
    );
}

/// 无 alpha 的简单格式（只有 VP8、没有 VP8X）：补出 VP8X 并同步画布尺寸，仍可解码。
#[test]
fn webp_workflow_adds_vp8x_for_simple_vp8() {
    let dir = crate::infra::db::test_temp_dir("webp-workflow-simple");
    let path = dir.join("opaque.webp");
    let rgb = image::RgbImage::from_fn(9, 7, |x, y| image::Rgb([x as u8 * 8, y as u8 * 8, 100]));
    let encoder = webp::Encoder::from_rgb(&rgb, rgb.width(), rgb.height());
    std::fs::write(&path, &*encoder.encode(90.0)).unwrap();

    let before = parse_webp_chunks(&std::fs::read(&path).unwrap()).unwrap();
    assert!(
        !before.iter().any(|(id, _)| id == b"VP8X"),
        "前置条件：libwebp 对无 alpha 的图输出简单格式，不应带 VP8X"
    );

    write_webp_workflow(&path, "wf").unwrap();
    let bytes = std::fs::read(&path).unwrap();
    let _ = std::fs::remove_dir_all(&dir);
    image::load_from_memory(&bytes).expect("补出 VP8X 后仍能被 libwebp 解码");

    let chunks = parse_webp_chunks(&bytes).unwrap();
    let (_, vp8x) = chunks
        .iter()
        .find(|(id, _)| id == b"VP8X")
        .expect("应补出 VP8X");
    assert_eq!(vp8x[0] & 0x08, 0x08, "补出的 VP8X 要带 EXIF 标志位");
    let w = u32::from_le_bytes([vp8x[4], vp8x[5], vp8x[6], 0]) + 1;
    let h = u32::from_le_bytes([vp8x[7], vp8x[8], vp8x[9], 0]) + 1;
    assert_eq!((w, h), (9, 7), "VP8X 画布尺寸应从 VP8 关键帧头解析");
    assert_eq!(
        chunks.last().unwrap().0,
        *b"EXIF",
        "EXIF 应是最后一个 chunk"
    );
}

/// 导入 WebP：宽高来自头部解析，缩略图固定 200×200 且可解码（重构解码路径的行为契约）。
#[test]
fn import_webp_records_header_dims_and_square_thumb() {
    let work = crate::infra::db::test_temp_dir("import-webp");
    let src = work.join("source.webp");
    make_webp(&src, 320, 240);
    let (_db_dir, db) = setup_image_db();
    let conn = db.0.lock().unwrap();
    let images = work.join("images");
    let thumbs = work.join("thumbnails");

    let (img, duplicated) =
        import_with(&conn, &images, &thumbs, src.to_str().expect("path")).unwrap();
    assert!(!duplicated, "首次导入不应命中 md5 去重");
    assert_eq!(
        (img.width, img.height),
        (Some(320), Some(240)),
        "宽高取头部尺寸"
    );
    let rel = img.thumbnail_path.expect("应生成缩略图");
    let thumb_abs = thumbs.join(rel.trim_start_matches("thumbnails/"));
    let decoded = image::open(&thumb_abs).expect("缩略图必须可解码");
    assert_eq!(decoded.dimensions(), (200, 200), "缩略图固定 200×200");
    let _ = std::fs::remove_dir_all(&work);
}
