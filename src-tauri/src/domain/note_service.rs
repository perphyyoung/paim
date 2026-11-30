//! 笔记领域服务。
//!
//! 正文是 Markdown 源（`content_md`），引用由其中的自定义占位符派生：
//! - 图像：`[[paim:image:<id>]]`，可选 `?h=<px>` 指定同行图像高度
//! - 提示词：`[[paim:prompt:<id>]]`
//!
//! 占位符不借用 Markdown 图片/链接语法；显示名由前端按 id 从库里取。
//! 两张关系表是**派生索引**（列表计数 / 首图 / 未来反查用），保存时按占位符首次出现顺序重建；
//! 渲染事实源始终是 `content_md`。图像替换、提示词合并后旧 id 通过 `entity_redirects`
//! 解析到新实体；解析顺序为「活 id 优先 → 跟 redirect → 无活实体置灰」。

use crate::domain::list_query::{self, SearchMode};
use crate::infra::db;
use rusqlite::types::Value;
use rusqlite::{Connection, OptionalExtension, Result};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::sync::OnceLock;

/// redirect 链最大跳数：防脏数据成环。
const REDIRECT_MAX_DEPTH: usize = 16;

const NOTE_COLS: &str = "id, title, content_md, plain_text, created_at, updated_at, is_deleted, deleted_at, is_favorite, edit_view";

/// 笔记编辑视图；按笔记持久化，未知库值读取时回退到 `split`。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum NoteEditView {
    #[default]
    Split,
    Edit,
    Preview,
}

impl NoteEditView {
    fn as_str(self) -> &'static str {
        match self {
            Self::Split => "split",
            Self::Edit => "edit",
            Self::Preview => "preview",
        }
    }

    fn parse(value: &str) -> Self {
        match value {
            "edit" => Self::Edit,
            "preview" => Self::Preview,
            _ => Self::Split,
        }
    }
}

#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct Note {
    pub id: String,
    pub title: String,
    pub content_md: String,
    pub plain_text: String,
    pub created_at: String,
    pub updated_at: String,
    pub is_deleted: bool,
    pub deleted_at: Option<String>,
    pub is_favorite: bool,
    pub edit_view: NoteEditView,
}

#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct NoteCard {
    pub id: String,
    pub title: String,
    pub plain_text: String,
    pub image_count: i64,
    pub prompt_count: i64,
    pub first_image_id: Option<String>,
    pub first_image_thumbnail_path: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub is_favorite: bool,
}

#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct PaginatedNotes {
    pub items: Vec<NoteCard>,
    pub total: i64,
    /// 搜索正则在进入 SQL 前被判非法：本次返回空结果，前端据此提示「非法正则」而非「无匹配」
    pub invalid_regex: bool,
}

/// 笔记里的一个图像引用。
/// `source_id` 是 Markdown 里的 id（可能是被替换的旧 id）；`id` 是解析后的活图 id。
#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct NoteImageRef {
    pub source_id: String,
    pub id: String,
    pub file_name: String,
    pub relative_path: String,
    pub thumbnail_path: Option<String>,
    pub is_deleted: bool,
}

/// 笔记里的一个提示词引用（字段口径同上）。
#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct NotePromptRef {
    pub source_id: String,
    pub id: String,
    pub title: String,
    pub content: String,
    pub is_deleted: bool,
}

#[derive(Debug, Serialize, Clone, specta::Type)]
pub struct NoteDetail {
    pub note: Note,
    pub images: Vec<NoteImageRef>,
    pub prompts: Vec<NotePromptRef>,
}

/// 笔记列表查询：比两主页的 `ListQuery` 少标签 / 随机排序。
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct NoteListQuery {
    pub offset: i64,
    pub limit: i64,
    pub search: String,
    #[serde(default)]
    pub search_mode: SearchMode,
    pub sort: String,
    pub desc: bool,
}

fn row_to_note(row: &rusqlite::Row) -> Result<Note> {
    Ok(Note {
        id: row.get(0)?,
        title: row.get(1)?,
        content_md: row.get(2)?,
        plain_text: row.get(3)?,
        created_at: row.get(4)?,
        updated_at: row.get(5)?,
        is_deleted: row.get(6)?,
        deleted_at: row.get(7)?,
        is_favorite: row.get(8)?,
        edit_view: NoteEditView::parse(&row.get::<_, String>(9)?),
    })
}

fn sort_column(sort: &str) -> &'static str {
    match sort {
        "createdAt" => "created_at",
        "title" => "title",
        _ => "updated_at",
    }
}

fn regex_invalid(q: &NoteListQuery) -> bool {
    q.search_mode == SearchMode::Regex
        && !q.search.trim().is_empty()
        && crate::infra::regexp::validate(q.search.trim()).is_err()
}

fn page_filter(q: &NoteListQuery) -> (String, Vec<Value>) {
    let mut sql = String::new();
    let mut params: Vec<Value> = Vec::new();
    let search = q.search.trim();
    if search.is_empty() {
        return (sql, params);
    }
    match q.search_mode {
        SearchMode::Substring => {
            sql.push_str(" AND (title LIKE ? ESCAPE '\\' OR plain_text LIKE ? ESCAPE '\\')");
            let like = format!("%{}%", crate::infra::text_utils::escape_like(search));
            params.push(Value::Text(like.clone()));
            params.push(Value::Text(like));
        }
        SearchMode::Regex => {
            sql.push_str(" AND (title REGEXP ? OR plain_text REGEXP ?)");
            params.push(Value::Text(search.to_string()));
            params.push(Value::Text(search.to_string()));
        }
    }
    (sql, params)
}

/// 主页分页列表：搜索 / 排序下推 SQL，引用计数与首图走派生关系表。
pub fn list_page(conn: &Connection, q: &NoteListQuery) -> Result<PaginatedNotes> {
    if regex_invalid(q) {
        return Ok(PaginatedNotes {
            items: Vec::new(),
            total: 0,
            invalid_regex: true,
        });
    }
    let (filter, mut params) = page_filter(q);
    let total: i64 = conn.query_row(
        &format!("SELECT COUNT(*) FROM notes WHERE is_deleted = 0{filter}"),
        rusqlite::params_from_iter(params.iter()),
        |r| r.get(0),
    )?;

    let sql = format!(
        "SELECT {NOTE_COLS} FROM notes WHERE is_deleted = 0{filter}
         ORDER BY {} {}, id {} LIMIT ? OFFSET ?",
        sort_column(&q.sort),
        list_query::order_dir(q.desc),
        list_query::order_dir(q.desc)
    );
    params.push(Value::Integer(list_query::clamp_limit(q.limit)));
    params.push(Value::Integer(list_query::clamp_offset(q.offset)));
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(params.iter()), row_to_note)?;
    let notes = rows.collect::<Result<Vec<_>>>()?;
    Ok(PaginatedNotes {
        items: build_cards(conn, &notes)?,
        total,
        invalid_regex: false,
    })
}

/// 同条件只取 id（全选 / 反选 / 批量操作用），条数封顶 `MAX_IDS`。
pub fn list_ids(conn: &Connection, q: &NoteListQuery) -> Result<Vec<String>> {
    if regex_invalid(q) {
        return Ok(Vec::new());
    }
    let (filter, params) = page_filter(q);
    let sql = format!(
        "SELECT id FROM notes WHERE is_deleted = 0{filter}
         ORDER BY {} {}, id {} LIMIT {}",
        sort_column(&q.sort),
        list_query::order_dir(q.desc),
        list_query::order_dir(q.desc),
        list_query::MAX_IDS
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(params.iter()), |r| r.get(0))?;
    rows.collect()
}

/// 回收站列表（删除时间倒序）。
pub fn list_trashed(conn: &Connection) -> Result<Vec<NoteCard>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {NOTE_COLS} FROM notes WHERE is_deleted = 1 ORDER BY deleted_at DESC, id DESC"
    ))?;
    let rows = stmt.query_map([], row_to_note)?;
    let notes = rows.collect::<Result<Vec<_>>>()?;
    build_cards(conn, &notes)
}

/// 读取笔记详情：按占位符顺序返回解析后的实体引用。
pub fn get(conn: &Connection, id: &str) -> Result<Option<NoteDetail>> {
    let note = conn
        .query_row(
            &format!("SELECT {NOTE_COLS} FROM notes WHERE id = ?1"),
            [id],
            row_to_note,
        )
        .optional()?;
    let Some(note) = note else {
        return Ok(None);
    };
    let (image_ids, prompt_ids) = extract_refs(&note.content_md);
    let mut images = Vec::with_capacity(image_ids.len());
    for source_id in image_ids {
        if let Some(item) = resolve_image(conn, &source_id)? {
            images.push(item);
        }
    }
    let mut prompts = Vec::with_capacity(prompt_ids.len());
    for source_id in prompt_ids {
        if let Some(item) = resolve_prompt(conn, &source_id)? {
            prompts.push(item);
        }
    }
    Ok(Some(NoteDetail {
        note,
        images,
        prompts,
    }))
}

/// 新建笔记；正文里的占位符同步写入派生关系表。
pub fn create(conn: &Connection, title: &str, content_md: &str) -> Result<NoteDetail> {
    let id = db::gen_id(db::NOTE_ID_PREFIX);
    let plain_text = markdown_plain_text(content_md);
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "INSERT INTO notes(id, title, content_md, plain_text) VALUES (?1, ?2, ?3, ?4)",
        rusqlite::params![id, title.trim(), content_md, plain_text],
    )?;
    sync_relations(&tx, &id, content_md)?;
    tx.commit()?;
    get(conn, &id)?.ok_or(rusqlite::Error::QueryReturnedNoRows)
}

/// 更新笔记：正文、派生纯文本、关系表在同一事务内整体替换。
pub fn update(conn: &Connection, id: &str, title: &str, content_md: &str) -> Result<NoteDetail> {
    let plain_text = markdown_plain_text(content_md);
    let tx = conn.unchecked_transaction()?;
    let changed = tx.execute(
        "UPDATE notes
         SET title = ?1, content_md = ?2, plain_text = ?3,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?4 AND is_deleted = 0",
        rusqlite::params![title.trim(), content_md, plain_text, id],
    )?;
    if changed == 0 {
        return Err(rusqlite::Error::QueryReturnedNoRows);
    }
    sync_relations(&tx, id, content_md)?;
    tx.commit()?;
    get(conn, id)?.ok_or(rusqlite::Error::QueryReturnedNoRows)
}

/// 更新单条笔记的编辑视图；视图状态不参与正文脏检查，也不改 `updated_at`。
pub fn set_edit_view(conn: &Connection, id: &str, view: NoteEditView) -> Result<()> {
    let changed = conn.execute(
        "UPDATE notes SET edit_view = ?1 WHERE id = ?2 AND is_deleted = 0",
        rusqlite::params![view.as_str(), id],
    )?;
    if changed == 0 {
        return Err(rusqlite::Error::QueryReturnedNoRows);
    }
    Ok(())
}

/// 删除到回收站（软删）。
pub fn soft_delete(conn: &Connection, id: &str) -> Result<()> {
    conn.execute(
        "UPDATE notes
         SET is_deleted = 1,
             deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?1",
        [id],
    )?;
    Ok(())
}

pub fn restore(conn: &Connection, id: &str) -> Result<()> {
    conn.execute(
        "UPDATE notes
         SET is_deleted = 0, deleted_at = NULL,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?1",
        [id],
    )?;
    Ok(())
}

/// 彻底删除：关系表随外键级联清理。
pub fn purge(conn: &Connection, id: &str) -> Result<()> {
    conn.execute("DELETE FROM notes WHERE id = ?1", [id])?;
    Ok(())
}

pub fn restore_all(conn: &Connection) -> Result<usize> {
    conn.execute(
        "UPDATE notes
         SET is_deleted = 0, deleted_at = NULL,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE is_deleted = 1",
        [],
    )
}

pub fn empty_trash(conn: &Connection) -> Result<usize> {
    conn.execute("DELETE FROM notes WHERE is_deleted = 1", [])
}

/// 批量软删除：把未删除的所选笔记一次移到回收站，返回实际受影响行数。
pub fn batch_soft_delete(conn: &Connection, ids: &[String]) -> Result<usize> {
    if ids.is_empty() {
        return Ok(0);
    }
    let placeholders = vec!["?"; ids.len()].join(",");
    conn.execute(
        &format!(
            "UPDATE notes
             SET is_deleted = 1,
                 deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
                 updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
             WHERE is_deleted = 0 AND id IN ({placeholders})"
        ),
        rusqlite::params_from_iter(ids.iter()),
    )
}

/// 批量切换收藏（与两主页的 batch_toggle_* 同口径：逐条取反）。
pub fn batch_toggle_favorite(conn: &Connection, ids: &[String]) -> Result<usize> {
    if ids.is_empty() {
        return Ok(0);
    }
    let placeholders = vec!["?"; ids.len()].join(",");
    conn.execute(
        &format!("UPDATE notes SET is_favorite = 1 - is_favorite WHERE id IN ({placeholders})"),
        rusqlite::params_from_iter(ids.iter()),
    )
}

/// 列表卡片装配：引用计数与首图由关系表 + redirect 解析得到。
fn build_cards(conn: &Connection, notes: &[Note]) -> Result<Vec<NoteCard>> {
    let mut out = Vec::with_capacity(notes.len());
    for note in notes {
        let image_ids = relation_ids(conn, "note_image_relations", "image_id", &note.id)?;
        let prompt_ids = relation_ids(conn, "note_prompt_relations", "prompt_id", &note.id)?;
        let mut image_count = 0i64;
        let mut first_image_id = None;
        let mut first_image_thumbnail_path = None;
        for source_id in &image_ids {
            let Some(img) = resolve_image(conn, source_id)? else {
                continue;
            };
            if img.is_deleted {
                continue;
            }
            image_count += 1;
            if first_image_id.is_none() {
                first_image_id = Some(img.id.clone());
                first_image_thumbnail_path = img.thumbnail_path.clone();
            }
        }
        let mut prompt_count = 0i64;
        for source_id in &prompt_ids {
            if let Some(p) = resolve_prompt(conn, source_id)? {
                if !p.is_deleted {
                    prompt_count += 1;
                }
            }
        }
        out.push(NoteCard {
            id: note.id.clone(),
            title: note.title.clone(),
            plain_text: note.plain_text.clone(),
            image_count,
            prompt_count,
            first_image_id,
            first_image_thumbnail_path,
            created_at: note.created_at.clone(),
            updated_at: note.updated_at.clone(),
            deleted_at: note.deleted_at.clone(),
            is_favorite: note.is_favorite,
        });
    }
    Ok(out)
}

fn relation_ids(
    conn: &Connection,
    table: &str,
    column: &str,
    note_id: &str,
) -> Result<Vec<String>> {
    let sql = format!("SELECT {column} FROM {table} WHERE note_id = ?1 ORDER BY sort_order ASC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([note_id], |r| r.get(0))?;
    rows.collect()
}

// —— 占位符解析 ——

fn placeholder_regex() -> &'static regex::Regex {
    static RE: OnceLock<regex::Regex> = OnceLock::new();
    RE.get_or_init(|| {
        regex::Regex::new(r"\[\[paim:(image|prompt):([A-Za-z0-9_]+)(?:\?h=\d+)?\]\]")
            .expect("占位符正则")
    })
}

/// 按首次出现顺序提取去重后的图像 / 提示词 id。
pub fn extract_refs(content_md: &str) -> (Vec<String>, Vec<String>) {
    let mut images = Vec::new();
    let mut prompts = Vec::new();
    let mut seen_images = HashSet::new();
    let mut seen_prompts = HashSet::new();
    for cap in placeholder_regex().captures_iter(content_md) {
        let kind = &cap[1];
        let id = cap[2].to_string();
        if kind == "image" {
            if seen_images.insert(id.clone()) {
                images.push(id);
            }
        } else if seen_prompts.insert(id.clone()) {
            prompts.push(id);
        }
    }
    (images, prompts)
}

fn ref_regex() -> &'static regex::Regex {
    static RE: OnceLock<regex::Regex> = OnceLock::new();
    RE.get_or_init(|| {
        regex::Regex::new(r"\[\[paim:(image|prompt):[A-Za-z0-9_]+(?:\?h=\d+)?\]\]")
            .expect("引用占位符正则")
    })
}

fn image_regex() -> &'static regex::Regex {
    static RE: OnceLock<regex::Regex> = OnceLock::new();
    RE.get_or_init(|| regex::Regex::new(r"!\[[^\]]*\]\([^)]*\)").expect("Markdown 图片正则"))
}

fn link_regex() -> &'static regex::Regex {
    static RE: OnceLock<regex::Regex> = OnceLock::new();
    RE.get_or_init(|| regex::Regex::new(r"\[([^\]]*)\]\([^)]*\)").expect("Markdown 链接正则"))
}

/// 从 Markdown 生成纯文本：去图片、链接留文字、去常见排版标记，供搜索与列表摘要。
pub fn markdown_plain_text(content_md: &str) -> String {
    let stripped = ref_regex().replace_all(content_md, "");
    let stripped = image_regex().replace_all(&stripped, "");
    let stripped = link_regex().replace_all(&stripped, "$1");
    let mut lines = Vec::new();
    for raw in stripped.lines() {
        let mut line = raw.trim();
        line = line.trim_start_matches(|c: char| matches!(c, '#' | '>' | '-' | '*' | '+' | ' '));
        if let Some((num, rest)) = line.split_once(". ") {
            if !num.is_empty() && num.len() <= 3 && num.chars().all(|c| c.is_ascii_digit()) {
                line = rest;
            }
        }
        let line = line
            .replace("**", "")
            .replace("__", "")
            .replace('`', "")
            .replace("~~", "");
        let line = line.trim();
        if !line.is_empty() {
            lines.push(line.to_string());
        }
    }
    lines.join("\n")
}

/// 把内容里的占位符同步到派生关系表（同一事务内仍可调用）。
fn sync_relations(conn: &Connection, note_id: &str, content_md: &str) -> Result<()> {
    let (images, prompts) = extract_refs(content_md);
    conn.execute(
        "DELETE FROM note_image_relations WHERE note_id = ?1",
        [note_id],
    )?;
    conn.execute(
        "DELETE FROM note_prompt_relations WHERE note_id = ?1",
        [note_id],
    )?;
    let mut order = 0i64;
    for image_id in images {
        // 只登记库里仍存在的行：彻底删除后旧 id 没有外键父行，内容侧仍可按 redirect 解析
        if entity_exists(conn, "images", &image_id)? {
            conn.execute(
                "INSERT INTO note_image_relations(note_id, image_id, sort_order) VALUES (?1, ?2, ?3)",
                rusqlite::params![note_id, image_id, order],
            )?;
            order += 1;
        }
    }
    let mut order = 0i64;
    for prompt_id in prompts {
        if entity_exists(conn, "prompts", &prompt_id)? {
            conn.execute(
                "INSERT INTO note_prompt_relations(note_id, prompt_id, sort_order) VALUES (?1, ?2, ?3)",
                rusqlite::params![note_id, prompt_id, order],
            )?;
            order += 1;
        }
    }
    Ok(())
}

fn entity_exists(conn: &Connection, table: &str, id: &str) -> Result<bool> {
    debug_assert!(table == "images" || table == "prompts");
    let found: Option<i64> = conn
        .query_row(&format!("SELECT 1 FROM {table} WHERE id = ?1"), [id], |r| {
            r.get(0)
        })
        .optional()?;
    Ok(found.is_some())
}

/// 解析图像引用：活 id 优先；否则沿 redirect 找到最新活图；都不可用返回已删记录（供置灰）。
fn resolve_image(conn: &Connection, source_id: &str) -> Result<Option<NoteImageRef>> {
    let mut current = source_id.to_string();
    let mut seen = HashSet::new();
    let mut last: Option<(String, String, String, Option<String>)> = None;
    for _ in 0..REDIRECT_MAX_DEPTH {
        if !seen.insert(current.clone()) {
            break;
        }
        let row = conn
            .query_row(
                "SELECT id, file_name, relative_path, thumbnail_path, is_deleted
                 FROM images WHERE id = ?1",
                [&current],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, Option<String>>(3)?,
                        r.get::<_, bool>(4)?,
                    ))
                },
            )
            .optional()?;
        if let Some((id, file_name, relative_path, thumbnail_path, is_deleted)) = row {
            if !is_deleted {
                return Ok(Some(NoteImageRef {
                    source_id: source_id.to_string(),
                    id,
                    file_name,
                    relative_path,
                    thumbnail_path,
                    is_deleted: false,
                }));
            }
            last = Some((id, file_name, relative_path, thumbnail_path));
        }
        let next: Option<String> = conn
            .query_row(
                "SELECT to_id FROM entity_redirects WHERE from_kind = 'image' AND from_id = ?1",
                [&current],
                |r| r.get(0),
            )
            .optional()?;
        match next {
            Some(next) if !next.is_empty() => current = next,
            _ => break,
        }
    }
    Ok(last.map(
        |(id, file_name, relative_path, thumbnail_path)| NoteImageRef {
            source_id: source_id.to_string(),
            id,
            file_name,
            relative_path,
            thumbnail_path,
            is_deleted: true,
        },
    ))
}

/// 解析提示词引用（同图像侧规则）。
fn resolve_prompt(conn: &Connection, source_id: &str) -> Result<Option<NotePromptRef>> {
    let mut current = source_id.to_string();
    let mut seen = HashSet::new();
    let mut last: Option<(String, String, String)> = None;
    for _ in 0..REDIRECT_MAX_DEPTH {
        if !seen.insert(current.clone()) {
            break;
        }
        let row = conn
            .query_row(
                "SELECT id, title, content, is_deleted FROM prompts WHERE id = ?1",
                [&current],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, bool>(3)?,
                    ))
                },
            )
            .optional()?;
        if let Some((id, title, content, is_deleted)) = row {
            if !is_deleted {
                return Ok(Some(NotePromptRef {
                    source_id: source_id.to_string(),
                    id,
                    title,
                    content,
                    is_deleted: false,
                }));
            }
            last = Some((id, title, content));
        }
        let next: Option<String> = conn
            .query_row(
                "SELECT to_id FROM entity_redirects WHERE from_kind = 'prompt' AND from_id = ?1",
                [&current],
                |r| r.get(0),
            )
            .optional()?;
        match next {
            Some(next) if !next.is_empty() => current = next,
            _ => break,
        }
    }
    Ok(last.map(|(id, title, content)| NotePromptRef {
        source_id: source_id.to_string(),
        id,
        title,
        content,
        is_deleted: true,
    }))
}

#[cfg(test)]
#[path = "note_service.test.rs"]
mod tests;
